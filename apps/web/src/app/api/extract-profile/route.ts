import { NextRequest, NextResponse } from "next/server";
import { classifyAIError, resolveBYOKOverride } from "@/lib/ai";
import { extractProfileFromText } from "@/lib/llm-service";

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") ?? "";
    let rawText = "";
    let sourceType: "resume_pdf" | "resume_text" = "resume_text";
    let rawByok: unknown = null;
    let useRemoteAI = true;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      const textField = formData.get("text");
      useRemoteAI = formData.get("useRemoteAI") !== "false";
      rawByok = formData.get("byok");

      if (file instanceof File && file.size > 0) {
        if (file.size > 8 * 1024 * 1024) {
          return NextResponse.json(
            { error: "文件请勿超过 8MB" },
            { status: 400 }
          );
        }
        const buf = Buffer.from(await file.arrayBuffer());
        if (file.name.toLowerCase().endsWith(".pdf")) {
          // Parse in memory — never written to disk!
          const pdfParse = (await import("pdf-parse")).default;
          const parsed = await pdfParse(buf);
          rawText = parsed.text ?? "";
          sourceType = "resume_pdf";
        } else {
          rawText = buf.toString("utf-8");
        }
      } else if (typeof textField === "string") {
        rawText = textField;
      }
    } else {
      const body = await req.json();
      rawText = String(body?.text ?? "");
      useRemoteAI = body?.useRemoteAI !== false;
      rawByok = body?.byok;
    }

    if (!rawText.trim() || rawText.trim().length < 20) {
      return NextResponse.json(
        { error: "未读取到足够的简历文字内容，请直接粘贴文本或上传文字版 PDF" },
        { status: 400 }
      );
    }

    // The personal-model config travels as a JSON string inside form data.
    let byokParsed: unknown = rawByok;
    if (typeof byokParsed === "string" && byokParsed.trim()) {
      try {
        byokParsed = JSON.parse(byokParsed);
      } catch {
        byokParsed = null;
      }
    }
    const byok = useRemoteAI ? resolveBYOKOverride(byokParsed) : null;
    if (useRemoteAI && rawByok != null && !byok) {
      return NextResponse.json({ error: "个人模型配置无效，请检查设置。" }, { status: 400 });
    }

    const { profile, provider } = await extractProfileFromText(rawText, { useRemoteAI, byok: byok ?? undefined });
    if (profile.extractionMeta) {
      profile.extractionMeta.sourceType = sourceType;
    }

    return NextResponse.json({
      profile,
      provider,
      rawPreview: rawText.slice(0, 2400),
      privacyNotice: "原件仅在本次请求内存中解析，不写入服务器磁盘、数据库或代码仓库。",
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: `解析失败：${classifyAIError(err).label}。个人模型调用失败不会自动改用其他模型，请到「设置 → AI 模型」核对配置或更换模式。`,
      },
      { status: 502 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { classifyAIError, resolveBYOKOverride } from "@/lib/ai";
import { extractProfileFromText } from "@/lib/llm-service";

/**
 * Resume structuring for the deployment-default model mode (#72).
 *
 * The browser reads resume files locally (PDF.js / plain text); only the
 * user-confirmed text arrives here as JSON. There is no file-upload path
 * and no personal-key relay on this route — personal-model import calls
 * the chosen provider directly from the browser.
 */
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("content-type")?.includes("multipart/form-data")) {
      return NextResponse.json({ error: "仅支持核对后的文字。" }, { status: 415 });
    }
    const body = await req.json();
    const rawText = String(body?.text ?? "");

    if (rawText.trim().length > 20000) {
      return NextResponse.json({ error: "请将简历精简到 20000 字以内。" }, { status: 400 });
    }
    if (!rawText.trim() || rawText.trim().length < 20) {
      return NextResponse.json(
        { error: "未读取到足够的简历文字内容，请直接粘贴文本或选择文字版 PDF" },
        { status: 400 }
      );
    }

    const { profile, provider } = await extractProfileFromText(rawText, { useRemoteAI: body?.useRemoteAI !== false });

    return NextResponse.json({
      profile,
      provider,
      rawPreview: rawText.slice(0, 2400),
      privacyNotice: "正文仅在本次请求内存中解析，不写入服务器磁盘、数据库或代码仓库。",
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

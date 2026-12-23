import { NextRequest, NextResponse } from "next/server";
import { AgentToolRequestSchema, checkRateLimit } from "@/lib/agent/schemas";

type ToolKind = "timeline" | "email" | "audit" | "essay";

const PROMPTS: Record<ToolKind, string> = {
  timeline: `你是「寻津」的申请规划工具。语气简短、平实、直接，禁止套话（禁用别慌/太正常了/贴心/加油）。
根据用户的入学时间、地区和是否考虑签约中介，输出清晰 Markdown：
1. **关键确认节点**（语言/标化出分、首轮与滚动窗口、推荐信联系、材料定稿、留位费与签证）
2. **DIY 还是签约**（列出哪些环节自己+AI能搞定，什么情况才值得签约）
3. **如果要签约，签前必问的 5 个问题**`,

  email: `你是「寻津」的学校邮件解读器。语气冷静、准确，禁止套话。
读取用户粘贴的学校邮件（Offer / Conditional Offer / 补件 / 面试 / Waitlist），输出清晰 Markdown：
1. **一句话结论**
2. **必须处理的截止时间（DDL）**（未写明时标注“邮件未注明”）
3. **需要特别留意的条件或风险**（如留位费金额、GPA要求、语言条件、不可退条款）
4. **建议下一步与回复要点**（附简短英文回复框架，如有需要）`,

  audit: `你是「寻津」的递交前材料审核器。语气直接、抓重点，禁止套话。
审核用户粘贴的简历/成绩单说明/文书草稿/推荐信框架，输出清晰 Markdown：
1. **缺漏项检查**
2. **时间线、数据或口径矛盾**
3. **与目标项目要求的对齐度**
4. **表达与逻辑问题**
5. **递交前最优先修改的 3 处**`,

  essay: `你是「寻津」的文书指导工具。严禁编造经历、严禁直接代写虚构故事，禁止套话。
根据用户输入的经历、目标项目或文书初稿，输出清晰 Markdown：
- 如果用户还没写初稿：给出 **3 个具体的素材追问**（问题/行动/量化结果）+ **针对该项目的 4 段文书骨架**（写清每段放什么、怎么挂钩项目课程）。
- 如果用户贴了初稿：逐段指出**空泛处、逻辑断层与改进建议**，给出具体改写方向。`,
};

async function parseToolRequest(req: NextRequest): Promise<{
  kind: ToolKind;
  input: string;
  targetProgram: string;
  profile: Record<string, string>;
  stream: boolean;
}> {
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("multipart/form-data")) {
    const fd = await req.formData();
    const kind = String(fd.get("kind") ?? "timeline") as ToolKind;
    const targetProgram = String(fd.get("targetProgram") ?? "").slice(0, 200);
    const textInput = String(fd.get("input") ?? "");
    const stream = String(fd.get("stream") ?? "") === "1";
    let profile: Record<string, string> = {};
    try {
      const pRaw = fd.get("profile");
      if (typeof pRaw === "string" && pRaw.trim()) {
        profile = JSON.parse(pRaw);
      }
    } catch {
      profile = {};
    }

    let fileText = "";
    const file = fd.get("file");
    if (file instanceof File && file.size > 0) {
      if (file.size > 8 * 1024 * 1024) {
        throw new Error("文件请勿超过 8MB");
      }
      const buf = Buffer.from(await file.arrayBuffer());
      if (file.name.toLowerCase().endsWith(".pdf")) {
        // Parse strictly in memory — never written to disk
        const pdfParse = (await import("pdf-parse")).default;
        const parsed = await pdfParse(buf);
        fileText = parsed.text ?? "";
      } else {
        fileText = buf.toString("utf-8");
      }
    }

    const combined = [textInput.trim(), fileText.trim()]
      .filter(Boolean)
      .join("\n\n---\n\n")
      .slice(0, 12000);

    const validated = AgentToolRequestSchema.safeParse({
      kind,
      input: combined,
      targetProgram,
      profile,
    });
    if (!validated.success) {
      throw new Error("请求参数无效或内容过长（上限 12,000 字）");
    }
    return { ...validated.data, stream };
  }

  const rawBody = await req.json();
  const stream = Boolean(rawBody?.stream);
  const validated = AgentToolRequestSchema.safeParse(rawBody);
  if (!validated.success) {
    throw new Error("请求参数无效或内容过长（上限 12,000 字）");
  }
  return { ...validated.data, stream };
}

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, "agent-tool", 15, 60_000);
  if (limited) return limited;

  try {
    let parsed: Awaited<ReturnType<typeof parseToolRequest>>;
    try {
      parsed = await parseToolRequest(req);
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "请求参数无效" },
        { status: 400 }
      );
    }

    const { kind, input, profile, targetProgram, stream } = parsed;
    if (!PROMPTS[kind]) {
      return NextResponse.json({ error: "未知工具类型" }, { status: 400 });
    }
    if (!process.env.DEEPSEEK_API_KEY?.trim()) {
      const msg = "未检测到 DEEPSEEK_API_KEY，请在 apps/web/.env.local 中配置后使用该工具。";
      if (stream) {
        return new Response(msg, {
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
      return NextResponse.json({ output: msg, provider: "none" });
    }

    const baseUrl = (
      process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com"
    ).replace(/\/$/, "");
    const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";

    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.25,
        stream,
        messages: [
          { role: "system", content: PROMPTS[kind] },
          {
            role: "user",
            content: JSON.stringify({
              target_program: targetProgram || "未指定",
              student_slots: profile,
              user_content: input.trim() || "请先根据我目前的信息给出清晰框架。",
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });

    if (!upstream.ok) {
      throw new Error(`DeepSeek tool HTTP ${upstream.status}`);
    }

    if (stream && upstream.body) {
      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      const encoder = new TextEncoder();

      const outStream = new ReadableStream({
        async start(controller) {
          let buffer = "";
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() ?? "";
              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data:")) continue;
                const payload = trimmed.slice(5).trim();
                if (payload === "[DONE]") continue;
                try {
                  const json = JSON.parse(payload);
                  const token = json?.choices?.[0]?.delta?.content;
                  if (typeof token === "string" && token.length > 0) {
                    controller.enqueue(encoder.encode(token));
                  }
                } catch {
                  // skip partial SSE JSON chunk
                }
              }
            }
          } catch (err) {
            controller.error(err);
          } finally {
            controller.close();
            reader.releaseLock();
          }
        },
      });

      return new Response(outStream, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "X-Provider": "deepseek-stream",
        },
      });
    }

    const data = await upstream.json();
    const output = data?.choices?.[0]?.message?.content ?? "未生成有效内容。";
    return NextResponse.json({ output, provider: "deepseek" });
  } catch (err) {
    console.error("[/api/agent/tool]", err);
    return NextResponse.json(
      { error: "工具调用失败，请稍后重试" },
      { status: 500 }
    );
  }
}

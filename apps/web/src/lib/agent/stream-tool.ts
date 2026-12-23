import { drainSseData } from "./tool-stream";

/** Appended to a cut stream so delivered text is never mistaken for a complete answer. */
export const STREAM_INTERRUPTED_NOTE = "\n\n> 输出中断：以上为已收到的部分内容，请重新生成。";

interface ToolStreamFrame {
  delta?: unknown;
  replace?: unknown;
  error?: unknown;
}

function parseFrame(payload: string): ToolStreamFrame | null {
  try {
    const json: unknown = JSON.parse(payload);
    return json && typeof json === "object" ? (json as ToolStreamFrame) : null;
  } catch {
    return null; // keep-alive frame
  }
}

async function readNonStreamReply(res: Response): Promise<string> {
  const data: unknown = await res.json().catch(() => null);
  const output = (data as { output?: unknown } | null)?.output;
  if (typeof output === "string" && output.trim()) return output;

  const error = (data as { error?: unknown } | null)?.error;
  if (typeof error === "string" && error.trim()) {
    const retryAfter = parseInt(res.headers.get("retry-after") ?? "", 10);
    return res.status === 429 && retryAfter > 0 ? `${error}（约 ${retryAfter} 秒后可重试）` : error;
  }
  return `服务暂时不可用（HTTP ${res.status}），请稍后重试。`;
}

/**
 * Stream markdown text from /api/agent/tool using Server-Sent Events.
 * A non-streaming reply (missing API key, 429, 500) is surfaced as text, and a stream
 * that breaks midway is flagged instead of leaving a truncated answer looking complete.
 * Never rejects: the outcome always goes through `onUpdate`.
 */
export async function streamAgentTool(
  body: {
    kind: "timeline" | "email" | "audit" | "essay";
    input: string;
    targetProgram?: string;
    profile: Record<string, string | undefined>;
  },
  onUpdate: (text: string) => void,
  onError: (text: string) => void = onUpdate
): Promise<void> {
  let res: Response;
  try {
    res = await fetch("/api/agent/tool", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ ...body, stream: true }),
    });
  } catch {
    onError("网络好像断开了，请检查网络后重试。");
    return;
  }

  const contentType = res.headers.get("content-type") ?? "";
  if (!res.ok || !contentType.includes("text/event-stream") || !res.body) {
    const message = await readNonStreamReply(res);
    if (!res.ok) onError(message);
    else onUpdate(message);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulated = "";
  let completed = false;
  let failed = false;
  const flagInterrupted = () =>
    onUpdate(
      accumulated ? `${accumulated}${STREAM_INTERRUPTED_NOTE}` : "连接中断，请稍后重试。"
    );

  try {
    while (true) {
      const { value, done } = await reader.read();
      // `done` flushes the decoder tail and any frame not terminated by a newline.
      const drained = drainSseData(
        buffer,
        done ? decoder.decode() : decoder.decode(value, { stream: true }),
        done
      );
      buffer = drained.rest;

      for (const payload of drained.payloads) {
        const frame = parseFrame(payload);
        if (!frame) continue;
        if (typeof frame.replace === "string") {
          accumulated = frame.replace;
        } else if (typeof frame.delta === "string") {
          accumulated += frame.delta;
        } else if (typeof frame.error === "string") {
          failed = true;
          accumulated += accumulated ? STREAM_INTERRUPTED_NOTE : frame.error;
        } else {
          continue;
        }
        onUpdate(accumulated);
      }

      if (drained.done) {
        completed = true;
        break;
      }
      if (done || failed) break;
    }
    // The connection closed before [DONE]: what arrived is only a prefix of the answer.
    if (!completed && !failed) flagInterrupted();
  } catch {
    flagInterrupted();
  } finally {
    await reader.cancel().catch(() => {});
  }
}

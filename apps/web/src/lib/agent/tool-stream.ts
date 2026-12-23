import { sanitizeToolOutput } from "./guardrails";

/** A stream is only aborted when the upstream stays silent this long — never for being long. */
export const TOOL_STREAM_IDLE_MS = 45_000;

/**
 * Split a decoded SSE chunk into complete `data:` payloads. The unfinished tail is
 * returned as `rest` for the next chunk unless `flush` is set for the final chunk.
 */
export function drainSseData(
  buffer: string,
  chunk: string,
  flush = false
): { payloads: string[]; rest: string; done: boolean } {
  const lines = `${buffer}${chunk}`.split("\n");
  const rest = flush ? "" : (lines.pop() ?? "");
  const payloads: string[] = [];
  let done = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload) continue;
    if (payload === "[DONE]") {
      done = true;
      break;
    }
    payloads.push(payload);
  }
  return { payloads, rest, done };
}

function readWithIdleTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  idleMs: number
): Promise<ReadableStreamReadResult<Uint8Array>> {
  return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
    const timer = setTimeout(() => {
      reader.cancel().catch(() => {});
      reject(new Error("upstream idle timeout"));
    }, idleMs);
    reader.read().then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/**
 * Relay an upstream chat-completion stream to the browser as `{ delta }` SSE frames.
 * Guardrails are applied to the full text before the stream is closed — also when the
 * upstream breaks mid-stream, in which case a final `{ error, partial }` frame flags the cut.
 */
export function relayToolStream(
  upstream: ReadableStream<Uint8Array>,
  idleMs = TOOL_STREAM_IDLE_MS
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = upstream.getReader();
  let buffer = "";
  let fullText = "";

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (frame: string) => {
        try {
          controller.enqueue(encoder.encode(frame));
        } catch {
          // The browser went away mid-stream; nothing left to deliver.
        }
      };
      const applyGuardrails = () => {
        const checked = sanitizeToolOutput(fullText);
        if (checked !== fullText) send(`data: ${JSON.stringify({ replace: checked })}\n\n`);
      };

      try {
        while (true) {
          const { value, done } = await readWithIdleTimeout(reader, idleMs);
          if (done) break;
          const drained = drainSseData(buffer, decoder.decode(value, { stream: true }));
          buffer = drained.rest;
          for (const payload of drained.payloads) {
            let delta: unknown;
            try {
              delta = (JSON.parse(payload) as { choices?: { delta?: { content?: unknown } }[] })
                ?.choices?.[0]?.delta?.content;
            } catch {
              continue; // keep-alive or partial frame
            }
            if (typeof delta === "string" && delta.length > 0) {
              fullText += delta;
              send(`data: ${JSON.stringify({ delta })}\n\n`);
            }
          }
          if (drained.done) break;
        }
        applyGuardrails();
        send("data: [DONE]\n\n");
      } catch (err) {
        // Keep what was already delivered, re-apply guardrails to it, and flag the cut.
        applyGuardrails();
        send(
          `data: ${JSON.stringify({
            error: "输出中断，请稍后重试。",
            partial: fullText.length > 0,
            reason: err instanceof Error ? err.message : "流式输出中断",
          })}\n\n`
        );
      } finally {
        try {
          controller.close();
        } catch {
          // The browser already closed the stream.
        }
      }
    },
    cancel() {
      reader.cancel().catch(() => {});
    },
  });
}

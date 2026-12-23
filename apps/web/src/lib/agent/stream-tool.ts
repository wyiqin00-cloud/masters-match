/**
 * Stream markdown text from /api/agent/tool using Server-Sent Events,
 * falling back cleanly to JSON if the server returns a non-streaming response
 * (e.g. missing API key or 429 error).
 */
export async function streamAgentTool(
  body: {
    kind: "timeline" | "email" | "audit" | "essay";
    input: string;
    targetProgram?: string;
    profile: Record<string, string | undefined>;
  },
  onUpdate: (text: string) => void
): Promise<void> {
  const res = await fetch("/api/agent/tool", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify({ ...body, stream: true }),
  });

  const contentType = res.headers.get("content-type") ?? "";
  if (!res.ok || !contentType.includes("text/event-stream") || !res.body) {
    const data = await res.json().catch(() => ({}));
    onUpdate(data.output || data.error || "暂无返回");
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulated = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") return;
      try {
        const json = JSON.parse(payload);
        if (typeof json.replace === "string") {
          accumulated = json.replace;
          onUpdate(accumulated);
        } else if (typeof json.delta === "string") {
          accumulated += json.delta;
          onUpdate(accumulated);
        } else if (typeof json.error === "string") {
          onUpdate(accumulated || json.error);
          return;
        }
      } catch {
        // ignore keep-alive frames
      }
    }
  }
}

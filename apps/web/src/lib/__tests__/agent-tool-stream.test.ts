import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/agent/tool/route";
import { drainSseData, relayToolStream } from "@/lib/agent/tool-stream";
import { STREAM_INTERRUPTED_NOTE, streamAgentTool } from "@/lib/agent/stream-tool";

const encoder = new TextEncoder();

/** A chat-completion frame as it arrives from the upstream model. */
const upstreamFrame = (delta: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`;
/** A frame as the browser receives it from /api/agent/tool. */
const clientFrame = (frame: Record<string, unknown>) => `data: ${JSON.stringify(frame)}\n\n`;

const asFetch = (impl: (...args: unknown[]) => unknown) => impl as unknown as typeof fetch;

type Tail = "close" | "open" | Error;

/** In-memory byte stream that optionally breaks after delivering its chunks. */
function byteStream(chunks: Uint8Array[], tail: Tail = "close", onCancel?: () => void) {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      if (tail === "close") controller.close();
      else if (tail !== "open") {
        // Let the consumer drain what was already delivered, then break the connection.
        await new Promise((resolve) => setTimeout(resolve, 0));
        controller.error(tail);
      }
    },
    cancel() {
      onCancel?.();
    },
  });
}

function sseResponse(body: ReadableStream<Uint8Array>, init: ResponseInit = {}) {
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream; charset=utf-8" },
    ...init,
  });
}

async function readText(body: ReadableStream<Uint8Array> | null) {
  return new TextDecoder().decode(await new Response(body).arrayBuffer());
}

function parseFrames(text: string) {
  return text
    .split("\n\n")
    .filter(Boolean)
    .map((frame) => (frame === "data: [DONE]" ? "[DONE]" : JSON.parse(frame.slice("data: ".length))));
}

function collect() {
  const seen: string[] = [];
  return { seen, onUpdate: (text: string) => seen.push(text) };
}

const toolBody = { kind: "timeline" as const, input: "春季入学，DIY 还是签约", profile: {} };

/** Queue replies for successive fetch calls; a function is invoked when its turn comes. */
function stubFetch(...replies: Array<Response | (() => Promise<Response>)>) {
  return vi.fn(
    asFetch(async () => {
      const reply = replies.shift();
      if (!reply) throw new Error("no reply queued");
      return typeof reply === "function" ? reply() : reply;
    })
  );
}

describe("drainSseData", () => {
  it("returns complete data payloads and keeps the unfinished tail", () => {
    expect(drainSseData("", "data: a\n\nda: b")).toEqual({ payloads: ["a"], rest: "da: b", done: false });
    // the tail of the first chunk is completed by the second chunk: "da" + "ta: c"
    expect(drainSseData("da", "ta: c\n\n")).toEqual({ payloads: ["c"], rest: "", done: false });
  });

  it("flushes a frame that is not newline-terminated on the last chunk", () => {
    expect(drainSseData('data: {"x":', "1}", true)).toEqual({ payloads: ['{"x":1}'], rest: "", done: false });
  });

  it("stops at [DONE] and skips comments and empty data lines", () => {
    expect(drainSseData("", ": keep-alive\n\ndata:\n\ndata: 1\r\n\r\ndata: [DONE]\n\ndata: 2\n\n")).toEqual(
      { payloads: ["1"], rest: "", done: true }
    );
  });
});

describe("streamAgentTool (browser side)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks for a stream and sends the profile", async () => {
    const fetchMock = stubFetch(sseResponse(byteStream([encoder.encode("data: [DONE]\n\n")])));
    vi.stubGlobal("fetch", fetchMock);

    await streamAgentTool(
      { ...toolBody, targetProgram: "LSE MSc Finance", profile: { gpa: "3.6" } },
      () => {}
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/agent/tool");
    expect((init.headers as Record<string, string>).Accept).toBe("text/event-stream");
    expect(JSON.parse(String(init.body))).toMatchObject({
      kind: "timeline",
      stream: true,
      targetProgram: "LSE MSc Finance",
      profile: { gpa: "3.6" },
    });
  });

  it("streams deltas even when frames and multi-byte characters are split across chunks", async () => {
    const bytes = encoder.encode(
      clientFrame({ delta: "你" }) + clientFrame({ delta: "好，" }) + clientFrame({ delta: "世界" }) + "data: [DONE]\n\n"
    );
    // one cut inside the first multi-byte character, the rest at arbitrary byte offsets
    const insideChar = bytes.indexOf(0xe4) + 1;
    const cuts = [0, insideChar, insideChar + 9, bytes.length - 7, bytes.length];
    const chunks = cuts.slice(1).map((end, i) => bytes.slice(cuts[i], end));
    const { seen, onUpdate } = collect();
    vi.stubGlobal("fetch", stubFetch(sseResponse(byteStream(chunks))));

    await expect(streamAgentTool(toolBody, onUpdate)).resolves.toBeUndefined();
    expect(seen.at(-1)).toBe("你好，世界");
    expect(seen).toHaveLength(3);
  });

  it("stops at [DONE] and ignores whatever follows", async () => {
    const stream = byteStream([
      encoder.encode(clientFrame({ delta: "A" }) + "data: [DONE]\n\n" + clientFrame({ delta: "B" })),
    ]);
    const { seen, onUpdate } = collect();
    vi.stubGlobal("fetch", stubFetch(sseResponse(stream)));

    await streamAgentTool(toolBody, onUpdate);
    expect(seen.at(-1)).toBe("A");
  });

  it("applies a replace frame with the sanitized full text", async () => {
    const stream = byteStream([
      encoder.encode(
        clientFrame({ delta: "该项目录取率约 35%" }) +
          clientFrame({ replace: "该项目（已移除无依据的录取率表述）" }) +
          "data: [DONE]\n\n"
      ),
    ]);
    const { seen, onUpdate } = collect();
    vi.stubGlobal("fetch", stubFetch(sseResponse(stream)));

    await streamAgentTool(toolBody, onUpdate);
    expect(seen).toEqual(["该项目录取率约 35%", "该项目（已移除无依据的录取率表述）"]);
  });

  it("flags a server error frame that arrives after partial output", async () => {
    const stream = byteStream([
      encoder.encode(clientFrame({ delta: "第一段" })),
      encoder.encode(clientFrame({ error: "输出中断，请稍后重试。", partial: true })),
      encoder.encode(clientFrame({ delta: "不该出现" })),
    ]);
    const { seen, onUpdate } = collect();
    vi.stubGlobal("fetch", stubFetch(sseResponse(stream)));

    await streamAgentTool(toolBody, onUpdate);
    expect(seen.at(-1)).toBe(`第一段${STREAM_INTERRUPTED_NOTE}`);
  });

  it("shows the server error when nothing was delivered", async () => {
    const stream = byteStream([encoder.encode(clientFrame({ error: "输出中断，请稍后重试。", partial: false }))]);
    const { seen, onUpdate } = collect();
    vi.stubGlobal("fetch", stubFetch(sseResponse(stream)));

    await streamAgentTool(toolBody, onUpdate);
    expect(seen).toEqual(["输出中断，请稍后重试。"]);
  });

  it("keeps partial text and flags it when the network drops mid-stream", async () => {
    const stream = byteStream([encoder.encode(clientFrame({ delta: "已收到" }))], new TypeError("network"));
    const { seen, onUpdate } = collect();
    vi.stubGlobal("fetch", stubFetch(sseResponse(stream)));

    await expect(streamAgentTool(toolBody, onUpdate)).resolves.toBeUndefined();
    expect(seen).toEqual(["已收到", `已收到${STREAM_INTERRUPTED_NOTE}`]);
  });

  it("flags a connection that closes before [DONE] as a prefix of the answer", async () => {
    const stream = byteStream([encoder.encode(clientFrame({ delta: "只写了半句" }))]);
    const { seen, onUpdate } = collect();
    vi.stubGlobal("fetch", stubFetch(sseResponse(stream)));

    await streamAgentTool(toolBody, onUpdate);
    expect(seen.at(-1)).toBe(`只写了半句${STREAM_INTERRUPTED_NOTE}`);
  });

  it("still applies a final frame that is not newline-terminated", async () => {
    const stream = byteStream([encoder.encode(clientFrame({ delta: "尾帧" }).trimEnd())]);
    const { seen, onUpdate } = collect();
    vi.stubGlobal("fetch", stubFetch(sseResponse(stream)));

    await streamAgentTool(toolBody, onUpdate);
    expect(seen.at(-1)).toBe(`尾帧${STREAM_INTERRUPTED_NOTE}`);
  });

  it("surfaces non-stream replies as text instead of throwing", async () => {
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

    const cases: Array<[Response | (() => Promise<Response>), string]> = [
      [json(429, { error: "工具调用过于频繁，请稍后再试" }, { "retry-after": "9" }), "工具调用过于频繁，请稍后再试（约 9 秒后可重试）"],
      [json(500, { error: "工具调用失败，请稍后重试" }), "工具调用失败，请稍后重试"],
      [
        json(200, { output: "当前部署未配置模型服务，请在 apps/web/.env.local 中配置后使用该工具。", provider: "none" }),
        "当前部署未配置模型服务，请在 apps/web/.env.local 中配置后使用该工具。",
      ],
      [new Response("<html>bad gateway</html>", { status: 502 }), "服务暂时不可用（HTTP 502），请稍后重试。"],
      [async () => { throw new TypeError("fetch failed"); }, "网络好像断开了，请检查网络后重试。"],
    ];

    for (const [reply, expected] of cases) {
      const { seen, onUpdate } = collect();
      vi.stubGlobal("fetch", stubFetch(reply));
      await expect(streamAgentTool(toolBody, onUpdate)).resolves.toBeUndefined();
      expect(seen).toEqual([expected]);
    }
  });
});

describe("relayToolStream (server side)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("relays deltas in order and closes with [DONE]", async () => {
    const source = byteStream([encoder.encode(upstreamFrame("你好") + upstreamFrame("，世界") + "data: [DONE]\n\n")]);
    expect(await readText(relayToolStream(source))).toBe(
      clientFrame({ delta: "你好" }) + clientFrame({ delta: "，世界" }) + "data: [DONE]\n\n"
    );
  });

  it("reassembles upstream frames split across chunks, including multi-byte characters", async () => {
    const bytes = encoder.encode(upstreamFrame("中文") + upstreamFrame("输出"));
    // first cut inside the first multi-byte character, second cut inside the second frame
    const insideChar = bytes.indexOf(0xe4) + 1;
    const source = byteStream([
      bytes.slice(0, insideChar),
      bytes.slice(insideChar, bytes.length - 4),
      bytes.slice(bytes.length - 4),
    ]);
    const frames = parseFrames(await readText(relayToolStream(source)));
    expect(frames).toEqual([{ delta: "中文" }, { delta: "输出" }, "[DONE]"]);
  });

  it("ignores keep-alives, non-JSON frames and a frame that never completes", async () => {
    const source = byteStream([
      encoder.encode(": keep-alive\n\ndata: {not json}\n\n" + upstreamFrame("有效")),
      // a frame that is cut off and never completed
      encoder.encode("data: {\"choices\":[{\"delta\":{\"content\":\"被截断"),
    ]);
    const frames = parseFrames(await readText(relayToolStream(source)));
    expect(frames).toEqual([{ delta: "有效" }, "[DONE]"]);
  });

  it("applies guardrails to the full text before closing", async () => {
    const source = byteStream([encoder.encode(upstreamFrame("该项目录取率约 35%") + "data: [DONE]\n\n")]);
    const frames = parseFrames(await readText(relayToolStream(source)));
    expect(frames).toEqual([
      { delta: "该项目录取率约 35%" },
      { replace: "该项目（已移除无依据的录取率表述，本项目不预测录取概率）" },
      "[DONE]",
    ]);
  });

  it("keeps delivered text and flags the cut when the upstream breaks mid-stream", async () => {
    const source = byteStream([encoder.encode(upstreamFrame("第一段"))], new Error("terminated"));
    const frames = parseFrames(await readText(relayToolStream(source)));
    expect(frames).toEqual([
      { delta: "第一段" },
      { error: "输出中断，请稍后重试。", partial: true, reason: "terminated" },
    ]);
  });

  it("still sanitizes text that was delivered before a cut", async () => {
    const source = byteStream([encoder.encode(upstreamFrame("该项目录取率约 35%，"))], new Error("terminated"));
    const frames = parseFrames(await readText(relayToolStream(source)));
    expect(frames).toEqual([
      { delta: "该项目录取率约 35%，" },
      { replace: "该项目（已移除无依据的录取率表述，本项目不预测录取概率），" },
      { error: "输出中断，请稍后重试。", partial: true, reason: "terminated" },
    ]);
  });

  it("flags a cut with no delivered text as not partial", async () => {
    const source = byteStream([], new Error("socket hang up"));
    const frames = parseFrames(await readText(relayToolStream(source)));
    expect(frames).toEqual([{ error: "输出中断，请稍后重试。", partial: false, reason: "socket hang up" }]);
  });

  it("aborts an upstream that goes silent instead of waiting forever", async () => {
    vi.useFakeTimers();
    const source = byteStream([encoder.encode(upstreamFrame("先到一段"))], "open");
    const reading = readText(relayToolStream(source, 5_000));

    await vi.advanceTimersByTimeAsync(5_001);

    expect(parseFrames(await reading)).toEqual([
      { delta: "先到一段" },
      { error: "输出中断，请稍后重试。", partial: true, reason: "upstream idle timeout" },
    ]);
  });

  it("cancels the upstream when the browser disconnects", async () => {
    let upstreamCancelled = false;
    const source = byteStream([encoder.encode(upstreamFrame("x"))], "open", () => {
      upstreamCancelled = true;
    });
    const reader = relayToolStream(source).getReader();
    await reader.read();
    await reader.cancel();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(upstreamCancelled).toBe(true);
  });
});

describe("/api/agent/tool streaming", () => {
  const previousKey = process.env.DEEPSEEK_API_KEY;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previousKey;
  });

  function callTool(ip: string, stream: boolean) {
    return POST(
      new NextRequest("http://localhost/api/agent/tool", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": ip,
          ...(stream ? { accept: "text/event-stream" } : {}),
        },
        body: JSON.stringify({ kind: "timeline", input: "春季入学", profile: {}, ...(stream ? { stream: true } : {}) }),
      })
    );
  }

  it("keeps streaming past the 30s deadline as long as the upstream is not silent", async () => {
    vi.useFakeTimers();
    process.env.DEEPSEEK_API_KEY = "test-key";
    let aborted = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        asFetch(async (_url: unknown, initRaw: unknown) => {
          const init = initRaw as RequestInit;
          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              // one delta every 10s for 40s: twice as long as a JSON reply may take
              for (let i = 1; i <= 4; i++) {
                setTimeout(() => controller.enqueue(encoder.encode(upstreamFrame(`第${i}段`))), i * 10_000);
              }
              setTimeout(() => controller.close(), 40_001);
            },
          });
          init.signal?.addEventListener("abort", () => {
            aborted = true;
          });
          return new Response(body, { status: 200 });
        })
      )
    );

    const res = await callTool("10.2.0.1", true);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reading = readText(res.body);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(aborted).toBe(false);
    expect(parseFrames(await reading)).toEqual([
      { delta: "第1段" },
      { delta: "第2段" },
      { delta: "第3段" },
      { delta: "第4段" },
      "[DONE]",
    ]);
  });

  it("returns a non-stream reply unchanged, sanitized", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(
        asFetch(async () => ({
          ok: true,
          json: async () => ({ choices: [{ message: { content: "该项目录取率约 35%，建议早申。" } }] }),
        }))
      )
    );

    const res = await callTool("10.2.0.2", false);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      output: "该项目（已移除无依据的录取率表述，本项目不预测录取概率），建议早申。",
      provider: "deepseek",
      model: expect.any(String),
    });
  });

  it("explains a missing API key without calling the model", async () => {
    process.env.DEEPSEEK_API_KEY = "";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { seen, onUpdate } = collect();
    vi.stubGlobal("fetch", stubFetch(await callTool("10.2.0.3", true) as unknown as Response));
    await streamAgentTool(toolBody, onUpdate);
    expect(seen[0]).toContain("当前部署未配置模型服务");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("turns the route's own 429 into a retry hint on the client", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(asFetch(async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: "ok" } }] }) })))
    );

    let limited: Response | undefined;
    for (let i = 0; i < 16; i++) {
      limited = (await callTool("10.2.0.4", false)) as unknown as Response;
    }
    expect(limited!.status).toBe(429);
    expect(limited!.headers.get("retry-after")).toMatch(/^\d+$/);
    expect((await limited!.json()).error).toEqual(expect.any(String));

    // the browser now calls the tool route and gets that same 429 back
    const { seen, onUpdate } = collect();
    vi.stubGlobal("fetch", stubFetch(await callTool("10.2.0.4", false) as unknown as Response));
    await streamAgentTool(toolBody, onUpdate);
    expect(seen[0]).toMatch(/^工具调用过于频繁，请稍后再试（约 \d+ 秒后可重试）$/);
  });
});

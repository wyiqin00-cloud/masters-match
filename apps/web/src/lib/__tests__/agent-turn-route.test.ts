import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/agent/turn/route";
import { normalizeToolCalls, runToolCalls } from "@/lib/agent/tools";
import { getData } from "@/lib/data";
import {
  AgentTurnError,
  agentTurnErrorMessage,
  requestAgentTurn,
  toAgentHistory,
  type AgentTurnRequest,
} from "@/lib/agent/turn-client";
import type { ChatMessage } from "@/lib/agent/types";

type FetchCall = [string, RequestInit];

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

const asFetch = (impl: (...args: unknown[]) => unknown) => impl as unknown as typeof fetch;

const validTurn = {
  ack: "收到。",
  insight: "先把语言出分时间锁下来。",
  questions: [],
  updated_slots: { budget: "60万" },
  skipped_slots: [],
  next_action: "continue",
  stage: "goals",
  provider: "state-machine",
  persona: { stamped: false },
};

const payload: AgentTurnRequest = {
  state: { slots: { gpa: "3.6", gpa_scale: "4.0 制" }, skipped: [], askedIds: [], stage: "core", userPath: "default" },
  turnCount: 2,
  lastUserMessage: "雅思 7.5",
  history: [],
};

async function failure(p: Promise<unknown>): Promise<AgentTurnError> {
  const err = await p.then(
    () => {
      throw new Error("expected the request to fail");
    },
    (e: unknown) => e
  );
  expect(err).toBeInstanceOf(AgentTurnError);
  return err as AgentTurnError;
}

describe("requestAgentTurn (shared by AgentStudio and SandboxStudio)", () => {
  it("returns the turn and posts the expected payload", async () => {
    const fetchImpl = vi.fn(asFetch(async () => jsonResponse(200, validTurn)));
    expect(await requestAgentTurn(payload, fetchImpl as typeof fetch)).toEqual(validTurn);

    const [url, init] = fetchImpl.mock.calls[0] as FetchCall;
    expect(url).toBe("/api/agent/turn");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toMatchObject({
      state: payload.state,
      turnCount: 2,
      lastUserMessage: "雅思 7.5",
      history: [],
    });
  });

  it("throws with the Retry-After window on 429 instead of returning the error body", async () => {
    const fetchImpl = asFetch(async () =>
      jsonResponse(429, { error: "对话请求过于频繁，请稍后再试" }, { "retry-after": "12" })
    );
    const err = await failure(requestAgentTurn(payload, fetchImpl as typeof fetch));
    expect(err.status).toBe(429);
    expect(err.retryAfterSec).toBe(12);
    expect(agentTurnErrorMessage(err)).toBe("消息发得太快了，12 秒后再发一次。");
  });

  it("falls back to a plain hint on 429 without a usable Retry-After", async () => {
    const noHeader = asFetch(async () => jsonResponse(429, { error: "对话请求过于频繁，请稍后再试" }));
    expect(agentTurnErrorMessage(await failure(requestAgentTurn(payload, noHeader as typeof fetch)))).toBe(
      "对话请求过于频繁，请稍后再试"
    );

    const badHeader = asFetch(async () => jsonResponse(429, {}, { "retry-after": "soon" }));
    expect(agentTurnErrorMessage(await failure(requestAgentTurn(payload, badHeader as typeof fetch)))).toBe(
      "消息发得太快了，请稍等一下再发。"
    );
  });

  it("surfaces the server message on 500", async () => {
    const fetchImpl = asFetch(async () => jsonResponse(500, { error: "对话调度失败，请重试" }));
    const err = await failure(requestAgentTurn(payload, fetchImpl as typeof fetch));
    expect(err.status).toBe(500);
    expect(agentTurnErrorMessage(err)).toBe("对话调度失败，请重试");
  });

  it("treats a network drop, an unreadable body and a malformed 200 as failures", async () => {
    const offline = asFetch(async () => {
      throw new TypeError("fetch failed");
    });
    const network = await failure(requestAgentTurn(payload, offline as typeof fetch));
    expect(network.status).toBe(0);
    expect(agentTurnErrorMessage(network)).toBe("网络好像断开了，请检查网络后再发一次。");

    const html = asFetch(async () => jsonResponse(502, "<html>bad gateway</html>"));
    expect(agentTurnErrorMessage(await failure(requestAgentTurn(payload, html as typeof fetch)))).toBe(
      "刚才没接上服务器，请再发一次。"
    );

    // A 200 whose body is the error object: never let it pass as a turn (empty ack / undefined stage).
    const errorObject = asFetch(async () => jsonResponse(200, { error: "对话调度失败，请重试" }));
    expect(agentTurnErrorMessage(await failure(requestAgentTurn(payload, errorObject as typeof fetch)))).toBe(
      "对话返回异常，请再发一次。"
    );

    const notJson = asFetch(async () => jsonResponse(200, "not json"));
    await failure(requestAgentTurn(payload, notJson as typeof fetch));

    const badStage = asFetch(async () => jsonResponse(200, { ...validTurn, stage: undefined }));
    await failure(requestAgentTurn(payload, badStage as typeof fetch));
  });

  it("maps unknown failures to a generic line", () => {
    expect(agentTurnErrorMessage(new Error("boom"))).toBe("刚才没接上，请再发一次。");
  });
});

describe("toAgentHistory", () => {
  it("keeps the last 8 bubbles, folds the insight into agent text and maps roles", () => {
    const msg = (i: number, role: "user" | "agent"): ChatMessage => ({
      id: `m${i}`,
      role,
      text: `t${i}`,
      insight: role === "agent" ? `i${i}` : undefined,
      createdAt: i,
    });
    const messages = Array.from({ length: 10 }, (_, i) => msg(i, i % 2 === 0 ? "user" : "agent"));

    // m0 and m1 fall outside the window; agent bubbles go out as "assistant"
    expect(toAgentHistory(messages)).toEqual([
      { role: "user", content: "t2" },
      { role: "assistant", content: "t3\ni3" },
      { role: "user", content: "t4" },
      { role: "assistant", content: "t5\ni5" },
      { role: "user", content: "t6" },
      { role: "assistant", content: "t7\ni7" },
      { role: "user", content: "t8" },
      { role: "assistant", content: "t9\ni9" },
    ]);
  });
});

describe("tool-call normalization", () => {
  it("keeps at most three valid calls, each with an id and object arguments", () => {
    const calls = normalizeToolCalls([
      { id: "c1", type: "function", function: { name: "search_programs", arguments: '{"query":"LSE"}' } },
      { id: "", function: { name: "get_program_detail", arguments: "not json" } },
      { function: { name: "check_eligibility", arguments: "null" } },
      { id: "c4", function: { name: "get_program_detail", arguments: '{"programId":"x"}' } },
      { id: "c5", function: { name: "", arguments: "{}" } },
      "garbage",
      null,
    ]);
    expect(calls).toEqual([
      { id: "c1", name: "search_programs", args: { query: "LSE" } },
      { id: "call_1", name: "get_program_detail", args: {} },
      { id: "call_2", name: "check_eligibility", args: {} },
    ]);
    expect(normalizeToolCalls("not-an-array")).toEqual([]);
    expect(normalizeToolCalls(undefined)).toEqual([]);
  });

  it("answers every tool_call it echoes back and collects the cited ids", () => {
    const pid = getData().listItems[0].id;
    const calls = normalizeToolCalls([
      { id: "a", function: { name: "search_programs", arguments: JSON.stringify({ query: "LSE", limit: 2 }) } },
      { id: "b", function: { name: "get_program_detail", arguments: JSON.stringify({ programId: pid }) } },
      { id: "c", function: { name: "no_such_tool", arguments: "{}" } },
    ]);

    const round = runToolCalls(calls, null, {});
    const echoed = (round.assistant.tool_calls as { id: string }[]).map((t) => t.id);
    expect(echoed).toEqual(["a", "b", "c"]);
    expect(round.toolMessages.map((m) => m.tool_call_id)).toEqual(echoed);
    expect(round.citedProgramIds).toContain(pid);
    expect(JSON.parse(String(round.toolMessages[1].content)).programId).toBe(pid);
    expect(JSON.parse(String(round.toolMessages[2].content))).toEqual({ error: "未知工具: no_such_tool" });
    expect(round.assistant).toMatchObject({ role: "assistant", content: null });
  });

  it("does not let one throwing tool break the round", () => {
    const pid = getData().listItems[0].id;
    const calls = normalizeToolCalls([
      { id: "ok", function: { name: "get_program_detail", arguments: JSON.stringify({ programId: pid }) } },
      { id: "bad", function: { name: "check_eligibility", arguments: JSON.stringify({ programId: pid }) } },
    ]);
    // slots arrive from the browser; a non-string value must not abort the whole turn
    const round = runToolCalls(calls, null, { gpa: 123 as unknown as string });
    expect(round.toolMessages.map((m) => m.tool_call_id)).toEqual(["ok", "bad"]);
    expect(JSON.parse(String(round.toolMessages[0].content)).programId).toBe(pid);
    expect(JSON.parse(String(round.toolMessages[1].content))).toEqual({
      error: "工具执行失败: check_eligibility",
    });
    // the first tool's citation survives the second tool's failure
    expect(round.citedProgramIds).toEqual([pid]);
  });
});

describe("/api/agent/turn tool-calling loop", () => {
  const previousKey = process.env.DEEPSEEK_API_KEY;

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previousKey;
  });

  function completion(message: Record<string, unknown>) {
    return new Response(JSON.stringify({ choices: [{ message }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }

  const toolCall = (id: string, name: string, args: unknown, rawArgs?: string) => ({
    id,
    type: "function",
    function: { name, arguments: rawArgs ?? JSON.stringify(args) },
  });

  const finalJson = JSON.stringify({
    ack: "收到。",
    insight: "先把语言出分时间锁下来。",
    updated_slots: { budget: "60万" },
    skipped_slots: [],
    persona_title: "早鸟选手",
    persona_roast: "准备得挺早。",
  });

  async function callTurn(ip: string, lastUserMessage = "LSE 那个金融项目我能申吗？") {
    const res = await POST(
      new NextRequest("http://localhost/api/agent/turn", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify({ ...payload, lastUserMessage }),
      })
    );
    return { res, body: await res.json() };
  }

  function secondRequest(fetchMock: ReturnType<typeof vi.fn>) {
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    return JSON.parse(String((fetchMock.mock.calls[1] as FetchCall)[1].body)) as {
      messages: Record<string, unknown>[];
    };
  }

  it("runs every tool call of a round and returns exactly one reply per call", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    const pid = getData().listItems[0].id;
    const replies = [
      completion({
        content: null,
        tool_calls: [
          toolCall("call_1", "search_programs", { query: "LSE", limit: 2 }),
          toolCall("call_2", "get_program_detail", { programId: pid }),
          toolCall("call_3", "check_eligibility", { programId: pid }),
        ],
      }),
      completion({ content: finalJson }),
    ];
    const fetchMock = vi.fn(asFetch(async () => replies.shift()));
    vi.stubGlobal("fetch", fetchMock);

    const { res, body } = await callTurn("10.1.0.1");
    expect(res.status).toBe(200);
    expect(body.provider).toBe("deepseek");
    expect(body.updated_slots).toEqual({ budget: "60万" });
    expect(body.stage).toEqual(expect.any(String));
    expect(body.citedProgramIds).toContain(pid);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const { messages } = secondRequest(fetchMock);
    const assistant = messages.find((m) => m.role === "assistant" && Array.isArray(m.tool_calls)) as {
      tool_calls: { id: string }[];
    };
    const toolMessages = messages.filter((m) => m.role === "tool") as {
      tool_call_id: string;
      content: string;
    }[];
    expect(assistant.tool_calls.map((t) => t.id)).toEqual(["call_1", "call_2", "call_3"]);
    expect(toolMessages.map((m) => m.tool_call_id)).toEqual(["call_1", "call_2", "call_3"]);
    expect(JSON.parse(toolMessages[1].content).programId).toBe(pid);
    expect(Array.isArray(JSON.parse(toolMessages[2].content).gates)).toBe(true);
    // the tool exchange sits between the history and nothing after it (final round)
    expect(messages[messages.length - 1]).toMatchObject({ role: "tool" });
  });

  it("trims an oversized tool_call batch so every echoed call still gets a reply", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    const pid = getData().listItems[0].id;
    const replies = [
      completion({
        content: null,
        tool_calls: Array.from({ length: 5 }, (_, i) =>
          toolCall(`call_${i + 1}`, "get_program_detail", { programId: pid })
        ),
      }),
      completion({ content: finalJson }),
    ];
    const fetchMock = vi.fn(asFetch(async () => replies.shift()));
    vi.stubGlobal("fetch", fetchMock);

    const { body } = await callTurn("10.1.0.2");
    expect(body.provider).toBe("deepseek");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const { messages } = secondRequest(fetchMock);
    const assistant = messages.find((m) => Array.isArray(m.tool_calls)) as { tool_calls: unknown[] };
    const toolIds = messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id);
    expect(assistant.tool_calls).toHaveLength(3);
    expect(toolIds).toEqual(["call_1", "call_2", "call_3"]);
  });

  it("survives malformed tool calls (bad JSON, null args, unknown tool, missing id)", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    const replies = [
      completion({
        content: null,
        tool_calls: [
          toolCall("x1", "get_program_detail", null, "{not json"),
          toolCall("x2", "check_eligibility", null, "null"),
          { function: { name: "does_not_exist", arguments: "[]" } },
        ],
      }),
      completion({ content: finalJson }),
    ];
    const fetchMock = vi.fn(asFetch(async () => replies.shift()));
    vi.stubGlobal("fetch", fetchMock);

    const { body } = await callTurn("10.1.0.3");
    expect(body.provider).toBe("deepseek");
    expect(body.ack).toBe("收到。");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const toolMessages = secondRequest(fetchMock).messages.filter((m) => m.role === "tool") as {
      tool_call_id: string;
      content: string;
    }[];
    expect(toolMessages.map((m) => m.tool_call_id)).toEqual(["x1", "x2", "call_2"]);
    for (const m of toolMessages) {
      expect(JSON.parse(m.content)).toHaveProperty("error");
    }
  });

  it("falls back to the state machine when the model errors after a tool round", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    const replies = [
      completion({ content: null, tool_calls: [toolCall("t1", "search_programs", { query: "LSE" })] }),
      jsonResponse(429, { error: "rate limited" }, { "retry-after": "5" }),
    ];
    const fetchMock = vi.fn(asFetch(async () => replies.shift()));
    vi.stubGlobal("fetch", fetchMock);

    const { res, body } = await callTurn("10.1.0.4");
    expect(res.status).toBe(200);
    expect(body.provider).toBe("state-machine");
    expect(typeof body.ack).toBe("string");
    expect(body.ack.length).toBeGreaterThan(0);
    expect(body.stage).toEqual(expect.any(String));
    expect(body.questions).toHaveLength(1);
    expect(body.updated_slots).toEqual({});
  });

  it("stops after a bounded number of tool rounds even if the model keeps calling", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    const fetchMock = vi.fn(
      asFetch(async () => completion({ content: null, tool_calls: [toolCall("t", "search_programs", {})] }))
    );
    vi.stubGlobal("fetch", fetchMock);

    const { body } = await callTurn("10.1.0.5");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(body.provider).toBe("state-machine");
  });

  it("answers a burst with 429 + Retry-After in the shape the client turns into a retry hint", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    vi.stubGlobal("fetch", vi.fn(asFetch(async () => completion({ content: finalJson }))));

    let last: Response | undefined;
    for (let i = 0; i < 31; i++) {
      last = (
        await POST(
          new NextRequest("http://localhost/api/agent/turn", {
            method: "POST",
            headers: { "content-type": "application/json", "x-forwarded-for": "10.1.0.6" },
            body: JSON.stringify(payload),
          })
        )
      ) as unknown as Response;
    }
    expect(last!.status).toBe(429);
    expect(last!.headers.get("retry-after")).toMatch(/^\d+$/);
    expect((await last!.json()).error).toEqual(expect.any(String));
  });
});

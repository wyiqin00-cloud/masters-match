import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as turnPOST } from "@/app/api/agent/turn/route";
import { POST as toolPOST } from "@/app/api/agent/tool/route";
import { POST as diagnosePOST } from "@/app/api/agent/diagnose/route";
import { POST as evaluatePOST } from "@/app/api/sandbox/evaluate/route";
import { POST as insightPOST } from "@/app/api/sandbox/insight/route";
import { DEFAULT_SANDBOX_STATE, evaluateSandbox } from "@/lib/agent/sandbox";
import { AgentTurnError, requestAgentTurn } from "@/lib/agent/turn-client";

function post(path: string, body: string, ip: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip, ...headers },
    body,
  });
}

describe("request validation at the route level", () => {
  const previousKey = process.env.DEEPSEEK_API_KEY;

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previousKey;
  });

  it("/api/agent/turn answers unreadable or non-object bodies with 400, not 500", async () => {
    for (const [i, body] of ["{not json", "[1,2,3]", '"a string"', "null"].entries()) {
      const res = await turnPOST(post("/api/agent/turn", body, `10.9.0.${i}`));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toEqual(expect.any(String));
    }
  });

  it("/api/agent/turn keeps working for a browser that holds oversized slots and messages", async () => {
    // PR #20 answered this with 400 on every turn; the Studio then showed an empty reply.
    process.env.DEEPSEEK_API_KEY = "";
    const res = await turnPOST(
      post(
        "/api/agent/turn",
        JSON.stringify({
          state: {
            slots: { motivation: "很".repeat(3000), bogus: { nested: true }, gpa: "3.6" },
            skipped: ["nope", "gpa"],
            stage: "not-a-stage",
            askedIds: "oops",
          },
          turnCount: "many",
          lastUserMessage: "答".repeat(5000),
          lastAskedSlot: "not_a_slot",
          action: "delete_everything",
          history: [{ role: "assistant", content: "x".repeat(900) }, "junk"],
        }),
        "10.9.1.1"
      )
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.provider).toBe("state-machine");
    expect(body.stage).toEqual(expect.any(String));
    expect(body.questions).toHaveLength(1);
  });

  it("a real 400 still reaches the Studio as an AgentTurnError with the server message", async () => {
    const res = await turnPOST(post("/api/agent/turn", "[1,2,3]", "10.9.2.1"));
    expect(res.status).toBe(400);

    const fetchImpl = (async () => res.clone()) as unknown as typeof fetch;
    const err = await requestAgentTurn(
      { state: { slots: {}, skipped: [], askedIds: [], stage: "core", userPath: "default" }, turnCount: 1, lastUserMessage: "", history: [] },
      fetchImpl
    ).then(
      () => {
        throw new Error("expected the request to fail");
      },
      (e: unknown) => e
    );
    expect(err).toBeInstanceOf(AgentTurnError);
    expect((err as AgentTurnError).status).toBe(400);
    expect((err as AgentTurnError).userMessage).toBe("请求参数格式不正确");
  });

  it("/api/agent/tool rejects an unknown kind or a non-object body", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    for (const [i, body] of ['{"kind":"bogus"}', '"email"', "[]"].entries()) {
      const res = await toolPOST(post("/api/agent/tool", body, `10.9.3.${i}`));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain("未知工具类型");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("/api/agent/diagnose rejects a non-object body", async () => {
    process.env.DEEPSEEK_API_KEY = "";
    const res = await diagnosePOST(post("/api/agent/diagnose", '"slots please"', "10.9.4.1"));
    expect(res.status).toBe(400);
  });

  it("/api/sandbox/evaluate falls back to default levers for wrong-typed ones", async () => {
    const bad = await evaluatePOST(
      post(
        "/api/sandbox/evaluate",
        JSON.stringify({
          state: { school: 123, budgetWan: "NaN", rankingFloor: 5000, discipline: "", rejectedIds: "nope" },
          prevMatchedCount: "12",
        }),
        "10.9.5.1"
      )
    );
    expect(bad.status).toBe(200);
    expect(await bad.json()).toEqual(evaluateSandbox(DEFAULT_SANDBOX_STATE));

    const unreadable = await evaluatePOST(post("/api/sandbox/evaluate", '"{}"', "10.9.5.2"));
    expect(unreadable.status).toBe(400);
  });

  it("/api/sandbox/insight bounds the evaluation it is given", async () => {
    process.env.DEEPSEEK_API_KEY = "";
    const res = await insightPOST(
      post(
        "/api/sandbox/insight",
        JSON.stringify({
          state: { budgetWan: 60 },
          actionSummary: "a".repeat(1000),
          evaluation: { insight: "i".repeat(1000), matchedCount: -4, pair: { big: true } },
        }),
        "10.9.6.1"
      )
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.provider).toBe("heuristic");
    expect(body.insight).toHaveLength(400);

    const unreadable = await insightPOST(post("/api/sandbox/insight", "[]", "10.9.6.2"));
    expect(unreadable.status).toBe(400);
  });
});

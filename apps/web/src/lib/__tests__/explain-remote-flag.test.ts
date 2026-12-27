import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { computeLocalHeuristic } from "../decision-provider";
import { generateStructuredExplanation } from "../llm-service";
import { evaluateRulesDeterministic } from "../rule-engine";

const ENV_KEYS = [
  "AI_PROVIDER",
  "AI_MODEL",
  "AI_API_KEY",
  "AI_BASE_URL",
  "DEEPSEEK_API_KEY",
  "DEEPSEEK_MODEL",
  "DEEPSEEK_BASE_URL",
  "JEV_API_KEY",
  "DECISION_PROVIDER",
] as const;
const originalEnv = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]])
);

function chatResponse(content: string): Response {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-test",
      object: "chat.completion",
      created: 0,
      model: "deepseek-chat",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of ENV_KEYS) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("generateStructuredExplanation respects useRemoteAI", () => {
  const setup = () => {
    const { programs, rulesByProgram } = getData();
    const program = programs[0];
    const profile = createEmptyProfile();
    const gates = evaluateRulesDeterministic(
      program,
      rulesByProgram[program.id] ?? [],
      profile
    ).hardRequirements;
    const signals = computeLocalHeuristic(program, profile, gates);
    return { program, profile, gates, signals };
  };

  it("does not call the remote model when useRemoteAI is false", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    process.env.JEV_API_KEY = "jev-key";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { program, profile, gates, signals } = setup();

    const result = await generateStructuredExplanation(program, profile, gates, signals, {
      useRemoteAI: false,
    });

    expect(result.used).toBe("template");
    expect(result.model).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("calls the default model through AI SDK when useRemoteAI is true", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    const fetchMock = vi.fn().mockResolvedValue(
      chatResponse(
        JSON.stringify({
          summaryReason: "远程解释",
          strengths: [
            {
              title: "远程亮点",
              detail: "远程亮点详情",
              studentFact: "学生事实",
              projectBasis: "项目依据",
            },
          ],
          optionalUpgrades: [
            {
              title: "远程补强",
              detail: "远程补强详情",
              studentFact: "当前情况",
              projectBasis: "项目参考",
            },
          ],
        })
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const { program, profile, gates, signals } = setup();

    const result = await generateStructuredExplanation(program, profile, gates, signals, {
      useRemoteAI: true,
    });

    expect(result.used).toBe("deepseek");
    expect(result.model).toBe("deepseek-chat");
    expect(result.summaryReason).toBe("远程解释");
    expect(result.strengths[0]?.title).toBe("远程亮点");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.deepseek.com/chat/completions");
    expect(JSON.parse(String(init.body)).model).toBe("deepseek-chat");
  });

  it("falls back to a full template for nested empty fields, missing arrays, or any template borrowing", async () => {
    process.env.AI_PROVIDER = "deepseek";
    process.env.AI_MODEL = "deepseek-chat";
    process.env.AI_API_KEY = "test-key";

    const validBullet = {
      title: "远程标题",
      detail: "远程详情",
      studentFact: "远程学生事实",
      projectBasis: "远程项目依据",
    };
    const invalidPayloads = [
      { summaryReason: "valid summary", strengths: [{}], optionalUpgrades: [{}] },
      { summaryReason: "valid summary", strengths: [validBullet] },
      { summaryReason: "valid summary", optionalUpgrades: [validBullet] },
      {
        summaryReason: "valid summary",
        strengths: [{ ...validBullet, title: "   " }],
        optionalUpgrades: [validBullet],
      },
      // Empty arrays or partially empty arrays would otherwise borrow template bullets
      { summaryReason: "valid summary", strengths: [], optionalUpgrades: [] },
      { summaryReason: "valid summary", strengths: [], optionalUpgrades: [validBullet] },
      { summaryReason: "valid summary", strengths: [validBullet], optionalUpgrades: [] },
    ];

    const fetchMock = vi.fn();
    for (const payload of invalidPayloads) {
      fetchMock.mockResolvedValueOnce(chatResponse(JSON.stringify(payload)));
    }
    vi.stubGlobal("fetch", fetchMock);

    for (const _ of invalidPayloads) {
      const { program, profile, gates, signals } = setup();
      const result = await generateStructuredExplanation(
        program,
        profile,
        gates,
        signals,
        { useRemoteAI: true }
      );
      expect(result.used).toBe("template");
      expect(result.model).toBeNull();
      expect(result.summaryReason).not.toBe("valid summary");
      for (const b of [...result.strengths, ...result.optionalUpgrades]) {
        expect(b.title.trim().length).toBeGreaterThan(0);
        expect(b.detail.trim().length).toBeGreaterThan(0);
        expect(b.studentFact.trim().length).toBeGreaterThan(0);
        expect(b.projectBasis.trim().length).toBeGreaterThan(0);
      }
    }
    expect(fetchMock).toHaveBeenCalledTimes(invalidPayloads.length);
  });

  it("accepts fully valid non-empty remote output without template mixing", async () => {
    process.env.AI_PROVIDER = "deepseek";
    process.env.AI_MODEL = "deepseek-chat";
    process.env.AI_API_KEY = "test-key";
    const validBullet = {
      title: "  量化课程契合  ",
      detail: "  远程详情  ",
      studentFact: "  学生事实  ",
      projectBasis: "  项目依据  ",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        chatResponse(
          JSON.stringify({
            summaryReason: "  远程总体判断  ",
            strengths: [validBullet],
            optionalUpgrades: [validBullet],
          })
        )
      )
    );
    const { program, profile, gates, signals } = setup();
    const result = await generateStructuredExplanation(
      program,
      profile,
      gates,
      signals,
      { useRemoteAI: true }
    );
    expect(result.used).toBe("deepseek");
    expect(result.summaryReason).toBe("远程总体判断");
    expect(result.strengths[0]?.title).toBe("量化课程契合");
    expect(result.optionalUpgrades[0]?.title).toBe("量化课程契合");
  });

  it("falls back to template when the model omits required fields", async () => {
    process.env.AI_PROVIDER = "deepseek";
    process.env.AI_MODEL = "deepseek-chat";
    process.env.AI_API_KEY = "test-key";
    const fetchMock = vi.fn().mockResolvedValue(chatResponse(JSON.stringify({})));
    vi.stubGlobal("fetch", fetchMock);
    const { program, profile, gates, signals } = setup();

    const result = await generateStructuredExplanation(program, profile, gates, signals, {
      useRemoteAI: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.used).toBe("template");
    expect(result.model).toBeNull();
  });
});

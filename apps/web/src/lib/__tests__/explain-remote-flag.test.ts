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
          strengths: [],
          optionalUpgrades: [],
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
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.deepseek.com/chat/completions");
    expect(JSON.parse(String(init.body)).model).toBe("deepseek-chat");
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

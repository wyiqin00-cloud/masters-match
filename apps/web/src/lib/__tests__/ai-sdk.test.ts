import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  classifyAIError,
  generateAIObject,
  generateAIText,
  getAIConfig,
  getAIPublicStatus,
  isAIConfigured,
} from "../ai";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import {
  computeLocalHeuristic,
  evaluateSystemOne,
} from "../decision-provider";
import {
  extractProfileFromText,
  generateStructuredExplanation,
} from "../llm-service";
import { diagnoseProgram } from "../match-engine";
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
      model: "test-model",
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

function setupDecision() {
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

describe("shared AI model config", () => {
  it("exposes only availability and display name, never the API key", () => {
    process.env.AI_PROVIDER = "openai-compatible";
    process.env.AI_MODEL = "qwen-plus";
    process.env.AI_API_KEY = "secret-key";
    process.env.AI_BASE_URL = "https://compat.example/v1";

    const status = getAIPublicStatus();
    expect(status.available).toBe(true);
    expect(status.provider).toBe("openai-compatible");
    expect(status.model).toBe("qwen-plus");
    expect(status.displayName).toContain("qwen-plus");
    expect(JSON.stringify(status)).not.toContain("secret-key");
    expect(getAIConfig()?.apiKey).toBe("secret-key");
  });

  it("reads legacy DEEPSEEK_* config for migration", () => {
    process.env.DEEPSEEK_API_KEY = "legacy-key";
    process.env.DEEPSEEK_MODEL = "deepseek-reasoner";
    process.env.DEEPSEEK_BASE_URL = "https://legacy.example";

    const config = getAIConfig();
    expect(config).toMatchObject({
      provider: "deepseek",
      model: "deepseek-reasoner",
      apiKey: "legacy-key",
      baseUrl: "https://legacy.example",
    });
  });

  it("requires AI_BASE_URL for an OpenAI-compatible provider", () => {
    process.env.AI_PROVIDER = "openai-compatible";
    process.env.AI_MODEL = "qwen-plus";
    process.env.AI_API_KEY = "secret-key";
    const status = getAIPublicStatus();
    expect(status.available).toBe(false);
    expect(status.reason).toBe("missing_base_url");
    expect(isAIConfigured()).toBe(false);
  });

  it("does not mix legacy DeepSeek url, model, or key into openai-compatible config", () => {
    process.env.AI_PROVIDER = "openai-compatible";
    process.env.AI_API_KEY = "new-key";
    process.env.DEEPSEEK_BASE_URL = "https://api.deepseek.com";
    process.env.DEEPSEEK_MODEL = "deepseek-reasoner";
    process.env.DEEPSEEK_API_KEY = "old-deepseek-key";

    expect(getAIConfig()).toBeNull();
    expect(getAIPublicStatus()).toMatchObject({
      available: false,
      reason: "missing_base_url",
    });

    process.env.AI_BASE_URL = "https://compat.example/v1";
    const config = getAIConfig();
    expect(config?.baseUrl).toBe("https://compat.example/v1");
    expect(config?.model).toBe("gpt-4o-mini");
    expect(config?.apiKey).toBe("new-key");

    delete process.env.AI_API_KEY;
    expect(getAIConfig()).toBeNull();
  });

  it("switches provider, model and request target from runtime config", async () => {
    const schema = z.object({ ok: z.string() });

    process.env.AI_PROVIDER = "deepseek";
    process.env.AI_MODEL = "deepseek-chat";
    process.env.AI_API_KEY = "key-1";
    process.env.AI_BASE_URL = "https://deepseek.example";
    const deepseekFetch = vi.fn().mockResolvedValue(chatResponse('{"ok":"yes"}'));
    vi.stubGlobal("fetch", deepseekFetch);
    const first = await generateAIObject({ schema, prompt: "hi", system: "sys" });
    expect(first.provider).toBe("deepseek");
    expect(first.model).toBe("deepseek-chat");
    expect(first.object.ok).toBe("yes");
    const [url1, init1] = deepseekFetch.mock.calls[0] as [string, RequestInit];
    expect(url1).toBe("https://deepseek.example/chat/completions");
    expect(JSON.parse(String(init1.body)).model).toBe("deepseek-chat");

    process.env.AI_PROVIDER = "openai-compatible";
    process.env.AI_MODEL = "qwen-plus";
    process.env.AI_API_KEY = "key-2";
    process.env.AI_BASE_URL = "https://compat.example/v1";
    const compatFetch = vi.fn().mockResolvedValue(chatResponse('{"ok":"yes"}'));
    vi.stubGlobal("fetch", compatFetch);
    const second = await generateAIObject({ schema, prompt: "hi", system: "sys" });
    expect(second.provider).toBe("openai-compatible");
    expect(second.model).toBe("qwen-plus");
    const [url2, init2] = compatFetch.mock.calls[0] as [string, RequestInit];
    expect(url2).toBe("https://compat.example/v1/chat/completions");
    expect(JSON.parse(String(init2.body)).model).toBe("qwen-plus");
    expect(deepseekFetch).toHaveBeenCalledTimes(1);
    expect(compatFetch).toHaveBeenCalledTimes(1);
    expect(compatFetch.mock.calls[0][0]).not.toContain("deepseek.example");
  });
});

describe("remote AI guards and failure handling", () => {
  it("makes zero model requests when useRemoteAI is false even with Jev + AI configured", async () => {
    process.env.AI_PROVIDER = "deepseek";
    process.env.AI_MODEL = "deepseek-chat";
    process.env.AI_API_KEY = "test-key";
    process.env.JEV_API_KEY = "jev-key";
    process.env.DECISION_PROVIDER = "auto";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { program, profile, gates, signals } = setupDecision();

    const localSignals = await evaluateSystemOne(program, profile, gates, false);
    const explanation = await generateStructuredExplanation(
      program,
      profile,
      gates,
      signals,
      { useRemoteAI: false }
    );
    const report = await diagnoseProgram(program.id, profile, { useRemoteAI: false });

    expect(localSignals.provider).toBe("heuristic");
    expect(explanation.used).toBe("template");
    expect(report?.providerUsed.systemOne).toBe("heuristic");
    expect(report?.providerUsed.explainer).toBe("template");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to local heuristic when the decision output misses fields", async () => {
    process.env.AI_PROVIDER = "deepseek";
    process.env.AI_MODEL = "deepseek-chat";
    process.env.AI_API_KEY = "test-key";
    process.env.DECISION_PROVIDER = "ai";
    const fetchMock = vi
      .fn()
      .mockResolvedValue(chatResponse(JSON.stringify({ experienceFit: 0.5 })));
    vi.stubGlobal("fetch", fetchMock);
    const { program, profile, gates } = setupDecision();

    const signals = await evaluateSystemOne(program, profile, gates, true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signals.provider).toBe("heuristic");
  });

  it("marks local regex source when resume extraction returns invalid JSON", async () => {
    process.env.AI_API_KEY = "test-key";
    const fetchMock = vi.fn().mockResolvedValue(chatResponse("not-json"));
    vi.stubGlobal("fetch", fetchMock);

    const result = await extractProfileFromText(
      "张三 中山大学 金融学 GPA 3.7/4.0 雅思 7.0 两段实习"
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.provider).toBe("local-regex");
    expect(result.profile.eligibility.undergradSchool).toBe("中山大学");
  });

  it("falls back to local regex when resume output has invalid field values or missing groups", async () => {
    process.env.AI_PROVIDER = "openai-compatible";
    process.env.AI_BASE_URL = "https://compat.example/v1";
    process.env.AI_API_KEY = "test-key";

    const validProfileJson = {
      eligibility: {
        undergradSchool: "某大学",
        major: null,
        rankScope: null,
        rankPercent: null,
        baoyanStatus: null,
        englishTest: "IELTS",
        ieltsOverall: 7,
        ieltsListening: null,
        ieltsReading: null,
        ieltsWriting: null,
        ieltsSpeaking: null,
        toeflOverall: null,
        cet6Score: null,
        standardizedTest: null,
        gmatScore: null,
        greScore: null,
        greQuant: null,
        prerequisites: [],
      },
      competitiveness: {
        gpa: 3.5,
        gpaScale: 4,
        internships: [],
        research: [],
        competitions: [],
        overseasExperience: null,
      },
      preferences: {
        careerDirections: [],
        targetRegions: [],
        budgetMaxWan: null,
        preferredDurationMaxMonths: null,
        degreePreference: null,
      },
    };

    const badIelts = structuredClone(validProfileJson);
    badIelts.eligibility.ieltsOverall = 99;
    const badGpa = structuredClone(validProfileJson) as Record<string, any>;
    badGpa.competitiveness.gpa = "A+";
    const missingGroup = structuredClone(validProfileJson) as Record<string, any>;
    delete missingGroup.preferences;

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(chatResponse(JSON.stringify(badIelts)))
      .mockResolvedValueOnce(chatResponse(JSON.stringify(badGpa)))
      .mockResolvedValueOnce(chatResponse(JSON.stringify(missingGroup)))
      .mockResolvedValueOnce(chatResponse(JSON.stringify(validProfileJson)));
    vi.stubGlobal("fetch", fetchMock);

    const text = "张三 中山大学 金融学 GPA 3.5/4.0 雅思 7.0";
    for (let i = 0; i < 3; i++) {
      const res = await extractProfileFromText(text);
      expect(res.provider).toBe("local-regex");
    }

    const ok = await extractProfileFromText(text);
    expect(ok.provider).not.toBe("local-regex");
    expect(ok.profile.eligibility.ieltsOverall).toBe(7);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("reports timeout errors and still rejects empty tool output", async () => {
    process.env.AI_API_KEY = "test-key";
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new DOMException("The operation was aborted.", "TimeoutError"));
    vi.stubGlobal("fetch", fetchMock);
    const error = await generateAIText({ prompt: "hello" }).catch((e) => e);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(Error);
    expect(classifyAIError(error).code).toBe("timeout");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(chatResponse(""))
    );
    const emptyError = await generateAIText({ prompt: "hello" }).catch((e) => e);
    expect(classifyAIError(emptyError).label).toContain("无效");
  });
});

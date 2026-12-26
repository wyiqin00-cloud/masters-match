import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { computeLocalHeuristic } from "../decision-provider";
import { generateStructuredExplanation } from "../llm-service";
import { evaluateRulesDeterministic } from "../rule-engine";

const originalKey = process.env.DEEPSEEK_API_KEY;

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY;
  else process.env.DEEPSEEK_API_KEY = originalKey;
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
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { program, profile, gates, signals } = setup();

    const result = await generateStructuredExplanation(program, profile, gates, signals, {
      useRemoteAI: false,
    });

    expect(result.used).toBe("template");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("calls the remote model when useRemoteAI is true", async () => {
    process.env.DEEPSEEK_API_KEY = "test-key";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summaryReason: "远程解释",
                strengths: [],
                optionalUpgrades: [],
              }),
            },
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { program, profile, gates, signals } = setup();

    const result = await generateStructuredExplanation(program, profile, gates, signals, {
      useRemoteAI: true,
    });

    expect(result.used).toBe("deepseek");
    expect(result.summaryReason).toBe("远程解释");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

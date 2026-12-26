import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { evaluateRulesDeterministic } from "../rule-engine";
import { mergeSandboxIntoProfile } from "../profile-sync";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";

describe("mergeSandboxIntoProfile language 未考", () => {
  it("clears stale IELTS/TOEFL scores so old 7.5 no longer satisfies hard gates", () => {
    const base = createEmptyProfile();
    base.eligibility.englishTest = "IELTS";
    base.eligibility.ieltsOverall = 7.5;
    base.eligibility.ieltsListening = 8;
    base.eligibility.ieltsReading = 8;
    base.eligibility.ieltsWriting = 8;
    base.eligibility.ieltsSpeaking = 8;
    base.eligibility.toeflOverall = 105;

    const merged = mergeSandboxIntoProfile(base, {
      ...DEFAULT_SANDBOX_STATE,
      language: "未考",
    });
    expect(merged.eligibility.englishTest).toBe("未考");
    expect(merged.eligibility.ieltsOverall).toBeNull();
    expect(merged.eligibility.ieltsWriting).toBeNull();
    expect(merged.eligibility.ieltsOverallRange).toBeNull();
    expect(merged.eligibility.toeflOverall).toBeNull();

    const { programById, rulesByProgram } = getData();
    const id = "masters.reczz28lQgITsg96";
    const res = evaluateRulesDeterministic(
      programById.get(id)!,
      rulesByProgram[id] ?? [],
      merged
    );
    const gate = res.hardRequirements.find((g) => g.id === "english-gate")!;
    expect(gate.status).not.toBe("符合");
  });
});

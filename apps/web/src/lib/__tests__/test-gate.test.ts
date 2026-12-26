import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { evaluateRulesDeterministic } from "../rule-engine";

describe("standardized test gate when required but unfilled", () => {
  it("marks unfilled required tests as 待核 rather than 不符合 for Bonn and Duke", () => {
    const { programById, rulesByProgram } = getData();
    const profile = createEmptyProfile();
    profile.eligibility.gmatScore = null;
    profile.eligibility.greScore = null;
    profile.eligibility.standardizedTest = null;

    for (const [id, exam] of [
      ["phd.eu-c45b4e38d8c4", "GRE"],
      ["phd.reczz28mcTelvyFi", "GRE General"],
    ]) {
      const program = programById.get(id);
      expect(program).toBeTruthy();
      expect(program!.admissions.testPolicy).toBe("必需");
      const result = evaluateRulesDeterministic(
        program!,
        rulesByProgram[id] ?? [],
        profile
      );
      const gate = result.hardRequirements.find((g) => g.id === "test-gate")!;
      expect(gate.status).toBe("待核");
      expect(gate.nextStep).toContain("正式申请前必须补交");
      expect(result.mustImprove.some((g) => g.id === "test-gate")).toBe(false);
      expect(result.studentMissing).toContain(`${exam} 成绩`);
    }
  });

  it("keeps required test gate 符合 when a score is provided", () => {
    const { programById, rulesByProgram } = getData();
    const id = "phd.eu-c45b4e38d8c4";
    const program = programById.get(id)!;
    const profile = createEmptyProfile();
    profile.eligibility.greScore = 325;

    const result = evaluateRulesDeterministic(
      program,
      rulesByProgram[id] ?? [],
      profile
    );
    const gate = result.hardRequirements.find((g) => g.id === "test-gate")!;
    expect(gate.status).toBe("符合");
  });
});

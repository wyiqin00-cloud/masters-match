import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { evaluateRulesDeterministic } from "../rule-engine";

describe("standardized test preparation advice by accepted exam type", () => {
  it("recommends only GRE General for Duke and GRE for Bonn", () => {
    const { programById, rulesByProgram } = getData();
    const profile = createEmptyProfile();
    profile.eligibility.gmatScore = null;
    profile.eligibility.greScore = null;

    const cases = [
      { id: "phd.reczz28mcTelvyFi", exam: "GRE General" },
      { id: "phd.eu-c45b4e38d8c4", exam: "GRE" },
    ];
    for (const { id, exam } of cases) {
      const program = programById.get(id)!;
      const result = evaluateRulesDeterministic(
        program,
        rulesByProgram[id] ?? [],
        profile
      );
      const gate = result.hardRequirements.find((g) => g.id === "test-gate")!;
      expect(gate.nextStep).toBe(`该项目要求提交 ${exam}，需尽早安排备考与出分`);
      expect(gate.nextStep).not.toContain("GMAT 或 GRE");
      expect(result.studentMissing).toContain(`${exam} 成绩`);
    }
  });

  it("keeps GMAT or GRE advice when both exams are accepted", () => {
    const base = getData().programs[0];
    const program = {
      ...base,
      admissions: {
        ...base.admissions,
        testPolicy: "必需",
        standardizedTests: "必需：GMAT 或 GRE 均可。",
      },
    };
    const result = evaluateRulesDeterministic(program, [], createEmptyProfile());
    const gate = result.hardRequirements.find((g) => g.id === "test-gate")!;
    expect(gate.nextStep).toContain("GMAT 或 GRE");
  });
});

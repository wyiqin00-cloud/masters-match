import { describe, it, expect } from "vitest";
import { evaluateRulesDeterministic } from "../rule-engine";
import { createDemoLingnanProfile } from "../client-profile";
import { getData } from "../data";

describe("per-exam language score attribution (#136)", () => {
  it("USC Finance flags IELTS writing 5.5 below sub-min 6 with 0.5 gap", () => {
    const { programs } = getData();
    const program = programs.find((p) => p.id === "masters.reczz28lQgITsZPq")!;
    expect(program).toBeDefined();
    expect(program.admissions.ieltsMin).toBe(6.5);
    expect(program.admissions.ieltsSubMin).toBe(6);

    const profile = createDemoLingnanProfile();
    profile.eligibility.englishTest = "IELTS";
    profile.eligibility.ieltsOverall = 6.5;
    profile.eligibility.ieltsListening = 7;
    profile.eligibility.ieltsReading = 7;
    profile.eligibility.ieltsWriting = 5.5;
    profile.eligibility.ieltsSpeaking = 6.5;
    profile.eligibility.toeflOverall = null;

    const res = evaluateRulesDeterministic(program, [], profile);
    const gate = res.hardRequirements.find((g) => g.id === "english-gate")!;
    expect(gate.status).toBe("不符合");
    expect(res.mustImprove.some((g) => g.id === "english-gate")).toBe(true);
    expect(gate.nextStep).toContain("写作");
    expect(gate.nextStep).toContain("5.5");
    expect(gate.nextStep).toContain("6");
    expect(gate.nextStep).toContain("0.5");
  });

  it("NYU sample no longer treats IELTS 7 as below 9", () => {
    const { programs } = getData();
    const ids = [
      "masters.reczz28lQgITsaEu",
      "masters.reczz28lQgITsaKH",
      "masters.reczz28lQgITsaM3",
      "masters.reczz28lQgITsaQ1",
    ];
    for (const id of ids) {
      const program = programs.find((p) => p.id === id)!;
      expect(program.admissions.ieltsMin).toBe(6.5);
      expect(program.admissions.toeflMin).toBe(90);

      const profile = createDemoLingnanProfile();
      profile.eligibility.englishTest = "IELTS";
      profile.eligibility.ieltsOverall = 7;
      profile.eligibility.toeflOverall = null;
      const res = evaluateRulesDeterministic(program, [], profile);
      const gate = res.hardRequirements.find((g) => g.id === "english-gate")!;
      expect(gate.status).toBe("符合");
      expect(gate.nextStep ?? "").not.toContain("< 9");
    }
  });
  it("advisory TOEFL 100 conversion is not treated as hard minimum", () => {
    const { programById, rulesByProgram } = getData();
    for (const id of ["masters.reczz28lQgITshGs", "masters.reczz28lQgITshIc"]) {
      const program = programById.get(id)!;
      expect(program.admissions.toeflMin).toBeNull();
      const profile = createDemoLingnanProfile();
      profile.eligibility.ieltsOverall = null;
      profile.eligibility.englishTest = "TOEFL";
      profile.eligibility.toeflOverall = 95;
      const res = evaluateRulesDeterministic(program, rulesByProgram[id] ?? [], profile);
      const gate = res.hardRequirements.find((g) => g.id === "english-gate")!;
      expect(gate.status).not.toBe("不符合");
    }
  });

});

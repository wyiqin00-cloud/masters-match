import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { computeLocalHeuristic } from "../decision-provider";
import { evaluateRulesDeterministic } from "../rule-engine";
import type { StudentProfile } from "../types";

const FORDHAM_MSBA_ID = "masters.reczz28lQgITsg96";

function fordhamProfile(major: string): StudentProfile {
  const profile = createEmptyProfile();
  profile.eligibility.major = major;
  profile.eligibility.englishTest = "IELTS";
  profile.eligibility.ieltsOverall = 7.5;
  profile.eligibility.standardizedTest = "GRE";
  profile.eligibility.greScore = 325;
  profile.eligibility.greQuant = 166;
  profile.competitiveness.gpa = 3.7;
  profile.competitiveness.gpaScale = 4;
  return profile;
}

function fordhamSignals(profile: StudentProfile) {
  const { programById, rulesByProgram } = getData();
  const program = programById.get(FORDHAM_MSBA_ID);
  expect(program).toBeTruthy();
  const gates = evaluateRulesDeterministic(
    program!,
    rulesByProgram[FORDHAM_MSBA_ID] ?? [],
    profile
  ).hardRequirements;
  return computeLocalHeuristic(program!, profile, gates);
}

describe("quant skill signal", () => {
  it("keeps Fordham experience score and tier identical for 市场营销 vs Marketing", () => {
    const zh = fordhamSignals(fordhamProfile("市场营销"));
    const en = fordhamSignals(fordhamProfile("Marketing"));
    expect(en.experienceFit).toBe(zh.experienceFit);
    expect(en.tier).toBe(zh.tier);
  });

  it("does not treat r inside English words as R programming", () => {
    const program = getData().programById.get(FORDHAM_MSBA_ID)!;
    const profile = fordhamProfile("Marketing");
    const gates = evaluateRulesDeterministic(
      program,
      getData().rulesByProgram[FORDHAM_MSBA_ID] ?? [],
      profile
    ).hardRequirements;
    const baseline = computeLocalHeuristic(program, profile, gates);

    for (const word of ["Marketing", "Career Research", "Verbal Reasoning"]) {
      const p = fordhamProfile(word);
      const signals = computeLocalHeuristic(program, p, gates);
      expect(signals.experienceFit).toBe(baseline.experienceFit);
      expect(signals.rationale).not.toContain("数理/量化背景契合");
    }
  });

  it.each(["R", "R 语言", "R语言", "R 编程", "R语言基础"])(
    "recognizes explicit R language form %s as quantitative skill",
    (form) => {
      const program = getData().programById.get(FORDHAM_MSBA_ID)!;
      const baselineProfile = fordhamProfile("经济学");
      const gates = evaluateRulesDeterministic(
        program,
        getData().rulesByProgram[FORDHAM_MSBA_ID] ?? [],
        baselineProfile
      ).hardRequirements;
      const baseline = computeLocalHeuristic(program, baselineProfile, gates);

      const profile = fordhamProfile("经济学");
      profile.eligibility.prerequisites = [form];
      const signals = computeLocalHeuristic(program, profile, gates);
      expect(signals.experienceFit).toBeCloseTo(baseline.experienceFit + 0.14, 2);
      expect(signals.rationale).toContain("数理/量化背景契合");
    }
  );
});

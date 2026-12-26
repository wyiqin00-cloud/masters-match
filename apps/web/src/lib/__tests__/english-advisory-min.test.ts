import { describe, it, expect } from "vitest";
import { evaluateRulesDeterministic } from "../rule-engine";
import { computeLocalHeuristic } from "../decision-provider";
import { createDemoLingnanProfile } from "../client-profile";
import { getData } from "../data";

const UMICH_IDS = [
  "masters.reczz28lQgITsYiJ",
  "masters.reczz28lQgITsYk6",
  "masters.reczz28lQgITsYls",
  "masters.reczz28lQgITsYne",
];

describe("advisory English scores are not hard gates (#137)", () => {
  it("UMich four programs do not fail IELTS 6.5 and keep advisory 7.0 note", () => {
    const { programs } = getData();
    for (const id of UMICH_IDS) {
      const program = programs.find((p) => p.id === id)!;
      expect(program).toBeDefined();
      expect(program.admissions.ieltsMin).toBeNull();
      expect(program.admissions.toeflMin).toBeNull();

      const profile = createDemoLingnanProfile();
      profile.eligibility.ieltsOverall = 6.5;
      profile.eligibility.ieltsListening = 7;
      profile.eligibility.ieltsReading = 7;
      profile.eligibility.ieltsWriting = 6;
      profile.eligibility.ieltsSpeaking = 6;

      const res = evaluateRulesDeterministic(program, [], profile);
      const gate = res.hardRequirements.find((g) => g.id === "english-gate")!;
      expect(gate.status).not.toBe("不符合");
      expect(res.mustImprove.some((g) => g.id === "english-gate")).toBe(false);
      const signals = computeLocalHeuristic(program, profile, res.hardRequirements);
      expect(signals.tier).not.toBe("需补硬项");
      const noteText = `${gate.alternativeNote ?? ""} ${gate.nextStep ?? ""}`;
      expect(noteText).toContain("建议");
      expect(noteText).toContain("7.0");
      expect(noteText).toContain("提交");
    }
  });

  it("programs with explicit hard minimums still fail below threshold", () => {
    const { programs } = getData();
    const program = programs.find((p) => p.id === "masters.reczz28lQgITsYem")!;
    expect(program.admissions.ieltsMin).toBe(6.5);

    const profile = createDemoLingnanProfile();
    profile.eligibility.ieltsOverall = 6.0;
    const res = evaluateRulesDeterministic(program, [], profile);
    const gate = res.hardRequirements.find((g) => g.id === "english-gate")!;
    expect(gate.status).toBe("不符合");
    expect(res.mustImprove.some((g) => g.id === "english-gate")).toBe(true);
    expect(gate.nextStep).toContain("6.5");
  });
  it("school-wide no-min text still enforces explicit program IELTS minimum", () => {
    const base = getData().programs[0];
    const program = {
      ...base,
      teachingLanguage: "英语",
      admissions: {
        ...base.admissions,
        english: "不设全校最低分；本项目要求 IELTS 7.0",
        ieltsMin: 7.0,
        toeflMin: null,
        ieltsSubMin: null,
      },
    };
    const profile = createDemoLingnanProfile();
    profile.eligibility.englishTest = "IELTS";
    profile.eligibility.ieltsOverall = 6.5;
    profile.eligibility.ieltsListening = 7;
    profile.eligibility.ieltsReading = 7;
    profile.eligibility.ieltsWriting = 7;
    profile.eligibility.ieltsSpeaking = 7;
    const res = evaluateRulesDeterministic(program, [], profile);
    const gate = res.hardRequirements.find((g) => g.id === "english-gate")!;
    expect(gate.status).toBe("不符合");
  });
});

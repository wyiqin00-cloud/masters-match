import { describe, expect, it } from "vitest";
import { countProfileFilled, createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { computeLocalHeuristic } from "../decision-provider";
import { evaluateRulesDeterministic } from "../rule-engine";
import type { InternshipItem, StudentProfile } from "../types";

const BENTLEY_ACCOUNTING_ID = "masters.reczz28lQgITsgbf";

function bentleyProfile(internships: InternshipItem[] = []): StudentProfile {
  const profile = createEmptyProfile();
  profile.eligibility.undergradSchool = "复旦大学";
  profile.eligibility.englishTest = "IELTS";
  profile.eligibility.ieltsOverall = 7.5;
  profile.eligibility.standardizedTest = "GRE";
  profile.eligibility.greScore = 310;
  profile.competitiveness.gpa = 3.9;
  profile.competitiveness.gpaScale = 4;
  profile.competitiveness.internships = internships;
  return profile;
}

function bentleySignals(profile: StudentProfile) {
  const { programById, rulesByProgram } = getData();
  const program = programById.get(BENTLEY_ACCOUNTING_ID);
  expect(program).toBeTruthy();
  const gates = evaluateRulesDeterministic(
    program!,
    rulesByProgram[BENTLEY_ACCOUNTING_ID] ?? [],
    profile
  ).hardRequirements;
  return computeLocalHeuristic(program!, profile, gates);
}

const emptyInternship: InternshipItem = {
  org: "",
  role: "",
  durationMonths: 3,
  highlight: "",
  quality: "待评估",
};

describe("internship experience scoring", () => {
  it("scores Bentley accounting identically with or without an empty default internship", () => {
    const without = bentleySignals(bentleyProfile());
    const withEmpty = bentleySignals(bentleyProfile([emptyInternship]));
    expect(withEmpty.experienceFit).toBe(without.experienceFit);
    expect(withEmpty.tier).toBe(without.tier);
    expect(withEmpty.rationale).toBe(without.rationale);
  });

  it("ignores whitespace-only entries and default duration without content", () => {
    const base = bentleySignals(bentleyProfile()).experienceFit;
    for (const entry of [
      { ...emptyInternship, org: "   ", role: "  ", highlight: " " },
      { ...emptyInternship, durationMonths: 12 },
      { ...emptyInternship, quality: "头部机构" as const },
    ]) {
      expect(bentleySignals(bentleyProfile([entry])).experienceFit).toBe(base);
    }
  });

  it("does not count empty internships toward profile completeness", () => {
    const emptyBase = bentleyProfile();
    const withBlank = bentleyProfile([emptyInternship, { ...emptyInternship, durationMonths: null }]);
    expect(countProfileFilled(withBlank)).toEqual(countProfileFilled(emptyBase));

    const real = bentleyProfile([{ ...emptyInternship, org: "普华永道" }]);
    expect(countProfileFilled(real).filled).toBe(countProfileFilled(emptyBase).filled + 1);
  });

  it("still scores substantive internships, count bonuses and quality bonuses normally", () => {
    const base = bentleySignals(bentleyProfile()).experienceFit;
    const one = bentleySignals(
      bentleyProfile([{ org: "某科技公司", role: "", durationMonths: null, highlight: "", quality: "待评估" }])
    );
    expect(one.experienceFit).toBeCloseTo(base + 0.14, 2);

    const two = bentleySignals(
      bentleyProfile([
        { org: "某科技公司", role: "项目实习生", durationMonths: 3, highlight: "整理资料", quality: "常规实习" },
        { org: "", role: "运营实习生", durationMonths: null, highlight: "", quality: "待评估" },
      ])
    );
    expect(two.experienceFit).toBeCloseTo(base + 0.14 + 0.08, 2);

    const topTier = bentleySignals(
      bentleyProfile([
        { org: "头部科技公司", role: "项目实习生", durationMonths: 6, highlight: "撰写材料", quality: "头部机构" },
      ])
    );
    expect(topTier.experienceFit).toBeCloseTo(base + 0.14 + 0.06, 2);
  });

  it("does not let blank rows inflate count or quality bonuses alongside real internships", () => {
    const real: InternshipItem = {
      org: "某科技公司",
      role: "实习生",
      durationMonths: 2,
      highlight: "",
      quality: "常规实习",
    };
    const onlyReal = bentleySignals(bentleyProfile([real])).experienceFit;
    const mixed = bentleySignals(
      bentleyProfile([real, { ...emptyInternship, quality: "头部机构" }])
    ).experienceFit;
    expect(mixed).toBeCloseTo(onlyReal, 2);
  });
});

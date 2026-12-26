import { expect, it } from "vitest";
import { fallbackRegexExtract as parse } from "../resume-rules";

it("separates exam dates and future plans from actual scores", () => {
  expect(parse("本科金融专业，计划报考雅思，2027 年 3 月考试，GMAT 2026 年 12 月参加。").eligibility)
    .toMatchObject({ ieltsOverall: null, gmatScore: null, standardizedTest: null });
  expect(parse("IELTS（2025.12）7.5").eligibility.ieltsOverall).toBe(7.5);
  expect(parse("雅思7.5 计划明年再考").eligibility.ieltsOverall).toBe(7.5);
  expect(parse("GRE320 GMAT700").eligibility).toMatchObject({ greScore: 320, gmatScore: 700 });
  expect(parse("计划考 GRE320").eligibility.greScore).toBeNull();
  expect(parse("GRE 310，托福 100").eligibility).toMatchObject({ greScore: 310, toeflOverall: 100 });
});

it("does not award credit for negated courses or skills", () => {
  expect(parse("没修过线性代数").eligibility.prerequisites).toEqual([]);
  expect(parse("没学统计学").eligibility.prerequisites).toEqual([]);
  expect(parse("已修微积分而未修统计学").eligibility.prerequisites).toEqual(["微积分"]);
  expect(parse("未修微积分、线性代数和统计学，不会 Python 和 SQL。").eligibility.prerequisites).toEqual([]);
  expect(parse("已修微积分和线性代数，未修统计学").eligibility.prerequisites).toEqual(["微积分", "线性代数"]);
});

it.each([["88/100", 88, 100], ["4.50", 4.5, null], ["4.50/5.0", 4.5, 5], ["4.8/4", null, null]] as const)(
  "preserves the denominator in %s and never guesses one", (raw, gpa, gpaScale) => {
    expect(parse("GPA: " + raw).competitiveness).toMatchObject({ gpa, gpaScale });
  });

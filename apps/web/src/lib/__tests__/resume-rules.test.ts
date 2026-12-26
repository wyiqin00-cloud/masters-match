import { expect, it } from "vitest";
import { fallbackRegexExtract as parse } from "../resume-rules";

it("separates exam dates and future plans from actual scores", () => {
  expect(parse("本科金融专业，计划报考雅思，2027 年 3 月考试，GMAT 2026 年 12 月参加。").eligibility)
    .toMatchObject({ ieltsOverall: null, gmatScore: null, standardizedTest: null });
  expect(parse("IELTS（2025.12）7.5").eligibility.ieltsOverall).toBe(7.5);
  expect(parse("GRE 310，托福 100").eligibility).toMatchObject({ greScore: 310, toeflOverall: 100 });
});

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

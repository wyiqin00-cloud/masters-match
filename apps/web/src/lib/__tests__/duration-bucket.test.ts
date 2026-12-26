import { describe, expect, it } from "vitest";
import { durationBucket } from "../agent/sandbox-shared";

describe("durationBucket only labels clear one/two-year programs", () => {
  it("does not treat 9–15 month ranges as a clear two-year program", () => {
    expect(
      durationBucket({
        durationMonths: 15,
        durationText: "Traditional Finance 为 9–15 个月，Financial Analytics 为 12–15 个月",
      })
    ).toBeNull();
  });

  it("keeps clear one-year and two-year programs", () => {
    expect(durationBucket({ durationMonths: 9, durationText: "9个月（至少36学分）" })).toBe("one");
    expect(durationBucket({ durationMonths: 24, durationText: "通常2年" })).toBe("two");
  });

  it("does not infer two-year from a missing duration", () => {
    expect(durationBucket({ durationMonths: null, durationText: "待核" })).toBeNull();
    expect(durationBucket({ durationMonths: 16, durationText: "16个月" })).toBeNull();
  });

  it("does not read enrollment, graduation, or billing months as duration options", () => {
    expect(
      durationBucket({
        durationMonths: 12,
        durationText: "9–12 个月（9 月开学，次年 5 月或 8 月结束；11–13 门课）",
      })
    ).toBe("one");
    expect(
      durationBucket({
        durationMonths: 12,
        durationText: "12 个月（10 门课；量化金融班可选 1 月或 8 月入学）",
      })
    ).toBe("one");
    expect(
      durationBucket({
        durationMonths: 12,
        durationText: "12个月（9月入学，次年8月结束，分9月/1月/5月三期缴费）",
      })
    ).toBe("one");
  });

  it("keeps full-time duration when part-time year ranges do not cover it", () => {
    expect(
      durationBucket({
        durationMonths: 11,
        durationText: "全日制11个月完成；非全日制通常2–5年；最低10门课（30学分）",
      })
    ).toBe("one");
    expect(
      durationBucket({
        durationMonths: 12,
        durationText: "30学分；全日制1年，非全日制1.5-2年（7周/6周模块）",
      })
    ).toBe("one");
    expect(
      durationBucket({
        durationMonths: 24,
        durationText: "1–2 年（36 学分；通常 2 年完成）",
      })
    ).toBeNull();
  });

  it("still keeps real multi-duration options ambiguous", () => {
    expect(
      durationBucket({
        durationMonths: 12,
        durationText: "12个月或16个月（41学分）；兼读约2–3年",
      })
    ).toBeNull();
  });
});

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
});

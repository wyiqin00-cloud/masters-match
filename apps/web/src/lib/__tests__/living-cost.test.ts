import { describe, expect, it } from "vitest";
import type { CityLifestyle } from "../agent/types";
import {
  estimateAnnualLivingWan,
  estimateLivingCostWan,
} from "../agent/sandbox-shared";

describe("living cost estimation", () => {
  const london: CityLifestyle = {
    city: "伦敦",
    country: "英国",
    region: "欧洲",
    citySize: "大城市",
    carNeeded: "不需要（地铁/公交便利）",
    transit: "",
    climate: "",
    monthlyLivingCny: "约 ¥1.5–2.0 万/月（含租房）",
    chineseCommunity: "非常丰富",
    safetyNote: "",
    careerHub: "",
    schoolIds: [],
  };

  it("converts London monthly reference to an annual amount", () => {
    expect(estimateAnnualLivingWan(london, "英国")).toBeCloseTo(21, 5);
  });

  it("does not multiply an annual country fallback by 12 again", () => {
    expect(estimateAnnualLivingWan(null, "美国")).toBe(18);
    expect(estimateLivingCostWan(18, 12)).toBeCloseTo(18, 5);
  });

  it("accumulates by program months and rounds the total once", () => {
    const annual = estimateAnnualLivingWan(london, "英国");
    const total12 = Math.round((46.7 + estimateLivingCostWan(annual, 12)!) * 10) / 10;
    expect(total12).toBeCloseTo(67.7, 5);
    expect(estimateLivingCostWan(annual, 9)).toBeCloseTo(15.75, 5);
    expect(estimateLivingCostWan(annual, 18)).toBeCloseTo(31.5, 5);
  });

  it("returns unknown instead of assuming a one-year duration", () => {
    expect(estimateLivingCostWan(21, null)).toBeNull();
  });

  it("does not cap programs longer than 30 months", () => {
    expect(estimateLivingCostWan(21, 36)).toBeCloseTo(63, 5);
  });

  it("prorates programs shorter than 9 months without a minimum-duration floor", () => {
    expect(estimateLivingCostWan(21.6, 8)).toBeCloseTo(14.4, 5);
    expect(estimateLivingCostWan(21.6, 6)).toBeCloseTo(10.8, 5);
    expect(estimateLivingCostWan(21.6, 3)).toBeCloseTo(5.4, 5);
  });
});

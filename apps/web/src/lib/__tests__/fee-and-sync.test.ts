import { describe, expect, it } from "vitest";
import { classifyFeeStatus } from "../fee-status";
import { mergeAgentSlotsIntoProfile, mergeSandboxIntoProfile } from "../profile-sync";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";
import { createEmptyProfile } from "../client-profile";

describe("classifyFeeStatus", () => {
  it("distinguishes free, funded doctoral, unpublished, known, and pending", () => {
    expect(
      classifyFeeStatus({ display: "约 ¥0.0 万", note: "官方免学费", tuitionWan: 0, kind: "master" })
        .kind
    ).toBe("free");
    expect(
      classifyFeeStatus({ display: "全奖资助/待核", tuitionWan: 0, kind: "doctoral" }).badgeLabel
    ).toBe("全奖 / 资助");
    expect(
      classifyFeeStatus({ display: "2027/28 费用尚未公布", tuitionWan: null }).kind
    ).toBe("not_published");
    expect(
      classifyFeeStatus({ display: "约 ¥25.0 万", tuitionWan: 25.0 }).kind
    ).toBe("known");
    expect(
      classifyFeeStatus({ display: "HKD 508,000/项目，拟定待批", tuitionWan: null }).kind
    ).toBe("pending");
    expect(
      classifyFeeStatus({ display: "待核", tuitionWan: null }).kind
    ).toBe("pending");
  });
});

describe("profile sync helpers", () => {
  it("maps generalized sandbox school tiers and preferences into StudentProfile", () => {
    const base = createEmptyProfile();
    const next = mergeSandboxIntoProfile(base, {
      ...DEFAULT_SANDBOX_STATE,
      school: "211",
      gpaBand: "85-90",
      language: "7.0+",
      regionFilter: "香港",
      budgetWan: 40,
      hasInternship: true,
    });
    expect(next.eligibility.undergradSchool).toBe("211高校");
    expect(next.eligibility.ieltsOverall).toBe(7.0);
    expect(next.preferences.targetRegions).toEqual(["香港"]);
    expect(next.preferences.budgetMaxWan).toBe(40);
    expect(next.competitiveness.internships.length).toBeGreaterThan(0);
  });

  it("syncs agent slots into StudentProfile", () => {
    const base = createEmptyProfile();
    const next = mergeAgentSlotsIntoProfile(base, {
      school: "复旦大学",
      gpa: "88",
      gpa_scale: "100分制",
      language: "雅思 7.0",
      regions_pref: "英国/新加坡",
      budget: "50-80万",
    });
    expect(next.eligibility.undergradSchool).toBe("复旦大学");
    expect(next.competitiveness.gpa).toBe(88);
    expect(next.competitiveness.gpaScale).toBe(100);
    expect(next.eligibility.ieltsOverall).toBe(7.0);
    expect(next.preferences.targetRegions).toEqual(["欧洲", "新加坡"]);
    expect(next.preferences.budgetMaxWan).toBe(80);
  });
});

import { describe, it, expect } from "vitest";
import { extractDeterministicSlots } from "../fallback-extract";
import { parseBudgetWan } from "../profile-parser";

/**
 * #48 评审反例回归：否定/经历与申请目标不得互相污染，预算只在明确
 * 预算语境里取数且区分上下限。
 */
describe("extractDeterministicSlots (#48 评审)", () => {
  it("keeps negated majors out of the profile", () => {
    const r = extractDeterministicSlots("我不想读商业分析");
    expect(r.updated_slots.target_major).toBeUndefined();
    // The positive form still records.
    const ok = extractDeterministicSlots("我想读商业分析");
    expect(ok.updated_slots.target_major).toBe("商业分析");
  });

  it("treats current location as background, not an application preference", () => {
    const r = extractDeterministicSlots("本科在英国，打算去新加坡");
    expect(r.updated_slots.regions_pref).toBe("新加坡");
    expect(r.updated_slots.regions_pref).not.toContain("欧洲");
  });

  it("drops negated regions and keeps the positive one", () => {
    const r = extractDeterministicSlots("不要欧洲，我只想去新加坡");
    expect(r.updated_slots.regions_pref).toBe("新加坡");
    expect(r.updated_slots.regions_pref).not.toContain("欧洲");

    const r2 = extractDeterministicSlots("不去美国，不考虑英国，想去香港");
    expect(r2.updated_slots.regions_pref).toBe("香港");
  });

  it("keeps positive region intent working", () => {
    const r = extractDeterministicSlots("想去新加坡和香港，也可以考虑欧洲");
    expect(r.updated_slots.regions_pref).toBe("香港、新加坡、欧洲");
  });

  it("still records regions asked directly", () => {
    const r = extractDeterministicSlots("香港、新加坡", "regions_pref");
    expect(r.updated_slots.regions_pref).toBe("香港、新加坡");
  });

  it("never reads an internship salary as a budget", () => {
    const r = extractDeterministicSlots("实习工资30万，预算还没想好");
    expect(r.updated_slots.budget).toBeUndefined();
  });

  it("does not turn a lower bound into a ceiling", () => {
    const r = extractDeterministicSlots("预算30万以上");
    expect(r.updated_slots.budget).toBeUndefined();
  });

  it("records explicit ceilings including single-digit amounts", () => {
    const r = extractDeterministicSlots("预算8万以内");
    expect(r.updated_slots.budget).toBe("8万以内");

    const r2 = extractDeterministicSlots("预算30万以内");
    expect(r2.updated_slots.budget).toBe("30万以内");

    const r3 = extractDeterministicSlots("学费预算大概 45 万");
    expect(r3.updated_slots.budget).toBe("45万以内");

    const r4 = extractDeterministicSlots("预算 30-50万");
    expect(r4.updated_slots.budget).toBe("50万以内");

    const r5 = extractDeterministicSlots("30", "budget");
    expect(r5.updated_slots.budget).toBe("30万以内");
  });

  it("honors an explicit budget scope and ignores its negated form", () => {
    const r = extractDeterministicSlots("不只算学费，要含生活费");
    expect(r.updated_slots.budget_scope).toBe("含生活费总计");

    const r2 = extractDeterministicSlots("只算学费");
    expect(r2.updated_slots.budget_scope).toBe("只算学费");

    const r3 = extractDeterministicSlots("不算生活费吗？按仅学费来");
    expect(r3.updated_slots.budget_scope).toBe("只算学费");
  });

  it("does not let one negated clause swallow a positive one in the same message", () => {
    const r = extractDeterministicSlots("不考虑北美，我想申欧洲的金融");
    expect(r.updated_slots.regions_pref).toBe("欧洲");
    // 想申欧洲的金融 = 地区意图明确；专业落在地区短语里，确定性解析
    // 不猜（#48：拿不准就不更新）。
    expect(r.updated_slots.target_major).toBeUndefined();
  });
});

describe("parseBudgetWan lower-bound guard (#48 评审)", () => {
  it("returns null for a lone lower bound", () => {
    expect(parseBudgetWan("30万以上")).toBeNull();
    expect(parseBudgetWan("50万起步")).toBeNull();
  });

  it("keeps ceilings, ranges and single digits", () => {
    expect(parseBudgetWan("30万以内")).toBe(30);
    expect(parseBudgetWan("8万以内")).toBe(8);
    expect(parseBudgetWan("60 万")).toBe(60);
    expect(parseBudgetWan("30-50万")).toBe(50);
    expect(parseBudgetWan("30")).toBe(30);
  });
});

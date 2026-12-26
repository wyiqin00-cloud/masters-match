import { describe, it, expect } from "vitest";
import { buildFallbackAck, extractDeterministicSlots } from "../fallback-extract";
import { parseBudgetWan, parseLanguage } from "../profile-parser";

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

describe("explicit profile facts survive offline extraction (#52 评审)", () => {
  it("future plans never overwrite the current grade or school/major", () => {
    // 我希望大三去英国交换，目前大二 → 大二, not 大三
    const r1 = extractDeterministicSlots("我希望大三去英国交换，目前大二");
    expect(r1.updated_slots.grade).toBe("大二");

    // 我想去清华大学金融 → nothing written as current school/major
    const r2 = extractDeterministicSlots("我想去清华大学金融");
    expect(r2.updated_slots.school).toBeUndefined();
    expect(r2.updated_slots.major).toBeUndefined();
    expect(r2.updated_slots.target_major).toBeUndefined();
  });

  it("keeps explicit scales and refuses impossible ones with a targeted reply", () => {
    // GPA 3.6，满分5 → both score and scale
    const b = extractDeterministicSlots("GPA 3.6，满分5");
    expect(b.updated_slots.gpa).toBe("3.6");
    expect(b.updated_slots.gpa_scale).toBe("5分制");

    // GPA 4.2/4.3 → the original denominator is kept, not normalized to 4
    const c = extractDeterministicSlots("GPA 4.2/4.3");
    expect(c.updated_slots.gpa).toBe("4.2/4.3");
    expect(c.updated_slots.gpa_scale).toBe("4.3分制");

    // GPA 4.8/4 → invalid; nothing is written and the ack asks for confirmation
    const a = extractDeterministicSlots("GPA 4.8/4");
    expect(a.updated_slots.gpa).toBeUndefined();
    expect(a.updated_slots.gpa_scale).toBeUndefined();
    const ack = buildFallbackAck(a, "GPA 4.8/4");
    expect(ack).toContain("4.8/4");
    expect(ack).toContain("请确认");
    expect(ack).not.toContain("没记下新条件");
  });

  it("keeps all sub-scores of one exam in one sentence and reads bare TOEFL totals", () => {
    const r = extractDeterministicSlots("雅思7.5，听力8，阅读7，写作6，口语6.5");
    expect(r.updated_slots.language).toBe("雅思 7.5");
    expect(r.updated_slots.language_score).toContain("听力8");
    expect(r.updated_slots.language_score).toContain("阅读7");
    expect(r.updated_slots.language_score).toContain("写作6");
    expect(r.updated_slots.language_score).toContain("口语6.5");
    const parsed = parseLanguage("雅思 7.5", String(r.updated_slots.language_score));
    expect(parsed.ieltsOverall).toBe(7.5);
    expect(parsed.ieltsListening).toBe(8);
    expect(parsed.ieltsReading).toBe(7);
    expect(parsed.ieltsWriting).toBe(6);
    expect(parsed.ieltsSpeaking).toBe(6.5);

    // Bare "100" while TOEFL was chosen and the total is being asked
    const t = extractDeterministicSlots("100", "language_score", {
      language: "托福已出分",
    });
    expect(t.updated_slots.language).toBe("托福 100");
    expect(t.updated_slots.language_score).toBe("托福 100");
  });
});

import { describe, it, expect } from "vitest";
import { extractDeterministicSlots, buildFallbackAck } from "../fallback-extract";

/**
 * 端到端验收回归：锁定 issue #48 与 #52 的验收条目在离线（无模型）路径上的行为。
 * 覆盖：目标专业记录与年级不误填（#48-1）、无法识别时确认语如实（#48-2）、
 * 可识别表达与主动跳过保留（#48-3）、lastAskedSlot 裸回答正确写入（#52-2）、
 * 非法分数不产生误导性确认（#52-3）。
 */
describe("issue #48 / #52 offline acceptance (#48)", () => {
  it("验收1: 我想读商业分析 → target_major 记录，grade 不写", () => {
    const r = extractDeterministicSlots("我想读商业分析");
    expect(r.updated_slots.target_major).toBe("商业分析");
    expect(r.updated_slots.grade).toBeUndefined();
    expect(r.skipped_slots).toEqual([]);
  });

  it("验收2: 无法识别 → ack 明确说没记下，允许补充", () => {
    const r = extractDeterministicSlots("呃今天天气不错啊");
    expect(Object.keys(r.updated_slots)).toHaveLength(0);
    const ack = buildFallbackAck(r, "呃今天天气不错啊");
    expect(ack).toContain("没记下");
    expect(ack).not.toContain("记下「");
  });

  it("验收2b: 确认语与实际变更一致（有记录时点名列出）", () => {
    const r = extractDeterministicSlots("我想读商业分析");
    const ack = buildFallbackAck(r, "我想读商业分析");
    expect(ack).toContain("目标专业");
  });

  it("验收3: 保留可识别表达（学校/专业/GPA/语言）", () => {
    const school = extractDeterministicSlots("中山大学 金融");
    expect(school.updated_slots.school).toBe("中山大学");
    expect(school.updated_slots.major).toBe("金融");
    const gpa = extractDeterministicSlots("GPA 3.7");
    expect(gpa.updated_slots.gpa).toBe("3.7");
    const lang = extractDeterministicSlots("雅思 7", "language_score");
    expect(lang.updated_slots.language).toContain("雅思");
    expect(lang.updated_slots.language_score).toBe("雅思 7");
  });

  it("验收3b: 主动跳过保留", () => {
    const r = extractDeterministicSlots("这项先跳过", "grade");
    expect(r.skipped_slots).toEqual(["grade"]);
    const ack = buildFallbackAck(r, "这项先跳过");
    expect(ack).toContain("跳过");
  });

  it("issue #52 验收2: 只回答当前问题时写入 lastAskedSlot 对应字段", () => {
    const gpa = extractDeterministicSlots("3.7", "gpa");
    expect(gpa.updated_slots.gpa).toBe("3.7");
    const rank = extractDeterministicSlots("前15%", "rank");
    expect(rank.updated_slots.rank).toBe("前15%");
  });

  it("issue #52 验收3: 无法识别不产生误导性成功确认（含 GPA 语境）", () => {
    const r = extractDeterministicSlots("GPA 4.8/4");
    expect(r.updated_slots.gpa).toBeUndefined();
    const ack = buildFallbackAck(r, "GPA 4.8/4");
    expect(ack).not.toContain("记下「");
  });
});

describe("reviewer P1 regressions (#81/#82)", () => {
  it("预算30万元以上 is a lower bound, not a ceiling (#81 P1)", () => {
    const r = extractDeterministicSlots("预算30万元以上");
    expect(r.updated_slots.budget).toBeUndefined();
    // 对照：明确上限仍正常记录
    expect(extractDeterministicSlots("预算最多30万元").updated_slots.budget).toBe("30万以内");
    expect(extractDeterministicSlots("预算30万以内").updated_slots.budget).toBe("30万以内");
  });

  it("goal statements never become achieved language scores (#82 P1)", () => {
    expect(extractDeterministicSlots("雅思想拿7分", "language_score").updated_slots.language).toBeUndefined();
    expect(extractDeterministicSlots("雅思7分是目标，不是成绩", "language_score").updated_slots.language).toBeUndefined();
    // 已有真实成绩时收到目标表达保持原分
    const keep = extractDeterministicSlots("目标雅思7分", "language_score", {
      language: "雅思 6.5",
      language_score: "雅思 6.5",
    });
    expect(keep.updated_slots.language).toBeUndefined();
    // 对照：真实成绩正常记录
    expect(
      extractDeterministicSlots("目前雅思6.5，目标雅思7分", "language_score").updated_slots.language
    ).toBe("雅思 6.5");
    expect(extractDeterministicSlots("雅思7", "language_score").updated_slots.language).toBe("雅思 7");
  });
});

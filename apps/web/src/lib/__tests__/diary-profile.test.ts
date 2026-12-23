import { describe, expect, it } from "vitest";
import {
  diaryFormToAgentState,
  DIARY_UNSURE,
  summarizeDiarySlots,
  type DiaryProfileForm,
} from "../agent/diary-profile";
import { mergeAgentSlotsIntoProfile } from "../profile-sync";
import { createEmptyProfile } from "../client-profile";

const filledForm: DiaryProfileForm = {
  grade: "大三",
  school: "中山大学",
  major: "金融 / 经济 / 会计",
  gpa: "3.7",
  gpaScale: "4.0 制",
  language: "雅思已出分",
  languageScore: "7.0",
  regions: ["英国 / 欧洲", "香港"],
  targetMajor: "金融 / 量化 / 风险",
  budget: "30–50 万",
  budgetScope: "只算学费",
  intake: "2027 秋",
  internships: "有 1–2 段普通实习",
};

describe("diary profile form -> agent state", () => {
  it("fills all core slots and records asked question ids", () => {
    const state = diaryFormToAgentState(filledForm);
    expect(state.slots).toMatchObject({
      grade: "大三",
      school: "中山大学",
      major: "金融 / 经济 / 会计",
      gpa: "3.7",
      gpa_scale: "4.0 制",
      language: "雅思已出分",
      language_score: "雅思 7.0",
      regions_pref: "英国 / 欧洲、香港",
      target_major: "金融 / 量化 / 风险",
      budget: "30–50 万",
      budget_scope: "只算学费",
      intake: "2027 秋",
      internships: "有 1–2 段普通实习",
    });
    expect(state.skipped).toEqual([]);
    expect(state.askedIds).toContain("M0.1");
    expect(state.askedIds).toContain("M4.2");

    const profile = mergeAgentSlotsIntoProfile(createEmptyProfile(), state.slots);
    expect(profile.eligibility.undergradSchool).toBe("中山大学");
    expect(profile.eligibility.ieltsOverall).toBe(7.0);
    expect(profile.competitiveness.gpa).toBe(3.7);
    expect(profile.competitiveness.gpaScale).toBe(4);
    expect(profile.preferences.budgetMaxWan).toBe(50);
    expect(profile.preferences.targetRegions).toEqual(["欧洲", "香港"]);
  });

  it("treats '还没想好' and blanks as skipped slots instead of values", () => {
    const state = diaryFormToAgentState({
      ...filledForm,
      grade: DIARY_UNSURE,
      school: "",
      gpa: DIARY_UNSURE,
      language: DIARY_UNSURE,
      regions: [DIARY_UNSURE],
      targetMajor: DIARY_UNSURE,
      budget: DIARY_UNSURE,
      intake: "",
      internships: DIARY_UNSURE,
    });
    expect(state.slots.grade).toBeUndefined();
    expect(state.slots.gpa).toBeUndefined();
    expect(state.slots.gpa_scale).toBeUndefined();
    expect(state.slots.language).toBeUndefined();
    expect(state.slots.regions_pref).toBeUndefined();
    expect(state.slots.budget).toBeUndefined();
    for (const slot of [
      "grade",
      "school",
      "gpa",
      "gpa_scale",
      "language",
      "language_score",
      "regions_pref",
      "target_major",
      "budget",
      "budget_scope",
      "intake",
      "internships",
    ] as const) {
      expect(state.skipped).toContain(slot);
    }
  });

  it("summarizes the saved diary entries for the first agent message", () => {
    const state = diaryFormToAgentState(filledForm);
    const summary = summarizeDiarySlots(state.slots);
    expect(summary).toContain("中山大学");
    expect(summary).toContain("GPA 3.7（4.0 制）");
    expect(summary).toContain("雅思 7.0");
    expect(summary).toContain("预算 30–50 万（只算学费）");
  });
});

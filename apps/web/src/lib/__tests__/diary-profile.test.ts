import { describe, expect, it, vi } from "vitest";
import {
  diaryFormToAgentState,
  DEFAULT_DIARY_FORM,
  DIARY_UNSURE,
  summarizeDiarySlots,
  type DiaryProfileForm,
} from "../agent/diary-profile";
import { applyAgentSlotsToSandbox, mergeAgentSlotsIntoProfile } from "../profile-sync";
import { createEmptyProfile } from "../client-profile";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";
import { evaluateSandbox } from "../agent/sandbox";
import { selectCandidateQuestions } from "../agent/state-machine";
import * as data from "../data";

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

  it("maps an 80+ / flexible budget to unlimited in sandbox and profile", () => {
    const agent = diaryFormToAgentState({
      ...filledForm,
      budget: "80 万以上 / 灵活",
    });
    const synced = applyAgentSlotsToSandbox(DEFAULT_SANDBOX_STATE, agent.slots);
    const profile = mergeAgentSlotsIntoProfile(createEmptyProfile(), agent.slots);
    expect(synced.state.budgetWan).toBe(999);
    expect(profile.preferences.budgetMaxWan).toBeNull();
  });

  it("maps high IELTS scores and TOEFL 80 to the proper sandbox bands", () => {
    for (const score of ["8.0", "8.5", "9.0"]) {
      const agent = diaryFormToAgentState({
        ...filledForm,
        language: "雅思已出分",
        languageScore: score,
      });
      expect(applyAgentSlotsToSandbox(DEFAULT_SANDBOX_STATE, agent.slots).state.language).toBe("7.0+");
      expect(mergeAgentSlotsIntoProfile(createEmptyProfile(), agent.slots).eligibility.ieltsOverall).toBe(Number(score));
    }
    const toefl = diaryFormToAgentState({
      ...filledForm,
      language: "托福已出分",
      languageScore: "80",
    });
    expect(applyAgentSlotsToSandbox(DEFAULT_SANDBOX_STATE, toefl.slots).state.language).toBe("6.5");
    expect(mergeAgentSlotsIntoProfile(createEmptyProfile(), toefl.slots).eligibility.toeflOverall).toBe(80);
  });

  it("keeps Chinese-taught preference separate from region and IELTS status", () => {
    const agent = diaryFormToAgentState({
      ...filledForm,
      language: "看中文项目",
      languageScore: "",
      regions: ["香港"],
    });
    const synced = applyAgentSlotsToSandbox(DEFAULT_SANDBOX_STATE, agent.slots);
    expect(synced.state.language).toBe("中文项目");
    expect(synced.state.regionFilter).toBe("香港");
    expect(synced.changed).toBe(true);
  });

  it("filters for Chinese-taught programs without adding an IELTS gap", () => {
    // Do not rely on an unverified project being tagged Chinese in the live catalog.
    const catalog = data.getData();
    const sample = catalog.listItems.find(
      (item) => item.kind === "master" && item.deadlineStatus !== "已截止" && item.tuitionWan !== null && item.tuitionWan > 0
    )!;
    const listItems = ["中文", "英语", "待核"].map((teachingLanguage) => ({
      ...sample, id: teachingLanguage, teachingLanguage,
    }));
    const spy = vi.spyOn(data, "getData").mockReturnValue({ ...catalog, listItems });
    try {
      const result = evaluateSandbox({
        ...DEFAULT_SANDBOX_STATE,
        language: "中文项目",
        discipline: "全部",
        regionFilter: "全球",
        rankingFloor: 999,
        budgetWan: 999,
      });
      expect(result.matchedCount).toBe(1);
      expect(result.unknownFeeCount).toBe(0);
      expect(result.buckets.flatMap((bucket) => bucket.items).map((item) => item.id)).toEqual(["中文"]);
      expect(result.hardGaps.some((gap) => gap.id === "lang")).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it("excludes Duke Kunshan Environmental Policy from the Chinese pending-fee pool (#149)", () => {
    const id = "ao.79a333c83381";
    const state = {
      ...DEFAULT_SANDBOX_STATE,
      regionFilter: "大陆",
      discipline: "经济学",
      rankingFloor: 999,
      budgetWan: 25,
      includeLiving: false,
    } as const;
    const pending = (language: "未考" | "中文项目", rejectedIds: string[]) =>
      evaluateSandbox({ ...state, language, rejectedIds }).unknownFeeCount;
    expect(pending("未考", []) - pending("未考", [id])).toBe(1);
    expect(pending("中文项目", [])).toBe(pending("中文项目", [id]));
    expect(data.getData().programById.get(id)?.teachingLanguage).toBe("英语");
  });

  it("defers a blank skipped form without marking every core slot as skipped", () => {
    const agent = diaryFormToAgentState(DEFAULT_DIARY_FORM, { deferUnfilled: true });
    expect(agent.slots).toEqual({});
    expect(agent.skipped).toEqual([]);
    expect(selectCandidateQuestions(agent, "", 1).questions.length).toBeGreaterThan(0);
  });
});

import { applyAgentSlotsToSandbox } from "./agent/sandbox-sync";
import { GPA_BAND_MIDPOINTS, slotsToStudentProfile } from "./agent/profile-parser";
import { DEFAULT_SANDBOX_STATE, selectedRegions, type RegionFilter } from "./agent/sandbox-shared";
import type { StudentProfile } from "@/lib/types";
import type { SandboxState } from "@/lib/agent/sandbox-shared";
import type { SlotKey } from "@/lib/agent/types";

export const SANDBOX_STORAGE_KEY = "xunjin_sandbox_state_v1";
export const AGENT_STORAGE_KEY = "xunjin_agent_state_v1";

/**
 * Sync SandboxState into the shared StudentProfile stored in AppContext
 * so /discover and /programs/[id] What-If sandbox reflect what the student just set.
 */
export function mergeSandboxIntoProfile(
  base: StudentProfile,
  state: SandboxState
): StudentProfile {
  const gpaRanges: Record<Exclude<SandboxState["gpaBand"], "未知">, { min: number; max: number }> = {
    "<80": { min: 0, max: 79.9 },
    "80-85": { min: 80, max: 85 },
    "85-90": { min: 85, max: 90 },
    "90+": { min: 90, max: 100 },
  };
  const schoolLabel =
    state.school === "其他"
      ? state.customSchool?.trim() || "其他本科"
      : state.school === "中山大学"
        ? "中山大学"
        : state.customSchool?.trim() || `${state.school}高校`;

  const englishTest: StudentProfile["eligibility"]["englishTest"] =
    state.language === "中文项目" || state.language === "未知"
      ? base.eligibility.englishTest
      : state.language === "未考"
        ? "未考"
        : "IELTS";
  const ieltsOverall =
    state.language === "7.0+" ? 7.0 : state.language === "6.5" ? 6.5 : null;

  const targetRegions = selectedRegions(state);

  const careerDirections =
    state.discipline === "全部" ? base.preferences.careerDirections : [state.discipline];

  const internships = state.hasInternship
    ? base.competitiveness.internships.length > 0
      ? base.competitiveness.internships
      : [{ org: "相关实习", role: "待补充细节", durationMonths: 3, highlight: "沙盘中已标记有实习经历" }]
    : base.competitiveness.internships;

  return {
    ...base,
    updatedAt: new Date().toISOString(),
    eligibility: {
      ...base.eligibility,
      undergradSchool: state.school === "未知" ? base.eligibility.undergradSchool : schoolLabel,
      englishTest,
      ieltsOverall: state.language === "未考" ? null : ieltsOverall ?? base.eligibility.ieltsOverall,
      ieltsOverallRange:
        state.language === "未考"
          ? null
          : state.language === "7.0+"
            ? { min: 7, max: 9 }
            : base.eligibility.ieltsOverallRange ?? null,
      ieltsListening: state.language === "未考" ? null : base.eligibility.ieltsListening,
      ieltsReading: state.language === "未考" ? null : base.eligibility.ieltsReading,
      ieltsWriting: state.language === "未考" ? null : base.eligibility.ieltsWriting,
      ieltsSpeaking: state.language === "未考" ? null : base.eligibility.ieltsSpeaking,
      toeflOverall: state.language === "未考" ? null : base.eligibility.toeflOverall,
    },
    competitiveness: {
      ...base.competitiveness,
      gpa: state.gpaBand === "未知" ? base.competitiveness.gpa : GPA_BAND_MIDPOINTS[state.gpaBand],
      gpaRange: state.gpaBand === "未知" ? base.competitiveness.gpaRange : gpaRanges[state.gpaBand],
      gpaScale: state.gpaBand === "未知" ? base.competitiveness.gpaScale : 100,
      internships,
    },
    preferences: {
      ...base.preferences,
      targetRegions,
      budgetMaxWan: state.budgetWan === 999 ? null : state.budgetWan,
      budgetIncludeLiving: state.includeLiving,
      careerDirections,
    },
  };
}

export { applyAgentSlotsToSandbox };

/**
 * Sync AgentStudio slots into the shared StudentProfile stored in AppContext.
 * Reuses the unified slotsToStudentProfile parser so sub-scores, scales, and
 * multiple internships are preserved consistently across routes.
 */
export function mergeAgentSlotsIntoProfile(
  base: StudentProfile,
  slots: Partial<Record<SlotKey, string>>
): StudentProfile {
  return slotsToStudentProfile(slots, base);
}

/** Hydration is read-only. Saved results take precedence over an older what-if scenario. */
export function restoreSandboxProfile(state: SandboxState, profile: StudentProfile): SandboxState {
  const e = profile.eligibility;
  const c = profile.competitiveness;
  const prefs = profile.preferences;
  const pendingScale = c.gpa != null && c.gpaScale == null;
  return applyAgentSlotsToSandbox(pendingScale ? { ...state, gpaBand: "未知" } : state, {
    school: e.undergradSchool ?? undefined,
    gpa: c.gpa != null && c.gpaScale ? `${c.gpa}/${c.gpaScale}` : undefined,
    language: e.englishTest === "未考" ? "未考"
      : e.englishTest === "TOEFL" && e.toeflOverall != null ? `托福 ${e.toeflOverall}`
      : e.ieltsOverall != null ? `雅思 ${e.ieltsOverall}` : undefined,
    internships: c.internships.length ? "有相关实习" : undefined,
    regions_pref: prefs.targetRegions.length ? prefs.targetRegions.join("、") : undefined,
    budget: prefs.budgetMaxWan != null ? `${prefs.budgetMaxWan}万` : undefined,
  }).state;
}

/** A what-if grade or language band is never an exact score for the archive. */
export function mergeSandboxChanges(base: StudentProfile, before: SandboxState, after: SandboxState) {
  const preferences = { ...base.preferences };
  if (before.budgetWan !== after.budgetWan) preferences.budgetMaxWan = after.budgetWan === 999 ? null : after.budgetWan;
  if (selectedRegions(before).join() !== selectedRegions(after).join()) preferences.targetRegions = selectedRegions(after);
  if (before.discipline !== after.discipline) preferences.careerDirections = after.discipline === "全部" ? [] : [after.discipline];
  if (JSON.stringify(preferences) === JSON.stringify(base.preferences)) return base;
  return { ...base, preferences };
}

/** Import recognized facts only. Band midpoints and empty extraction defaults are not facts. */
export function mergeExtractedProfile(base: StudentProfile, extracted: StudentProfile): StudentProfile {
  const eligibility = { ...base.eligibility };
  const competitiveness = { ...base.competitiveness };
  const recognized = (value: unknown) =>
    value != null && (typeof value !== "string" || value.trim() !== "") && (!Array.isArray(value) || value.length > 0);
  for (const [key, value] of Object.entries(extracted.eligibility)) {
    if (recognized(value) && Object.hasOwn(eligibility, key)) Object.assign(eligibility, { [key]: value });
  }
  for (const [key, value] of Object.entries(extracted.competitiveness)) {
    if (key === "gpaScale") continue;
    if (recognized(value) && Object.hasOwn(competitiveness, key)) Object.assign(competitiveness, { [key]: value });
  }
  if (extracted.competitiveness.gpa != null) {
    competitiveness.gpaScale = extracted.competitiveness.gpaScale ?? null;
  }
  if (extracted.eligibility.ieltsOverall != null) eligibility.englishTest = "IELTS";
  else if (extracted.eligibility.toeflOverall != null) eligibility.englishTest = "TOEFL";
  return { ...base, eligibility, competitiveness, confirmed: false, updatedAt: new Date().toISOString() };
}

export function profileAnswers(profile: StudentProfile): Partial<Record<SlotKey, string>> {
  const e = profile.eligibility;
  const c = profile.competitiveness;
  const slots: Partial<Record<SlotKey, string>> = {};
  if (e.undergradSchool) slots.school = e.undergradSchool;
  if (e.major) slots.major = e.major;
  if (c.gpa != null) {
    slots.gpa = c.gpaScale ? `${c.gpa}/${c.gpaScale}` : String(c.gpa);
    if (c.gpaScale) slots.gpa_scale = `${c.gpaScale}分制`;
  }
  if (e.englishTest === "未考") slots.language = "未考";
  else if (e.toeflOverall != null && (e.englishTest === "TOEFL" || e.ieltsOverall == null)) {
    slots.language = slots.language_score = `托福 ${e.toeflOverall}`;
  } else if (e.ieltsOverall != null) {
    slots.language = `雅思 ${e.ieltsOverall.toFixed(1)}`;
    const bands = [e.ieltsListening, e.ieltsReading, e.ieltsWriting, e.ieltsSpeaking]
      .flatMap((v, i) => v == null ? [] : [`${"LRWS"[i]}${v}`]);
    slots.language_score = [slots.language, ...bands].join(" ");
  }
  if (c.internships.length) slots.internships = `${c.internships.length} 段实习`;
  if (e.prerequisites.length) slots.courses = e.prerequisites.join("、");
  if (e.greScore != null) slots.gmat_gre = `GRE ${e.greScore}`;
  else if (e.gmatScore != null) slots.gmat_gre = `GMAT ${e.gmatScore}`;
  return slots;
}

/** A new score invalidates the old denominator, even if it came from chat. */
export function resumeSlots(
  previous: Partial<Record<SlotKey, string>>,
  answers: Partial<Record<SlotKey, string>>,
) {
  const slots = { ...previous, ...answers };
  if (answers.gpa && !answers.gpa_scale) delete slots.gpa_scale;
  return slots;
}

export function internshipAnswers(value: boolean | null): Partial<Record<SlotKey, string>> {
  return value == null ? {} : { internships: value ? "有相关实习" : "无实习" };
}

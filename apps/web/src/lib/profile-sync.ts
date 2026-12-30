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
  const gpaRanges: Record<SandboxState["gpaBand"], { min: number; max: number }> = {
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
    state.language === "中文项目"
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
      undergradSchool: schoolLabel,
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
      gpa: GPA_BAND_MIDPOINTS[state.gpaBand],
      gpaRange: gpaRanges[state.gpaBand],
      gpaScale: 100,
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

export { applyAgentSlotsToSandbox } from "./agent/sandbox-sync";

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

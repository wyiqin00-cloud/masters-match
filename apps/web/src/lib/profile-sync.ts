import type { StudentProfile } from "./types";
import type { SandboxState } from "./agent/sandbox-shared";
import { GPA_BAND_MIDPOINTS, slotsToStudentProfile } from "./agent/profile-parser";
import type { SlotKey } from "./agent/types";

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

  const targetRegions =
    state.regionFilter === "全球"
      ? []
      : [state.regionFilter];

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
      ieltsOverall: ieltsOverall ?? base.eligibility.ieltsOverall,
    },
    competitiveness: {
      ...base.competitiveness,
      gpa: GPA_BAND_MIDPOINTS[state.gpaBand],
      gpaScale: 100,
      internships,
    },
    preferences: {
      ...base.preferences,
      targetRegions,
      budgetMaxWan: state.budgetWan === 999 ? null : state.budgetWan,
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

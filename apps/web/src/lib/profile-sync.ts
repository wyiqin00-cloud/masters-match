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
  const gpaMap: Record<SandboxState["gpaBand"], number> = {
    "<80": 78,
    "80-85": 82.5,
    "85-90": 87.5,
    "90+": 92,
  };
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
    state.language === "未考" ? "未考" : "IELTS";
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
      ieltsOverallRange:
        state.language === "7.0+" ? { min: 7, max: 9 } : null,
    },
    competitiveness: {
      ...base.competitiveness,
      gpa: gpaMap[state.gpaBand],
      gpaRange: gpaRanges[state.gpaBand],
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

/**
 * Sync AgentStudio slots into the shared StudentProfile stored in AppContext.
 */
export function mergeAgentSlotsIntoProfile(
  base: StudentProfile,
  slots: Partial<Record<SlotKey, string>>
): StudentProfile {
  const next: StudentProfile = {
    ...base,
    updatedAt: new Date().toISOString(),
    eligibility: { ...base.eligibility },
    competitiveness: { ...base.competitiveness },
    preferences: { ...base.preferences },
  };

  if (slots.school) next.eligibility.undergradSchool = slots.school;
  if (slots.major) next.eligibility.major = slots.major;

  if (slots.gpa) {
    const m = slots.gpa.match(/(\d+(?:\.\d+)?)/);
    if (m) {
      const val = parseFloat(m[1]);
      next.competitiveness.gpa = val;
      next.competitiveness.gpaRange = null;
      if ((slots.gpa_scale ?? "").includes("100") || val > 5) {
        next.competitiveness.gpaScale = 100;
      } else if ((slots.gpa_scale ?? "").includes("5")) {
        next.competitiveness.gpaScale = 5;
      } else {
        next.competitiveness.gpaScale = 4;
      }
    }
  }

  const langStr = `${slots.language ?? ""} ${slots.language_score ?? ""}`.trim();
  if (/雅思|IELTS/i.test(langStr)) {
    next.eligibility.englishTest = "IELTS";
    const m = langStr.match(/(\d(?:\.\d)?)/);
    if (m) {
      const v = parseFloat(m[1]);
      if (v >= 4 && v <= 9) {
        next.eligibility.ieltsOverall = v;
        next.eligibility.ieltsOverallRange = null;
      }
    }
  } else if (/托福|TOEFL/i.test(langStr)) {
    next.eligibility.englishTest = "TOEFL";
    const m = langStr.match(/(\d{2,3})/);
    if (m) next.eligibility.toeflOverall = parseInt(m[1], 10);
  } else if (/还没考|未考/.test(langStr)) {
    next.eligibility.englishTest = "未考";
  }

  if (slots.regions_pref) {
    const regs: string[] = [];
    const cleaned = slots.regions_pref.replace(/新加坡/g, "");
    if (/北美|美国|美硕|美博|加拿大|加硕/.test(cleaned) || /(?<!新)加(?!坡)/.test(cleaned) && /北|美|国/.test(cleaned)) {
      regs.push("北美");
    }
    if (/欧|英|法|德|荷|瑞/.test(cleaned)) regs.push("欧洲");
    if (/港|HK/i.test(cleaned)) regs.push("香港");
    if (/新加坡|NUS|NTU|SMU/i.test(slots.regions_pref)) regs.push("新加坡");
    if (/澳|悉尼|墨尔本|UNSW/i.test(cleaned)) regs.push("澳洲");
    if (/大陆|国内|清北|中大/.test(cleaned)) regs.push("大陆");
    if (regs.length > 0) next.preferences.targetRegions = regs;
  }

  if (slots.budget) {
    if (/30\s*万以内|30万内/.test(slots.budget)) next.preferences.budgetMaxWan = 30;
    else if (/30[–-]50/.test(slots.budget)) next.preferences.budgetMaxWan = 50;
    else if (/50[–-]80/.test(slots.budget)) next.preferences.budgetMaxWan = 80;
    else {
      const bm = slots.budget.match(/(\d{2,3})/);
      if (bm) next.preferences.budgetMaxWan = parseInt(bm[1], 10);
    }
  }

  if (slots.target_major) {
    next.preferences.careerDirections = [slots.target_major];
  }

  return next;
}

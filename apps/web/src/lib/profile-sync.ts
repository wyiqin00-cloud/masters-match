import type { StudentProfile } from "@/lib/types";
import type { SandboxState } from "@/lib/agent/sandbox-shared";
import type { SlotKey } from "@/lib/agent/types";
import {
  parseBudgetMaxWan,
  parseGpa,
  parseLanguage,
  parseRegions,
  pctToGpaBand,
} from "./agent/slot-parser";

export const SANDBOX_STORAGE_KEY = "xunjin_sandbox_state_v1";
export const AGENT_STORAGE_KEY = "xunjin_agent_state_v1";
export const AGENT_CHAT_STORAGE_KEY = "xunjin_agent_chat_v1";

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

  const targetRegions = state.regionFilter === "全球" ? [] : [state.regionFilter];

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
      ieltsOverall: state.language === "未考" ? null : (ieltsOverall ?? base.eligibility.ieltsOverall),
    },
    competitiveness: {
      ...base.competitiveness,
      gpa: gpaMap[state.gpaBand],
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
 * Reverse bridge: hydrate SandboxState levers from a saved StudentProfile
 * (e.g. uploaded/edited on /profile) so the homepage stays in sync both ways.
 */
export function mergeProfileIntoSandbox(
  base: SandboxState,
  profile: StudentProfile
): SandboxState {
  const next: SandboxState = { ...base };
  const school = profile.eligibility.undergradSchool?.trim();
  if (school) {
    if (/中山|中大|SYSU|Sun Yat-sen/i.test(school)) {
      next.school = "中山大学";
      next.customSchool = "";
    } else if (/^985/.test(school)) {
      next.school = "985";
      next.customSchool = "";
    } else if (/^211/.test(school)) {
      next.school = "211";
      next.customSchool = "";
    } else if (/双非/.test(school)) {
      next.school = "双非";
      next.customSchool = "";
    } else if (/海本/.test(school)) {
      next.school = "海本";
      next.customSchool = "";
    } else {
      next.school = "其他";
      next.customSchool = school;
    }
  }

  if (profile.competitiveness.gpa !== null && profile.competitiveness.gpa > 0) {
    const scale = profile.competitiveness.gpaScale ?? (profile.competitiveness.gpa > 5 ? 100 : 4);
    const pct =
      scale === 100
        ? profile.competitiveness.gpa
        : (profile.competitiveness.gpa / scale) * 100;
    next.gpaBand = pctToGpaBand(pct);
  }

  if (profile.eligibility.englishTest === "未考") {
    next.language = "未考";
  } else if (profile.eligibility.ieltsOverall !== null) {
    next.language = profile.eligibility.ieltsOverall >= 7 ? "7.0+" : "6.5";
  } else if (profile.eligibility.toeflOverall !== null) {
    next.language = profile.eligibility.toeflOverall >= 98 ? "7.0+" : "6.5";
  }

  if (profile.competitiveness.internships.length > 0) {
    next.hasInternship = true;
  }

  if (profile.preferences.budgetMaxWan !== null && profile.preferences.budgetMaxWan > 0) {
    next.budgetWan =
      profile.preferences.budgetMaxWan >= 100
        ? 999
        : Math.max(25, Math.min(95, profile.preferences.budgetMaxWan));
  }

  if (profile.preferences.targetRegions.length === 1) {
    const r = profile.preferences.targetRegions[0];
    if (["欧洲", "北美", "香港", "新加坡", "澳洲", "大陆"].includes(r)) {
      next.regionFilter = r as SandboxState["regionFilter"];
    }
  } else if (profile.preferences.targetRegions.length > 1) {
    next.regionFilter = "全球";
  }

  return next;
}

/**
 * Sync AgentStudio / SandboxStudio chat slots into the shared StudentProfile
 * stored in AppContext using the unified deterministic slot parser.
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
    const parsedGpa = parseGpa(slots.gpa, slots.gpa_scale ?? "");
    if (parsedGpa) {
      next.competitiveness.gpa = parsedGpa.value;
      next.competitiveness.gpaScale = parsedGpa.scale;
    }
  }

  const langStr = `${slots.language ?? ""} ${slots.language_score ?? ""}`.trim();
  if (langStr) {
    const parsedLang = parseLanguage(langStr);
    if (parsedLang.test) next.eligibility.englishTest = parsedLang.test;
    if (parsedLang.ieltsOverall !== null) next.eligibility.ieltsOverall = parsedLang.ieltsOverall;
    if (parsedLang.toeflOverall !== null) next.eligibility.toeflOverall = parsedLang.toeflOverall;
    if (parsedLang.test === "未考") {
      next.eligibility.ieltsOverall = null;
      next.eligibility.toeflOverall = null;
    }
  }

  if (slots.regions_pref) {
    const regs = parseRegions(slots.regions_pref);
    if (regs.length > 0) next.preferences.targetRegions = regs;
  }

  if (slots.budget) {
    const maxWan = parseBudgetMaxWan(slots.budget);
    if (maxWan !== null) {
      next.preferences.budgetMaxWan = maxWan === 999 ? null : maxWan;
    }
  }

  if (slots.target_major) {
    next.preferences.careerDirections = [slots.target_major];
  }

  if (slots.internships && !/^(暂时)?(没有|无|暂无|跳过)/.test(slots.internships.trim())) {
    next.competitiveness.internships =
      next.competitiveness.internships.length > 0
        ? next.competitiveness.internships
        : [
            {
              org: slots.internships.slice(0, 24),
              role: "实习经历",
              durationMonths: 3,
              highlight: slots.internships,
            },
          ];
  }

  return next;
}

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
      gpa: gpaMap[state.gpaBand],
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

export interface SandboxSlotSyncResult {
  state: SandboxState;
  changed: boolean;
  unrecognized: string[];
}

export function applyAgentSlotsToSandbox(
  base: SandboxState,
  slots: Partial<Record<SlotKey, string>>
): SandboxSlotSyncResult {
  const next: SandboxState = { ...base };
  let changed = false;
  const unrecognized: string[] = [];
  if (slots.school) {
    if (/中山|中大|SYSU/i.test(slots.school)) next.school = "中山大学";
    else {
      next.school = "其他";
      next.customSchool = slots.school;
    }
    changed = true;
  }
  if (slots.gpa) {
    const m = slots.gpa.match(/(\d+(?:\.\d+)?)/);
    if (m) {
      const g = parseFloat(m[1]);
      const scaleMatch = (slots.gpa_scale ?? "").match(/(\d+(?:\.\d+)?)/);
      const scale = scaleMatch ? parseFloat(scaleMatch[1]) : null;
      const pct =
        scale && scale > 0
          ? (g / scale) * 100
          : g > 5
            ? g
            : g <= 4
              ? (g / 4) * 100
              : (g / 5) * 100;
      next.gpaBand = pct >= 90 ? "90+" : pct >= 85 ? "85-90" : pct >= 80 ? "80-85" : "<80";
      changed = true;
    }
  }
  if (slots.language || slots.language_score) {
    const ls = `${slots.language ?? ""} ${slots.language_score ?? ""}`;
    const scoreText = slots.language_score || slots.language || "";
    const scoreMatch = scoreText.match(/(\d+(?:\.\d+)?)/);
    const score = scoreMatch ? Number(scoreMatch[1]) : null;
    let mapped: SandboxState["language"] | null = null;
    if (/看中文|中文授课|中文项目/.test(ls)) {
      mapped = "中文项目";
    } else if (/未考|没考/.test(ls)) {
      mapped = "未考";
    } else if (/雅思|IELTS/i.test(ls) && score !== null) {
      if (score >= 7 && score <= 9) mapped = "7.0+";
      else if (score >= 6 && score < 7) mapped = "6.5";
    } else if (/托福|TOEFL/i.test(ls) && score !== null) {
      if (score >= 100 && score <= 120) mapped = "7.0+";
      else if (score >= 78 && score < 100) mapped = "6.5";
    }
    if (mapped) {
      next.language = mapped;
      const bands = [...ls.matchAll(/(?:听力|阅读|写作|口语|单项|小分|\b[LRWS])\s*[:：]?\s*([0-9](?:\.[05])?)/gi)]
        .map(match => Number(match[1]));
      next.languageScore = score == null || mapped === "中文项目" || mapped === "未考" ? undefined
        : /托福|TOEFL/i.test(ls) ? { exam: "TOEFL", overall: score }
        : { exam: "IELTS", overall: score, lowestBand: bands.length ? Math.min(...bands) : undefined };
      changed = true;
    } else {
      unrecognized.push(`语言成绩「${ls.trim()}」`);
    }
  }
  if (slots.internships && !/没有|无|暂时/.test(slots.internships)) {
    next.hasInternship = true;
    changed = true;
  }
  if (slots.regions_pref) {
    const regionText = slots.regions_pref;
    const withoutSg = regionText.replace(/新加坡/g, "");
    if (/英|欧|法|德|荷/.test(withoutSg)) next.regionFilter = "欧洲";
    else if (/美|加拿大|加国|北美/.test(withoutSg)) next.regionFilter = "北美";
    else if (/港/.test(withoutSg)) next.regionFilter = "香港";
    else if (/新加坡|新国立|南洋|NUS|NTU|SMU/i.test(regionText)) next.regionFilter = "新加坡";
    else if (/澳|悉尼|墨尔本|莫纳什|蒙纳什|昆士兰|UNSW/i.test(withoutSg)) next.regionFilter = "澳洲";
    else if (/大陆|国内/.test(withoutSg)) next.regionFilter = "大陆";
    changed = true;
  }
  if (slots.budget) {
    let budget: number | null = null;
    if (/80\s*万以上|灵活|不限预算|预算不限/.test(slots.budget)) budget = 999;
    else if (/30\s*万以内|30万内/.test(slots.budget)) budget = 30;
    else if (/30[–-]50/.test(slots.budget)) budget = 50;
    else if (/50[–-]80/.test(slots.budget)) budget = 80;
    else {
      const bm = slots.budget.match(/(\d{2,3})/);
      if (bm) budget = parseInt(bm[1], 10);
    }
    if (budget !== null) {
      next.budgetWan = budget === 999 ? 999 : Math.min(100, Math.max(25, budget));
      changed = true;
    }
  }
  if (slots.target_major) {
    const tm = slots.target_major.trim();
    let mapped: string | null = null;
    if (/金融|投资|风险|证券/.test(tm)) mapped = "金融与投资";
    else if (/商业分析|数据分析|量化|数据|BA/i.test(tm)) mapped = "商业分析与量化";
    else if (/会计|税务|审计/.test(tm)) mapped = "会计与税务";
    else if (/经济/.test(tm)) mapped = "经济学";
    else if (/管理|MiM|商业|市场|营销/i.test(tm)) mapped = "管理与商业";
    else if (/不确定|没想好|都可以|不限/.test(tm)) mapped = "全部";
    if (mapped) {
      next.discipline = mapped;
      changed = true;
    } else {
      unrecognized.push(`专业方向「${tm}」`);
    }
  }
  if (slots.budget_scope) {
    const bs = slots.budget_scope.trim();
    if (/含生活|含总|总预算|总计/.test(bs)) {
      next.includeLiving = true;
      changed = true;
    } else if (/仅学费|只算学费|只学费|学费/.test(bs)) {
      next.includeLiving = false;
      changed = true;
    } else if (!/不确定/.test(bs)) {
      unrecognized.push(`预算口径「${bs}」`);
    }
  }
  return { state: next, changed, unrecognized };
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
    if (/80\s*万以上|灵活|不限预算|预算不限/.test(slots.budget)) {
      next.preferences.budgetMaxWan = null;
    } else if (/30\s*万以内|30万内/.test(slots.budget)) next.preferences.budgetMaxWan = 30;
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

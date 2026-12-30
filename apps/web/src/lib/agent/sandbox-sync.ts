import { deriveStudentStrengthSignals } from "../tiering";
import type { SlotKey } from "./types";
import {
  parseBudgetWan,
  parseGpa,
  parseLanguage,
  preferenceRegions,
} from "./profile-parser";
import type { GpaBand, LangStatus, SandboxState } from "./sandbox-shared";

/** Map a budget ceiling onto the sandbox lever (25–95 by 5; 999 = 不限). */
export function toSandboxBudgetWan(wan: number): number {
  if (wan >= 100) return 999;
  return Math.min(95, Math.max(25, Math.round(wan / 5) * 5));
}

/** Sandbox GPA lever from a score + scale, using the same banding as /api/agent/diagnose. */
export function toSandboxGpaBand(input: {
  gpa?: number | null;
  gpaScale?: number | null;
}): GpaBand | null {
  if (input.gpa === null || input.gpa === undefined || Number.isNaN(input.gpa)) return null;
  const { gpaBand } = deriveStudentStrengthSignals(input);
  return gpaBand === "unknown" ? null : gpaBand;
}

/** Sandbox language lever: "7.0+" whenever the tiering model would call the language strong. */
export function toSandboxLanguage(scores: {
  ieltsOverall?: number | null;
  toeflOverall?: number | null;
}): LangStatus | null {
  if (scores.ieltsOverall == null && scores.toeflOverall == null) return null;
  return deriveStudentStrengthSignals(scores).strongLanguage ? "7.0+" : "6.5";
}

/**
 * Fold answered Q&A slots back into the sandbox levers through the unified parser,
 * so a slot value means the same thing here as in /api/agent/diagnose and the tool routes.
 */
export function applyAgentSlotsToSandbox(
  state: SandboxState,
  slots: Partial<Record<SlotKey, string>>
): { state: SandboxState; changed: boolean; unrecognized: string[] } {
  const next: SandboxState = { ...state };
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
    // Band labels ("85-90") round-trip through parseGpa as well.
    const band = toSandboxGpaBand(parseGpa(slots.gpa, slots.gpa_scale ?? ""));
    if (band) {
      next.gpaBand = band;
      changed = true;
    }
  }

  if (slots.language || slots.language_score) {
    const lang = parseLanguage(slots.language ?? "", slots.language_score ?? "");
    const status: LangStatus | null =
      /中文项目|中文授课/.test(slots.language ?? "") ? "中文项目" : lang.englishTest === "未考" ? "未考" : toSandboxLanguage(lang);
    if (status) {
      next.language = status;
      const bands = [lang.ieltsListening,lang.ieltsReading,lang.ieltsWriting,lang.ieltsSpeaking].filter((x): x is number => x != null);
      next.languageScore = status === "中文项目" ? undefined : lang.toeflOverall != null
        ? { exam:"TOEFL", overall:lang.toeflOverall }
        : lang.ieltsOverall != null ? { exam:"IELTS", overall:lang.ieltsOverall, lowestBand: bands.length ? Math.min(...bands) : undefined } : undefined;
      changed = true;
    } else unrecognized.push("语言成绩");
  }

  if (slots.internships) {
    next.hasInternship = !/没有|无|暂时/.test(slots.internships);
    changed = true;
  }

  if (slots.regions_pref) {
    const parsedRegs = preferenceRegions(slots.regions_pref);
    if (parsedRegs.length > 0) {
      next.regionFilters = parsedRegs as SandboxState["regionFilters"];
      next.regionFilter = parsedRegs[0] as SandboxState["regionFilter"];
      changed = true;
    }
  }

  if (slots.budget) {
    const wan = /以上|灵活|不限/.test(slots.budget) ? 999 : parseBudgetWan(slots.budget);
    if (wan !== null) {
      next.budgetWan = wan; // Keep the real ceiling. Only the range control snaps to ticks.
      changed = true;
    }
  }

  if (slots.ranking_floor) {
    const match = slots.ranking_floor.match(/(?:QS\s*)?前\s*(\d+)/i);
    if (match || /不限|不卡|先帮我看/.test(slots.ranking_floor)) {
      next.rankingFloor = match ? Number(match[1]) : 999;
      changed = true;
    }
  }
  if (slots.career_goal && /读博|学术|留当地|回国/.test(slots.career_goal)) {
    next.careerGoal = /读博|学术/.test(slots.career_goal) ? "phd" : /留当地/.test(slots.career_goal) ? "stay" : "return";
    changed = true;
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

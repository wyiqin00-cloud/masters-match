export const ELITE_RE =
  /oxford|cambridge|lse|london-school-of-economics|imperial|mit|massachusetts-institute|harvard|stanford|princeton|yale|columbia|chicago|upenn|pennsylvania|hec-paris|eth-zurich|london-business-school|pku|s01|s02|s27|s26/i;

export const STRONG_RE =
  /university-of-warwick|university-of-edinburgh|erasmus|bocconi|essec|escp|nyu|cornell|duke|michigan|carnegie-mellon|uc-berkeley|ucla|northwestern|johns-hopkins|hku|cuhk|hkust/i;

export type CompetitionTier = "冲刺" | "匹配" | "保底";

export interface TierResult {
  selectivity: 1 | 2 | 3;
  tier: CompetitionTier;
  hardGateBlocked: boolean;
}

export interface StudentStrengthSignals {
  strongSchool: boolean;
  gpaBand: "<80" | "80-85" | "85-90" | "90+" | "unknown";
  strongLanguage: boolean;
  hasInternship: boolean;
}

export function parseQsNum(qsRank: string): number | null {
  const m = String(qsRank ?? "").match(/(\d{1,4})/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isNaN(n) || n <= 0 ? null : n;
}

export function computeProgramSelectivity(input: {
  schoolId: string;
  qsRank: string;
  testPolicy?: string;
}): 1 | 2 | 3 {
  const qsNum = parseQsNum(input.qsRank);
  if (ELITE_RE.test(input.schoolId) || (qsNum !== null && qsNum <= 35)) {
    return 3;
  }
  if (
    STRONG_RE.test(input.schoolId) ||
    (qsNum !== null && qsNum <= 100) ||
    input.testPolicy === "必需"
  ) {
    return 2;
  }
  return 1;
}

/**
 * Shared selectivity & tiering model used by both SandboxStudio and /api/agent/diagnose.
 * Separates hard-gate blockage ("需补硬项") from relative competition tier ("冲刺/匹配/保底"),
 * and never outputs acceptance rate probabilities.
 */
export function classifyProgramTier(input: {
  schoolId: string;
  qsRank: string;
  testPolicy?: string;
  failedGates?: number;
  student: StudentStrengthSignals;
}): TierResult {
  const selectivity = computeProgramSelectivity(input);
  const hardGateBlocked = (input.failedGates ?? 0) > 0;
  const { strongSchool, gpaBand, strongLanguage, hasInternship } = input.student;
  const topGpa = gpaBand === "90+";
  const goodGpa = gpaBand === "85-90" || topGpa;
  const weakerGpa = gpaBand === "<80";
  const strongBg = strongSchool && goodGpa;

  if (hardGateBlocked) {
    return { selectivity, tier: "冲刺", hardGateBlocked: true };
  }

  if (selectivity === 3) {
    if (topGpa && strongBg && strongLanguage && input.testPolicy !== "必需") {
      return { selectivity, tier: "匹配", hardGateBlocked: false };
    }
    return { selectivity, tier: "冲刺", hardGateBlocked: false };
  }

  if (selectivity === 2) {
    if (weakerGpa || (!strongSchool && gpaBand === "80-85")) {
      return { selectivity, tier: "冲刺", hardGateBlocked: false };
    }
    if (topGpa && strongBg && hasInternship) {
      return { selectivity, tier: "保底", hardGateBlocked: false };
    }
    return { selectivity, tier: "匹配", hardGateBlocked: false };
  }

  if (weakerGpa) {
    return { selectivity, tier: "匹配", hardGateBlocked: false };
  }
  return { selectivity, tier: "保底", hardGateBlocked: false };
}

export function deriveStudentStrengthSignals(input: {
  undergradSchool?: string | null;
  gpa?: number | null;
  gpaScale?: number | null;
  ieltsOverall?: number | null;
  toeflOverall?: number | null;
  internshipCount?: number;
}): StudentStrengthSignals {
  const school = input.undergradSchool ?? "";
  const strongSchool = /中山|中大|SYSU|985|海本|北大|清华|复旦|交大|浙大|人大|南大|港大/i.test(
    school
  );

  let gpaBand: StudentStrengthSignals["gpaBand"] = "unknown";
  if (typeof input.gpa === "number" && !Number.isNaN(input.gpa)) {
    const scale = input.gpaScale ?? (input.gpa > 5 ? 100 : 4);
    const pct =
      scale === 100
        ? input.gpa
        : scale === 5
          ? (input.gpa / 5) * 100
          : (input.gpa / 4) * 100;
    gpaBand = pct >= 90 ? "90+" : pct >= 85 ? "85-90" : pct >= 80 ? "80-85" : "<80";
  }

  const strongLanguage =
    (typeof input.ieltsOverall === "number" && input.ieltsOverall >= 7.0) ||
    (typeof input.toeflOverall === "number" && input.toeflOverall >= 100);

  return {
    strongSchool,
    gpaBand,
    strongLanguage,
    hasInternship: (input.internshipCount ?? 0) > 0,
  };
}

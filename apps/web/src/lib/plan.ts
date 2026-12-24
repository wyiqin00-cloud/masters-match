import { createEmptyProfile } from "./client-profile";
import type {
  DiagnosisReport,
  DiscoverResultItem,
  StudentProfile,
} from "./types";

export type PlanGpaScale = "4.0" | "5.0" | "100";
export type PlanLanguage = "未考" | "IELTS" | "TOEFL";

export interface PlanForm {
  school: string;
  gpa: string;
  gpaScale: PlanGpaScale;
  language: PlanLanguage;
  langScore: string;
  budgetWan: string;
  targetMajor: string;
}

export const DEFAULT_PLAN_FORM: PlanForm = {
  school: "",
  gpa: "",
  gpaScale: "4.0",
  language: "未考",
  langScore: "",
  budgetWan: "50",
  targetMajor: "金融与投资",
};

export function gpaMaxForScale(scale: number | null): number {
  if (scale === 100) return 100;
  if (scale === 5) return 5;
  return 4.3;
}

export function isGpaInRange(gpa: number, scale: number | null): boolean {
  return Number.isFinite(gpa) && gpa > 0 && gpa <= gpaMaxForScale(scale);
}

export function isLanguageScoreInRange(
  language: "IELTS" | "TOEFL",
  score: number
): boolean {
  const max = language === "IELTS" ? 9 : 120;
  return Number.isFinite(score) && score > 0 && score <= max;
}

function parseNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function validatePlanFormScores(form: PlanForm): string | null {
  if (form.gpa.trim()) {
    const n = Number(form.gpa);
    if (!isGpaInRange(n, Number(form.gpaScale))) {
      return `GPA 超出满分制上限（当前 ${form.gpaScale} 制上限为 ${gpaMaxForScale(Number(form.gpaScale))}）。`;
    }
  }
  if (form.language !== "未考" && form.langScore.trim()) {
    const n = Number(form.langScore);
    if (!isLanguageScoreInRange(form.language, n)) {
      return form.language === "IELTS"
        ? "雅思总分需在 0–9 之间。"
        : "托福总分需在 0–120 之间。";
    }
  }
  return null;
}

export function buildPlanProfile(
  form: PlanForm,
  existingProfile?: StudentProfile
): StudentProfile {
  const base = existingProfile ?? createEmptyProfile();
  const scale = Number(form.gpaScale);
  const rawGpa = parseNumber(form.gpa);
  const gpa = rawGpa !== null && isGpaInRange(rawGpa, scale) ? rawGpa : null;
  const rawScore = parseNumber(form.langScore);
  const score =
    form.language !== "未考" &&
    rawScore !== null &&
    isLanguageScoreInRange(form.language, rawScore)
      ? rawScore
      : null;
  const budget = parseNumber(form.budgetWan);
  const hasIelts = form.language === "IELTS" && score !== null;
  const hasToefl = form.language === "TOEFL" && score !== null;
  const targetMajor =
    form.targetMajor && form.targetMajor !== "全部" ? [form.targetMajor] : [];

  return {
    ...base,
    confirmed: true,
    updatedAt: new Date().toISOString(),
    eligibility: {
      ...base.eligibility,
      undergradSchool: form.school.trim() || null,
      englishTest: hasIelts ? "IELTS" : hasToefl ? "TOEFL" : "未考",
      ieltsOverall: hasIelts ? score : null,
      ...({ ieltsOverallRange: null } as object),
      toeflOverall: hasToefl ? score : null,
    },
    competitiveness: {
      ...base.competitiveness,
      gpa,
      ...({ gpaRange: null } as object),
      gpaScale: scale,
    },
    preferences: {
      ...base.preferences,
      budgetMaxWan: budget,
      careerDirections: targetMajor,
    },
  };
}

export function filterRecommendations(
  items: DiscoverResultItem[],
  targetMajor: string
): DiscoverResultItem[] {
  if (!targetMajor || targetMajor === "全部") return items;
  return items.filter((item) => item.program.discipline === targetMajor);
}

export interface PlanTodo {
  key: string;
  programId: string;
  kind: "补齐" | "核验" | "补充信息";
  label: string;
  detail: string;
}

export function buildPlanTodos(
  programId: string,
  report: DiagnosisReport
): PlanTodo[] {
  const todos: PlanTodo[] = [];
  const seen = new Set<string>();
  for (const gate of [...report.mustImprove, ...report.hardRequirements]) {
    if (gate.status !== "不符合" && gate.status !== "待核") continue;
    if (seen.has(gate.id)) continue;
    seen.add(gate.id);
    todos.push({
      key: `gate:${programId}:${gate.id}`,
      programId,
      kind: gate.status === "不符合" ? "补齐" : "核验",
      label: gate.label,
      detail:
        gate.nextStep ||
        gate.alternativeNote ||
        gate.projectBasis ||
        "请前往项目详情核对具体条件",
    });
  }
  for (const item of report.pendingItems.studentMissing) {
    const key = `student:${programId}:${item}`;
    if (seen.has(key)) continue;
    seen.add(key);
    todos.push({
      key,
      programId,
      kind: "补充信息",
      label: item,
      detail: "回到第 1 步补充或到个人档案页完善后重新生成清单。",
    });
  }
  for (const item of report.pendingItems.programMissing) {
    const key = `program:${programId}:${item}`;
    if (seen.has(key)) continue;
    seen.add(key);
    todos.push({
      key,
      programId,
      kind: "核验",
      label: item,
      detail: "官方资料尚未公布或待核，申请前请以项目官网为准。",
    });
  }
  return todos;
}

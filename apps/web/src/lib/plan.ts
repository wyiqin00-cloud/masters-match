import { createEmptyProfile } from "./client-profile";
import type {
  CanonicalProgram,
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

export function gpaMaxForScale(scale: number | null): number | null {
  if (scale === 4) return 4.0;
  if (scale === 5) return 5.0;
  if (scale === 100) return 100;
  return null;
}

export function isGpaInRange(gpa: number, scale: number | null): boolean {
  const max = gpaMaxForScale(scale);
  if (max === null) return false;
  return Number.isFinite(gpa) && gpa > 0 && gpa <= max;
}

export function isLanguageScoreInRange(
  language: "IELTS" | "TOEFL",
  score: number
): boolean {
  if (!Number.isFinite(score) || score <= 0) return false;
  if (language === "IELTS") {
    return score <= 9 && Math.abs(score * 2 - Math.round(score * 2)) < 1e-9;
  }
  return score <= 120 && Number.isInteger(score);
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
      return `GPA 需在支持的满分制范围内（4.0 制上限 4.0、5.0 制上限 5.0、百分制上限 100，当前 ${form.gpaScale}）。`;
    }
  }
  if (form.language !== "未考" && form.langScore.trim()) {
    const n = Number(form.langScore);
    if (!isLanguageScoreInRange(form.language, n)) {
      return form.language === "IELTS"
        ? "雅思总分需在 0–9 之间且为 0.5 的整数倍。"
        : "托福总分需在 0–120 之间且为整数。";
    }
  }
  return null;
}

export function buildPlanProfile(
  form: PlanForm,
  existingProfile?: StudentProfile,
  options?: { targetMajorEdited?: boolean }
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
  const targetMajorEdited = options?.targetMajorEdited ?? true;
  const targetMajor =
    form.targetMajor && form.targetMajor !== "全部" ? [form.targetMajor] : [];
  const keepIeltsSubscores =
    hasIelts &&
    base.eligibility.englishTest === "IELTS" &&
    base.eligibility.ieltsOverall === score;

  return {
    ...base,
    confirmed: true,
    updatedAt: new Date().toISOString(),
    eligibility: {
      ...base.eligibility,
      undergradSchool: form.school.trim() || null,
      englishTest: hasIelts ? "IELTS" : hasToefl ? "TOEFL" : "未考",
      ieltsOverall: hasIelts ? score : null,
      ieltsListening: keepIeltsSubscores ? base.eligibility.ieltsListening : null,
      ieltsReading: keepIeltsSubscores ? base.eligibility.ieltsReading : null,
      ieltsWriting: keepIeltsSubscores ? base.eligibility.ieltsWriting : null,
      ieltsSpeaking: keepIeltsSubscores ? base.eligibility.ieltsSpeaking : null,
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
      careerDirections: targetMajorEdited
        ? targetMajor
        : base.preferences.careerDirections,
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

export interface PlanDiscoverResult {
  active: DiscoverResultItem[];
  totalEvaluated?: number;
  tierCounts?: Record<string, number>;
}

export interface PlanFlowState {
  result: PlanDiscoverResult | null;
  savedForm: PlanForm;
  details: Record<string, CanonicalProgram>;
  reports: Record<string, DiagnosisReport>;
  failedDiagIds: string[];
  checkedTodos: Record<string, boolean>;
  roundVersion: number;
  discoverRequestId: number;
  programDiagBatch: Record<string, number>;
}

export type PlanFlowAction =
  | { type: "form_edited" }
  | { type: "discover_start"; version: number }
  | { type: "discover_success"; version: number; result: PlanDiscoverResult; savedForm: PlanForm }
  | { type: "discover_failure"; version: number }
  | { type: "diagnose_start"; batchId: number; roundVersion: number; ids: string[] }
  | {
      type: "diagnose_complete";
      batchId: number;
      roundVersion: number;
      results: { id: string; report: DiagnosisReport | null; program: CanonicalProgram | null }[];
    }
  | { type: "toggle_todo"; key: string };

export function createInitialPlanFlowState(): PlanFlowState {
  return {
    result: null,
    savedForm: DEFAULT_PLAN_FORM,
    details: {},
    reports: {},
    failedDiagIds: [],
    checkedTodos: {},
    roundVersion: 0,
    discoverRequestId: 0,
    programDiagBatch: {},
  };
}

function clearDerivedData(state: PlanFlowState): PlanFlowState {
  return {
    ...state,
    result: null,
    details: {},
    reports: {},
    failedDiagIds: [],
    checkedTodos: {},
  };
}

export function planFlowReducer(
  state: PlanFlowState,
  action: PlanFlowAction
): PlanFlowState {
  switch (action.type) {
    case "form_edited": {
      if (!state.result) return state;
      return clearDerivedData({
        ...state,
        roundVersion: state.roundVersion + 1,
        discoverRequestId: state.discoverRequestId + 1,
      });
    }
    case "discover_start": {
      return clearDerivedData({
        ...state,
        roundVersion: state.roundVersion + 1,
        discoverRequestId: action.version,
        programDiagBatch: {},
      });
    }
    case "discover_success":
      if (action.version !== state.discoverRequestId) return state;
      return {
        ...state,
        result: action.result,
        savedForm: action.savedForm,
      };
    case "discover_failure":
      if (action.version !== state.discoverRequestId) return state;
      return clearDerivedData(state);
    case "diagnose_start": {
      if (action.roundVersion !== state.roundVersion) return state;
      const programDiagBatch = { ...state.programDiagBatch };
      for (const id of action.ids) programDiagBatch[id] = action.batchId;
      return { ...state, programDiagBatch };
    }
    case "diagnose_complete": {
      if (action.roundVersion !== state.roundVersion) return state;
      const reports = { ...state.reports };
      const details = { ...state.details };
      const failed = new Set(state.failedDiagIds);
      for (const r of action.results) {
        if (state.programDiagBatch[r.id] !== action.batchId) continue;
        if (r.program) details[r.id] = r.program;
        if (r.report) {
          reports[r.id] = r.report;
          failed.delete(r.id);
        } else {
          delete reports[r.id];
          failed.add(r.id);
        }
      }
      return {
        ...state,
        reports,
        details,
        failedDiagIds: Array.from(failed),
      };
    }
    case "toggle_todo":
      return {
        ...state,
        checkedTodos: {
          ...state.checkedTodos,
          [action.key]: !state.checkedTodos[action.key],
        },
      };
    default:
      return state;
  }
}

export interface PlanDiagnosisView {
  failed: boolean;
  todos: PlanTodo[];
  emptyText: string | null;
}

export function getPlanDiagnosisView(
  reports: Record<string, DiagnosisReport>,
  failedDiagIds: string[],
  id: string,
  keyBlocker: string | null | undefined,
  planLoading: boolean
): PlanDiagnosisView {
  const report = reports[id];
  const failed = failedDiagIds.includes(id) || (!report && !planLoading);
  const fallbackTodos: PlanTodo[] = keyBlocker
    ? [
        {
          key: `blocker:${id}`,
          programId: id,
          kind: "核验",
          label: `关键条件：${keyBlocker}`,
          detail: "诊断报告暂不可用，请打开项目详情人工核对。",
        },
      ]
    : [];

  const todos: PlanTodo[] =
    report && !failed
      ? buildPlanTodos(id, report)
      : [
          ...fallbackTodos,
          {
            key: `diag-failed:${id}`,
            programId: id,
            kind: "核验",
            label: "该项目本轮诊断失败，待重试",
            detail: "诊断接口未成功返回本轮结果，旧报告不作为本轮结论。请重试诊断或进入项目详情人工核对。",
          },
        ];

  return {
    failed,
    todos,
    emptyText:
      todos.length === 0
        ? failed
          ? "本轮诊断失败、待重试，不能视为零缺口。"
          : "当前规则检查没有发现需要补齐或核验的条件，递交前仍请核对官网最新要求。"
        : null,
  };
}

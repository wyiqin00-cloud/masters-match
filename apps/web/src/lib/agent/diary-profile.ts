import type { AgentProfileState, SlotKey } from "./types";

export const DIARY_UNSURE = "__unsure__";

export interface DiaryProfileForm {
  grade: string;
  school: string;
  major: string;
  gpa: string;
  gpaScale: string;
  language: string;
  languageScore: string;
  regions: string[];
  targetMajor: string;
  budget: string;
  budgetScope: string;
  intake: string;
  internships: string;
}

export const DEFAULT_DIARY_FORM: DiaryProfileForm = {
  grade: "",
  school: "",
  major: "",
  gpa: "",
  gpaScale: "4.0 制",
  language: "",
  languageScore: "",
  regions: [],
  targetMajor: "",
  budget: "",
  budgetScope: "",
  intake: "",
  internships: "",
};

function isBlankOrUnsure(value: string | undefined | null): boolean {
  const text = (value ?? "").trim();
  return !text || text === DIARY_UNSURE;
}

export function diaryFormToAgentState(
  form: DiaryProfileForm,
  options: { deferUnfilled?: boolean } = {}
): AgentProfileState {
  const slots: Partial<Record<SlotKey, string>> = {};
  const skipped: SlotKey[] = [];
  const askedIds: string[] = [];

  const set = (slot: SlotKey, value: string, questionId?: string) => {
    slots[slot] = value;
    if (questionId && !askedIds.includes(questionId)) askedIds.push(questionId);
  };
  const skip = (slot: SlotKey) => {
    if (options.deferUnfilled) return;
    if (!skipped.includes(slot)) skipped.push(slot);
  };

  if (isBlankOrUnsure(form.grade)) skip("grade");
  else set("grade", form.grade.trim(), "M0.1");

  if (isBlankOrUnsure(form.school)) skip("school");
  else set("school", form.school.trim(), "M0.2");

  if (isBlankOrUnsure(form.major)) skip("major");
  else set("major", form.major.trim(), "M0.3");

  if (isBlankOrUnsure(form.gpa)) {
    skip("gpa");
    skip("gpa_scale");
  } else {
    set("gpa", form.gpa.trim(), "M2.1");
    set("gpa_scale", form.gpaScale || "4.0 制", "M2.2");
  }

  if (isBlankOrUnsure(form.language)) {
    skip("language");
    skip("language_score");
  } else {
    const language = form.language.trim();
    set("language", language, "M4.1");
    if (/已出分/.test(language)) {
      if (isBlankOrUnsure(form.languageScore)) {
        skip("language_score");
      } else {
        const label = language.replace("已出分", "").trim();
        set("language_score", `${label} ${form.languageScore.trim()}`, "M4.2");
      }
    } else {
      skip("language_score");
    }
  }

  if (form.regions.includes(DIARY_UNSURE)) {
    skip("regions_pref");
  } else {
    const regions = form.regions.map((r) => r.trim()).filter(Boolean);
    if (regions.length === 0) skip("regions_pref");
    else set("regions_pref", regions.join("、"), "M6.1");
  }

  if (isBlankOrUnsure(form.targetMajor)) skip("target_major");
  else set("target_major", form.targetMajor.trim(), "M6.3");

  if (isBlankOrUnsure(form.budget)) {
    skip("budget");
    skip("budget_scope");
  } else {
    set("budget", form.budget.trim(), "M7.1");
    if (isBlankOrUnsure(form.budgetScope)) skip("budget_scope");
    else set("budget_scope", form.budgetScope.trim(), "M7.2");
  }

  if (isBlankOrUnsure(form.intake)) skip("intake");
  else set("intake", form.intake.trim(), "M1.1");

  if (isBlankOrUnsure(form.internships)) skip("internships");
  else set("internships", form.internships.trim(), "M5.1");

  return {
    slots,
    skipped,
    askedIds,
    stage: "core",
    userPath: "default",
  };
}

export function summarizeDiarySlots(
  slots: Partial<Record<SlotKey, string>>
): string {
  const parts: string[] = [];
  if (slots.grade) parts.push(slots.grade);
  if (slots.school) parts.push(slots.school);
  if (slots.major) parts.push(slots.major);
  if (slots.gpa) {
    parts.push(
      `GPA ${slots.gpa}${slots.gpa_scale ? `（${slots.gpa_scale}）` : ""}`
    );
  }
  if (slots.language_score || slots.language) {
    parts.push(slots.language_score || slots.language!);
  }
  if (slots.regions_pref) parts.push(slots.regions_pref);
  if (slots.target_major) parts.push(slots.target_major);
  if (slots.budget) {
    parts.push(
      `预算 ${slots.budget}${slots.budget_scope ? `（${slots.budget_scope}）` : ""}`
    );
  }
  if (slots.intake) parts.push(slots.intake);
  if (slots.internships) parts.push(slots.internships);
  return parts.join(" · ");
}

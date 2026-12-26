import { BRANCH_RULES, QUESTION_BANK } from "./question-bank";
import type { AgentProfileState, AgentStage, QuestionItem, SlotKey } from "./types";

export const MUST_ASK_SLOTS: SlotKey[] = [
  "grade",
  "school",
  "major",
  "gpa",
  "language",
  "internships",
  "regions_pref",
  "target_major",
  "budget",
];

export const CORE_REQUIRED_SLOTS: SlotKey[] = [...MUST_ASK_SLOTS, "intake"];

export const LIFESTYLE_CORE_SLOTS: SlotKey[] = [
  "city_size_pref",
  "car_need",
  "commute_max",
  "safety_priority",
  "climate_pref",
  "chinese_community",
  "housing_type",
  "visa_work",
];

export function detectUserPath(slots: Partial<Record<SlotKey, string>>): AgentProfileState["userPath"] {
  const g = slots.grade ?? "";
  if (/大一|大二/.test(g)) return "A_early";
  if (/毕业|工作|gap/i.test(g)) return "C_grad";
  if (/大三|大四/.test(g)) return "B_junior";
  return "default";
}

export function getMissingSlots(
  state: AgentProfileState,
  pool: SlotKey[]
): SlotKey[] {
  return pool.filter(
    (s) => !state.slots[s] && !state.skipped.includes(s)
  );
}

/**
 * Picks up to 3 highest-value next questions from the bank (never dumps all 90+!).
 * Honors userPath, branch triggers from lastUserMessage, skipped slots, and sensitive rules.
 */
export function selectCandidateQuestions(
  state: AgentProfileState,
  lastUserMessage = "",
  limit = 3
): {
  questions: QuestionItem[];
  stage: AgentStage;
  missingCore: SlotKey[];
  missingLifestyle: SlotKey[];
} {
  const missingCore = getMissingSlots(state, CORE_REQUIRED_SLOTS);
  const missingLifestyle = getMissingSlots(state, LIFESTYLE_CORE_SLOTS);
  const asked = new Set(state.askedIds);
  const filled = state.slots;
  const skipped = new Set(state.skipped);

  // Branch boosts from user's latest message
  const boostedSlots = new Set<SlotKey>();
  for (const rule of BRANCH_RULES) {
    if (new RegExp(rule.trigger, "i").test(lastUserMessage)) {
      for (const s of rule.followUpSlots) {
        if (!filled[s] && !skipped.has(s)) boostedSlots.add(s);
      }
    }
  }

  // Decide active stage automatically
  let stage: AgentStage = state.stage;
  if (stage === "intro") stage = "core";
  if (stage !== "lifestyle" && stage !== "results" && stage !== "tools") {
    if (missingCore.length <= 2) {
      stage = missingCore.length === 0 ? "results" : "goals";
    } else if (
      filled.grade &&
      filled.major &&
      filled.gpa &&
      missingCore.some((s) => ["regions_pref", "target_major", "budget"].includes(s))
    ) {
      stage = "goals";
    } else {
      stage = "core";
    }
  }

  const isLowGrade = /大一|大二/.test(filled.grade ?? "");
  const isTightBudget = /30\s*万|紧|便宜/.test(filled.budget ?? "");
  const isStaying = /留当地|工签/.test(filled.career_goal ?? "");
  const isOverseasOnly = filled.path === "境外网申";

  const candidates = QUESTION_BANK.filter((q) => {
    if (asked.has(q.id)) return false;
    if (filled[q.slot] || skipped.has(q.slot)) return false;

    // Stage gating: keep lifestyle separate from academic/core!
    if (stage === "lifestyle") {
      if (!q.module.startsWith("L")) return false;
      // Low grade skips rent/housing questions
      if (isLowGrade && ["housing_type", "housing_budget"].includes(q.slot)) {
        return false;
      }
      return true;
    }

    // In core/goals, NEVER mix in lifestyle questions
    if (q.module.startsWith("L")) return false;

    // Prune irrelevant route questions
    if (isOverseasOnly && q.id === "M1.3") return false;
    if (q.slot === "gpa_scale" && !filled.gpa) return false;
    if (q.slot === "budget_scope" && !filled.budget) return false;
    if (q.slot === "rank_scope" && !filled.rank) return false;
    if (
      q.slot === "language_score" &&
      (!filled.language || /还没考|未考|中文/.test(filled.language))
    ) {
      return false;
    }
    return true;
  });

  // Sort by contextual priority
  const scored = candidates.map((q) => {
    let score = q.priority;
    if (boostedSlots.has(q.slot)) score += 35;
    if (stage === "lifestyle") {
      if (isTightBudget && ["housing_budget", "commute_max"].includes(q.slot)) score += 20;
      if (isStaying && ["visa_work", "internship_geo"].includes(q.slot)) score += 20;
      if (isLowGrade && ["city_size_pref", "climate_pref", "safety_priority"].includes(q.slot)) score += 15;
    } else {
      if (missingCore.includes(q.slot)) score += 18;
    }
    // Typical paths tuning
    if (state.userPath === "A_early" && q.slot === "internships") score -= 12;
    if (state.userPath === "C_grad" && q.slot === "overseas") score -= 15;
    return { q, score };
  });

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate by slot so we never ask 2 questions for the same slot at once
  const picked: QuestionItem[] = [];
  const seenSlots = new Set<SlotKey>();
  for (const { q } of scored) {
    if (seenSlots.has(q.slot)) continue;
    seenSlots.add(q.slot);
    picked.push(q);
    if (picked.length >= limit) break;
  }

  return { questions: picked, stage, missingCore, missingLifestyle };
}

export function coreCompleteness(state: AgentProfileState): {
  filled: number;
  total: number;
  pct: number;
} {
  const filled = CORE_REQUIRED_SLOTS.filter(
    (s) => Boolean(state.slots[s]) || state.skipped.includes(s)
  ).length;
  return {
    filled,
    total: CORE_REQUIRED_SLOTS.length,
    pct: Math.round((filled / CORE_REQUIRED_SLOTS.length) * 100),
  };
}

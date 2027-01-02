export type SlotKey =
  // M: Core 30 slots
  | "grade"
  | "school"
  | "major"
  | "path"
  | "gpa"
  | "gpa_scale"
  | "rank"
  | "rank_scope"
  | "courses"
  | "language"
  | "language_score"
  | "gmat_gre"
  | "internships"
  | "research"
  | "projects"
  | "awards"
  | "overseas"
  | "intake"
  | "regions_pref"
  | "regions_exclude"
  | "target_major"
  | "ranking_floor"
  | "budget"
  | "budget_scope"
  | "duration"
  | "career_goal"
  | "risk"
  | "motivation"
  | "decision_maker"
  | "next_action"
  // L: Lifestyle slots
  | "city_size_pref"
  | "climate_pref"
  | "safety_priority"
  | "housing_type"
  | "housing_budget"
  | "commute_max"
  | "car_need"
  | "transit_priority"
  | "cooking"
  | "chinese_community"
  | "medical_need"
  | "part_time_need"
  | "internship_geo"
  | "campus_facility"
  | "family_status"
  | "accessibility"
  | "visa_work"
  | "lifestyle_rhythm"
  | "religion_culture"
  | "pet"
  | "bank_phone"
  | "airport_transfer"
  | "intercity_travel";

export type AgentStage =
  | "intro"
  | "core"
  | "goals"
  | "lifestyle"
  | "results"
  | "tools";

export interface QuestionItem {
  id: string;
  module: string;
  slot: SlotKey;
  text: string;
  variants?: string[];
  options?: string[];
  optional?: boolean;
  sensitive?: boolean;
  priority: number; // higher = asked earlier
  hint?: string;
  appliesTo?: {
    stages?: AgentStage[];
    grades?: string[];
    paths?: string[];
  };
}

export interface AgentProfileState {
  slots: Partial<Record<SlotKey, string>>;
  skipped: SlotKey[];
  askedIds: string[];
  stage: AgentStage;
  userPath: "A_early" | "B_junior" | "C_grad" | "default";
}

export interface AgentTurnQuestion {
  id: string;
  slot: SlotKey;
  text: string;
  options?: string[];
  optional?: boolean;
  hint?: string;
}

export interface PersonaSnapshot {
  code: string; // e.g. "R-B-C-P" or "R-?-?-P"
  title: string; // Short catchy 2-5 char title e.g. "冲校派", "早鸟选手", "都市玩家"
  roast: string; // 1 crisp witty line based on user's actual info
  tags: string[]; // 2-4 stamp tags e.g. ["不开车", "雅思已过", "实习待补"]
  axes: {
    strategy: number | null; // 0 (稳妥) .. 100 (敢冲)
    focus: number | null; // 0 (专业) .. 100 (校名)
    city: number | null; // 0 (小镇) .. 100 (都市)
    pace: number | null; // 0 (早规划) .. 100 (当届冲)
  };
  unknownFeeCount?: number;
  overBudgetCount?: number;
  poolCount: number; // Real DB matched count shrinking each turn!
  totalPool: number; // 1051
  topCities: string[];
  stamped: boolean; // true once >= 3 turns or results ready
}

export interface CitedProgramRef {
  id: string;
  schoolName: string;
  name: string;
  tuitionDisplay: string;
  verificationStatus: string;
  sourceUrl?: string;
}

export interface AgentTurnResponse {
  ack: string;
  insight?: string; // One real, non-obvious "指点迷津" judgment / pitfall / trade-off
  cited_programs?: CitedProgramRef[]; // Real DB programs backing the insight/pool
  questions: AgentTurnQuestion[];
  updated_slots: Partial<Record<SlotKey, string>>;
  skipped_slots: SlotKey[];
  next_action:
    | "continue"
    | "ask_lifestyle"
    | "show_results"
    | "open_map"
    | "open_tools";
  stage: AgentStage;
  provider: "deepseek" | "openai-compatible" | "state-machine";
  model?: string | null;
  fallback_reason?: "no_key" | "llm_error" | "skip_local";
  persona: PersonaSnapshot;
  summary_note?: string;
  citedProgramIds?: string[];
}

export interface ChatMessage {
  id: string;
  role: "agent" | "user";
  text: string;
  insight?: string;
  citedPrograms?: CitedProgramRef[];
  questions?: AgentTurnQuestion[];
  hint?: string;
  createdAt: number;
  kind?: "normal" | "results_banner" | "tool_result" | "resume_followup" | "error";
  retryText?: string;
}

export interface CityLifestyle {
  city: string;
  country: string;
  region: string;
  citySize: "大城市" | "中等城市" | "大学城/小城";
  carNeeded: "不需要（地铁/公交便利）" | "步行/公交为主" | "建议或需要开车";
  transit: string;
  climate: string;
  monthlyLivingCny: string;
  chineseCommunity: "非常丰富" | "较方便" | "一般" | "较少";
  safetyNote: string;
  careerHub: string;
  schoolIds: string[];
}

export interface AgentDiagnosisBucket {
  label: "冲刺" | "匹配" | "保底";
  items: {
    id: string;
    name: string;
    schoolName: string;
    region: string;
    country: string;
    tuitionDisplay: string;
    feeStatus?: "known" | "free" | "not_published" | "pending";
    feeBadgeLabel?: string;
    durationText: string;
    deadlineStatus: string;
    verificationStatus: string;
    whyTier: string;
    advice: "建议申" | "补齐后申" | "谨慎考虑";
    sourceUrl: string;
    sourceIds: string[];
    cityInfo: CityLifestyle | null;
    caseCount: number;
  }[];
}

export interface AgentDiagnosisPayload {
  biggestGap: string;
  gapAction: string;
  threeMonthPriority: {
    first: string;
    reason: string;
    secondary: string[];
  };
  buckets: AgentDiagnosisBucket[];
  avoidList: {
    id: string;
    name: string;
    schoolName: string;
    reason: string;
    sourceUrl: string;
  }[];
  conflictOptions: {
    title: string;
    desc: string;
    nextPrompt: string;
  }[];
  comparableCases: {
    id: string;
    school: string;
    program: string;
    background: string;
    summary: string;
    sourceId: string;
  }[];
  caseNote: string;
  unresolvedRisks: string[];
  profileSnapshot: Partial<Record<SlotKey, string>>;
  matchingCountries: string[];
  provider: "deepseek" | "openai-compatible" | "deterministic";
  model?: string | null;
  fallback_reason?: "no_key" | "llm_error" | "skip_local";
  /** Present when a personal (BYOK) model call failed; the rule-based result stays. */
  byokError?: string;
}

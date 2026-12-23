import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";

const MAX_STRING_LEN = 200;
const MAX_CONTENT_LEN = 12000;

export const SlotKeyEnum = z.enum([
  "grade", "school", "major", "path", "gpa", "gpa_scale", "rank", "rank_scope",
  "courses", "language", "language_score", "gmat_gre", "internships", "research",
  "projects", "awards", "overseas", "intake", "regions_pref", "regions_exclude",
  "target_major", "ranking_floor", "budget", "budget_scope", "duration",
  "career_goal", "risk", "motivation", "decision_maker", "next_action",
  "city_size_pref", "climate_pref", "safety_priority", "housing_type",
  "housing_budget", "commute_max", "car_need", "transit_priority", "cooking",
  "chinese_community", "medical_need", "part_time_need", "internship_geo",
  "campus_facility", "family_status", "accessibility", "visa_work",
  "lifestyle_rhythm", "religion_culture", "pet", "bank_phone",
  "airport_transfer", "intercity_travel",
]);

export const AgentStageEnum = z.enum([
  "intro", "core", "goals", "lifestyle", "results", "tools",
]);

export const AgentStateSchema = z.object({
  slots: z.record(z.string().max(MAX_STRING_LEN)).default({}),
  skipped: z.array(SlotKeyEnum).max(60).default([]),
  askedIds: z.array(z.string().max(40)).max(200).default([]),
  stage: AgentStageEnum.default("core"),
  userPath: z.enum(["A_early", "B_junior", "C_grad", "default"]).default("default"),
});

export const ChatHistoryItemSchema = z.object({
  role: z.enum(["user", "agent"]),
  text: z.string().max(600),
});

export const AgentTurnRequestSchema = z.object({
  state: AgentStateSchema.optional(),
  turnCount: z.number().int().min(0).max(200).default(1),
  lastUserMessage: z.string().max(1000).default(""),
  lastAskedSlot: SlotKeyEnum.optional(),
  action: z.enum(["ask_lifestyle", "skip_slot"]).optional(),
  history: z.array(ChatHistoryItemSchema).max(12).optional(),
  sandboxSummary: z.string().max(600).optional(),
});

export const AgentDiagnoseRequestSchema = z.object({
  slots: z.record(z.string().max(MAX_STRING_LEN)).default({}),
});

export const AgentToolRequestSchema = z.object({
  kind: z.enum(["timeline", "email", "audit", "essay"]).default("timeline"),
  input: z.string().max(MAX_CONTENT_LEN).default(""),
  targetProgram: z.string().max(200).default(""),
  profile: z.record(z.string().max(MAX_STRING_LEN)).default({}),
});

export const SandboxStateSchema = z
  .object({
    school: z.enum(["中山大学", "985", "211", "双非", "海本", "其他"]).optional(),
    customSchool: z.string().max(80).optional(),
    gpaBand: z.enum(["<80", "80-85", "85-90", "90+"]).optional(),
    language: z.enum(["未考", "6.5", "7.0+"]).optional(),
    hasInternship: z.boolean().optional(),
    discipline: z.string().max(60).optional(),
    rankingFloor: z.number().finite().min(10).max(999).optional(),
    budgetWan: z.number().finite().min(0).max(999).optional(),
    includeLiving: z.boolean().optional(),
    careerGoal: z.enum(["return", "stay", "phd"]).optional(),
    regionFilter: z.enum(["全球", "欧洲", "北美", "香港", "新加坡", "澳洲", "大陆"]).optional(),
    rejectedIds: z.array(z.string().max(120)).max(200).optional(),
    rejectedSchoolIds: z.array(z.string().max(120)).max(100).optional(),
    dislikedTags: z.array(z.string().max(40)).max(30).optional(),
    chosenIds: z.array(z.string().max(120)).max(200).optional(),
    shownPairIds: z.array(z.string().max(120)).max(300).optional(),
    preferences: z
      .array(
        z.object({
          dimension: z.string().max(60),
          chosenLabel: z.string().max(120),
          skippedLabel: z.string().max(120),
          summary: z.string().max(120),
        })
      )
      .max(100)
      .optional(),
    round: z.number().int().min(0).max(200).optional(),
  })
  .passthrough();

export const SandboxEvaluateRequestSchema = z.object({
  state: SandboxStateSchema.optional(),
  prevMatchedCount: z.number().int().min(0).max(10000).optional(),
});

export const SandboxInsightRequestSchema = z.object({
  state: SandboxStateSchema.optional(),
  evaluation: z.record(z.unknown()).optional(),
  actionSummary: z.string().max(1000).default(""),
});

// ── Lightweight per-instance sliding window rate limiter ─────────────────────
const buckets = new Map<string, number[]>();

export function checkRateLimit(
  req: NextRequest,
  routeKey: string,
  limit = 30,
  windowMs = 60_000
): NextResponse | null {
  // Skip rate limiting in unit tests
  if (process.env.NODE_ENV === "test") return null;

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "local";
  const key = `${routeKey}:${ip}`;
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((ts) => now - ts < windowMs);

  if (recent.length >= limit) {
    buckets.set(key, recent);
    return NextResponse.json(
      { error: "请求过于频繁，请稍后再试" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(windowMs / 1000)) } }
    );
  }

  recent.push(now);
  buckets.set(key, recent);

  // Opportunistic pruning to keep memory bounded
  if (buckets.size > 500) {
    for (const [k, arr] of buckets) {
      if (arr.every((ts) => now - ts >= windowMs)) {
        buckets.delete(k);
      }
    }
  }
  return null;
}

export function sanitizeSlotsRecord(
  raw: Record<string, string> | undefined,
  allowedKeys: Set<string>
): Partial<Record<z.infer<typeof SlotKeyEnum>, string>> {
  const out: Partial<Record<z.infer<typeof SlotKeyEnum>, string>> = {};
  if (!raw) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!allowedKeys.has(k)) continue;
    const trimmed = String(v ?? "").trim();
    if (!trimmed || trimmed === "unknown") continue;
    out[k as z.infer<typeof SlotKeyEnum>] = trimmed.slice(0, MAX_STRING_LEN);
  }
  return out;
}

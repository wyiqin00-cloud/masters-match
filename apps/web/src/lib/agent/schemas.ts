import { z } from "zod";
import { sanitizeUserInput } from "./guardrails";
import { SLOT_LABELS } from "./question-bank";
import type { AgentProfileState, AgentStage, SlotKey } from "./types";
import type { SandboxState } from "./sandbox-shared";

/**
 * Request validation for the agent and sandbox routes.
 *
 * These schemas normalize rather than reject: user text is truncated, unknown keys are dropped
 * and a wrong-typed field falls back to its default. A request only fails when the body is not
 * an object at all, or when a field has no safe reading (an unknown tool kind). A client that
 * holds long or odd-looking state from an older build must keep working instead of getting a
 * 400 on every turn.
 */

/** Longest value kept for one slot. Older browsers may still hold longer ones in localStorage. */
export const MAX_SLOT_CHARS = 200;
export const MAX_MESSAGE_CHARS = 1500;
export const MAX_TOOL_INPUT_CHARS = 10_000;
export const MAX_HISTORY_TURNS = 8;
export const MAX_HISTORY_CHARS = 500;

export const TOOL_KINDS = ["timeline", "email", "audit", "essay"] as const;
export type ToolKind = (typeof TOOL_KINDS)[number];

// Single source of truth: the slot vocabulary is the question bank's key set.
const SLOT_KEYS = Object.keys(SLOT_LABELS) as SlotKey[];
const SLOT_KEY_SET: ReadonlySet<string> = new Set(SLOT_KEYS);
const isSlotKey = (v: unknown): v is SlotKey => typeof v === "string" && SLOT_KEY_SET.has(v);

const AGENT_STAGES: readonly AgentStage[] = ["intro", "core", "goals", "lifestyle", "results", "tools"];
const USER_PATHS = ["A_early", "B_junior", "C_grad", "default"] as const;

const clip =
  (max: number) =>
  (s: string): string =>
    s.length > max ? s.slice(0, max) : s;

const asObject = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const asText = (v: unknown): string =>
  typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "";

/** Any value becomes a sanitized string truncated to `max`. */
const text = (max: number) =>
  z
    .preprocess(asText, z.string())
    .transform((s) => sanitizeUserInput(s, max));

/** A finite number clamped to [min, max]; `fallback` when the value is not numeric. */
const integer = (min: number, max: number, fallback: number) =>
  z
    .preprocess((v) => (typeof v === "number" && Number.isFinite(v) ? v : fallback), z.number())
    .transform((n) => Math.min(max, Math.max(min, Math.round(n))));

/** One of `values`, or undefined for anything else. */
const oneOf = <T extends string>(values: readonly T[]) =>
  z.preprocess((v) => (values.includes(v as T) ? v : undefined), z.custom<T | undefined>());

/** Keep a value that satisfies `schema`; drop anything else so the default applies. */
const orDrop = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (schema.safeParse(v).success ? v : undefined), schema.optional());

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

/** A text field that is dropped when empty, so a default can apply. */
const nonEmptyText = (max: number) =>
  orDrop(z.preprocess(asText, z.string().min(1))).transform((s) =>
    s === undefined ? undefined : clip(max)(s)
  );

/** Array of loosely-typed records (read field by field in the transform). */
const looseRecords = z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.preprocess(asObject, z.record(z.unknown()))));

/** Slot map: only known slot keys, only text values, empty and "unknown" removed. */
export const SlotsSchema = z
  .preprocess(asObject, z.record(z.unknown()))
  .transform((raw): Partial<Record<SlotKey, string>> => {
    const out: Partial<Record<SlotKey, string>> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (!isSlotKey(key)) continue;
      const s = asText(value).trim();
      if (!s || s === "unknown") continue;
      out[key] = sanitizeUserInput(s, MAX_SLOT_CHARS);
    }
    return out;
  });

export const AgentStateSchema = z
  .preprocess(
    asObject,
    z.object({
      slots: SlotsSchema,
      skipped: z
        .preprocess((v) => strings(v).filter(isSlotKey), z.array(z.string()))
        .transform((arr) => Array.from(new Set(arr)) as SlotKey[]),
      askedIds: z
        .preprocess(strings, z.array(z.string()))
        .transform((arr) => arr.slice(0, 200).map(clip(40))),
      stage: oneOf(AGENT_STAGES),
      userPath: oneOf(USER_PATHS),
    })
  )
  .transform(
    (s): AgentProfileState => ({
      slots: s.slots,
      skipped: s.skipped,
      askedIds: s.askedIds,
      stage: s.stage ?? "core",
      userPath: s.userPath ?? "default",
    })
  );

export interface AgentHistoryItem {
  role: "user" | "assistant";
  content: string;
}

const historyItem = z.preprocess(
  asObject,
  z.object({ role: z.unknown(), content: z.unknown(), text: z.unknown() })
);

/** Last few chat bubbles as "user"/"assistant" turns; other roles and empty items are dropped. */
export const AgentHistorySchema = z
  .preprocess((v) => (Array.isArray(v) ? v : []), z.array(historyItem))
  .transform((items): AgentHistoryItem[] => {
    const turns: AgentHistoryItem[] = [];
    for (const m of items) {
      const role =
        m.role === "user" ? "user" : m.role === "assistant" || m.role === "agent" ? "assistant" : null;
      const raw = typeof m.content === "string" ? m.content : typeof m.text === "string" ? m.text : "";
      if (!role || !raw) continue;
      turns.push({ role, content: sanitizeUserInput(raw, MAX_HISTORY_CHARS) });
    }
    return turns.slice(-MAX_HISTORY_TURNS);
  });

export const AgentTurnRequestSchema = z.object({
  byok: z.unknown().optional(), useRemoteAI: z.boolean().optional(),
  state: AgentStateSchema,
  turnCount: integer(0, 200, 1),
  lastUserMessage: text(MAX_MESSAGE_CHARS),
  lastAskedSlot: oneOf(SLOT_KEYS),
  action: oneOf(["ask_lifestyle", "skip_slot"] as const),
  history: AgentHistorySchema,
});
export type AgentTurnRequest = z.infer<typeof AgentTurnRequestSchema>;

export const AgentDiagnoseRequestSchema = z.object({
  byok: z.unknown().optional(), useRemoteAI: z.boolean().optional(),
  slots: SlotsSchema,
});

export const AgentToolRequestSchema = z.object({
  byok: z.unknown().optional(), useRemoteAI: z.boolean().optional(),
  // The only field that can fail: an unknown tool kind has no safe reading.
  kind: z.preprocess((v) => (v === undefined || v === null || v === "" ? "timeline" : v), z.enum(TOOL_KINDS)),
  input: text(MAX_TOOL_INPUT_CHARS),
  targetProgram: text(200),
  profile: SlotsSchema,
  stream: z.preprocess((v) => v === true || v === "true", z.boolean()),
});
export type AgentToolRequest = z.infer<typeof AgentToolRequestSchema>;

const count = orDrop(z.number().int().min(0).max(1_000_000));

const compact = <T extends object>(obj: T): T =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;

/** Sandbox levers. Wrong-typed fields are dropped so the route's defaults apply. */
export const SandboxStateSchema = z
  .preprocess(
    asObject,
    z.object({
      school: orDrop(z.enum(["未知", "中山大学", "985", "211", "双非", "海本", "其他"])),
      customSchool: nonEmptyText(80),
      gpaBand: orDrop(z.enum(["未知", "<80", "80-85", "85-90", "90+"])),
      languageScore: orDrop(z.object({exam:z.enum(["IELTS","TOEFL"]),overall:z.number().finite(),lowestBand:z.number().finite().optional()})),
      language: orDrop(z.enum(["未知", "未考", "6.5", "7.0+", "中文项目"])),
      hasInternship: orDrop(z.boolean().nullable()),
      discipline: nonEmptyText(60),
      rankingFloor: orDrop(z.number().finite().min(10).max(999)),
      budgetWan: orDrop(z.number().finite().min(0).max(999)),
      includeLiving: orDrop(z.boolean()),
      careerGoal: orDrop(z.enum(["unknown", "return", "stay", "phd"])),
      regionFilter: orDrop(z.enum(["英国","欧陆","全球", "欧洲", "北美", "香港", "新加坡", "澳洲", "大陆"])),
      regionFilters: orDrop(z.array(z.enum(["英国","欧陆","全球","欧洲","北美","香港","新加坡","澳洲","大陆"])).max(9)),
      rejectedIds: z.preprocess(strings, z.array(z.string())).transform((a) => a.slice(0, 200).map(clip(120))),
      rejectedSchoolIds: z.preprocess(strings, z.array(z.string())).transform((a) => a.slice(0, 100).map(clip(120))),
      dislikedTags: z.preprocess(strings, z.array(z.string())).transform((a) => a.slice(0, 30).map(clip(40))),
      chosenIds: z.preprocess(strings, z.array(z.string())).transform((a) => a.slice(0, 200).map(clip(120))),
      shownPairIds: z.preprocess(strings, z.array(z.string())).transform((a) => a.slice(0, 300).map(clip(120))),
      preferences: looseRecords.transform(
        (arr): SandboxState["preferences"] =>
          arr
            .map((p) => ({
              dimension: clip(60)(asText(p.dimension)),
              chosenLabel: clip(120)(asText(p.chosenLabel)),
              skippedLabel: clip(120)(asText(p.skippedLabel)),
              summary: clip(120)(asText(p.summary)),
            }))
            // an entry with no text at all was not a preference record
            .filter((p) => p.dimension || p.chosenLabel || p.skippedLabel || p.summary)
            .slice(-100)
      ),
      round: orDrop(z.number().int().min(0).max(200)),
    })
  )
  .transform(compact);
export type SandboxStateInput = z.infer<typeof SandboxStateSchema>;

/** The slice of a sandbox evaluation the insight prompt is allowed to see. */
export const SandboxEvaluationSummarySchema = z
  .preprocess(
    asObject,
    z.object({
      matchedCount: count,
      unknownFeeCount: count,
      overBudgetCount: count,
      gmatRequiredInPool: count,
      londonCutCount: count,
      tiers: orDrop(
        z.object({ reach: count, match: count, safety: count }).transform(compact)
      ),
      topCountries: looseRecords.transform((arr) =>
        arr.slice(0, 8).map((c) => ({
          country: clip(40)(asText(c.country)),
          count:
            typeof c.count === "number" && Number.isInteger(c.count) && c.count >= 0
              ? Math.min(c.count, 1_000_000)
              : 0,
        }))
      ),
      insight: text(400),
    })
  )
  .transform(compact);

export const SandboxEvaluateRequestSchema = z.object({
  state: SandboxStateSchema,
  prevMatchedCount: orDrop(z.number().int().min(0).max(10_000)),
});
export type SandboxEvaluateRequest = z.infer<typeof SandboxEvaluateRequestSchema>;

export const SandboxInsightRequestSchema = z.object({
  byok: z.unknown().optional(), useRemoteAI: z.boolean().optional(),
  state: SandboxStateSchema,
  evaluation: SandboxEvaluationSummarySchema,
  actionSummary: text(400),
});
export type SandboxInsightRequest = z.infer<typeof SandboxInsightRequestSchema>;

import { describe, expect, it } from "vitest";
import {
  AgentDiagnoseRequestSchema,
  AgentStateSchema,
  AgentToolRequestSchema,
  AgentTurnRequestSchema,
  MAX_HISTORY_TURNS,
  MAX_MESSAGE_CHARS,
  MAX_SLOT_CHARS,
  SandboxEvaluateRequestSchema,
  SandboxInsightRequestSchema,
  SandboxStateSchema,
} from "../agent/schemas";
import { SLOT_LABELS } from "../agent/question-bank";

const ok = <T>(result: { success: boolean; data?: T }) => {
  expect(result.success).toBe(true);
  return (result as { data: T }).data;
};

describe("slot vocabulary", () => {
  it("accepts exactly the question-bank slot keys", () => {
    const state = ok(AgentStateSchema.safeParse({ slots: Object.fromEntries(Object.keys(SLOT_LABELS).map((k) => [k, "x"])) }));
    expect(Object.keys(state.slots).sort()).toEqual(Object.keys(SLOT_LABELS).sort());
    expect(Object.keys(state.slots)).toHaveLength(53);
  });
});

describe("AgentTurnRequestSchema truncates instead of rejecting", () => {
  it("fills defaults for an empty body", () => {
    expect(ok(AgentTurnRequestSchema.safeParse({}))).toEqual({
      state: { slots: {}, skipped: [], askedIds: [], stage: "core", userPath: "default" },
      turnCount: 1,
      lastUserMessage: "",
      lastAskedSlot: undefined,
      action: undefined,
      history: [],
    });
  });

  it("keeps a turn working when a stored slot or message is longer than the cap", () => {
    // PR #20 rejected these with 400, which locked a browser out of every later turn.
    const data = ok(
      AgentTurnRequestSchema.safeParse({
        state: { slots: { motivation: "m".repeat(MAX_SLOT_CHARS * 15) }, stage: "goals" },
        lastUserMessage: `粘贴 ${"很".repeat(MAX_MESSAGE_CHARS * 2)}`,
        turnCount: 3,
      })
    );
    expect(data.state.slots.motivation).toHaveLength(MAX_SLOT_CHARS);
    expect(data.lastUserMessage).toHaveLength(MAX_MESSAGE_CHARS);
  });

  it("keeps only known slot keys with text values", () => {
    const data = ok(
      AgentTurnRequestSchema.safeParse({
        state: {
          slots: { gpa: "3.6", rank: 12, bogus: "x", school: "", major: "unknown", budget: { nested: true }, city_size_pref: null },
        },
      })
    );
    expect(data.state.slots).toEqual({ gpa: "3.6", rank: "12" });
  });

  it("drops wrong-typed enum fields and lists", () => {
    const data = ok(
      AgentTurnRequestSchema.safeParse({
        state: {
          slots: "not-a-record",
          skipped: ["gpa", "nope", 7, "gpa"],
          askedIds: ["M1.1", 42, "x".repeat(60)],
          stage: "results-ish",
          userPath: "Z_other",
        },
        lastAskedSlot: "not_a_slot",
        action: "delete_everything",
        turnCount: "many",
      })
    );
    expect(data.state).toEqual({
      slots: {},
      skipped: ["gpa"],
      askedIds: ["M1.1", "x".repeat(40)],
      stage: "core",
      userPath: "default",
    });
    expect(data.lastAskedSlot).toBeUndefined();
    expect(data.action).toBeUndefined();
    expect(data.turnCount).toBe(1);
  });

  it("keeps a valid enum value and clamps the turn counter", () => {
    const data = ok(
      AgentTurnRequestSchema.safeParse({
        state: { stage: "lifestyle", userPath: "A_early" },
        lastAskedSlot: "gpa",
        action: "ask_lifestyle",
        turnCount: 10_000,
      })
    );
    expect(data.state.stage).toBe("lifestyle");
    expect(data.state.userPath).toBe("A_early");
    expect(data.lastAskedSlot).toBe("gpa");
    expect(data.action).toBe("ask_lifestyle");
    expect(data.turnCount).toBe(200);
  });

  it("reduces history to the last few user/assistant turns", () => {
    const turns = Array.from({ length: MAX_HISTORY_TURNS + 3 }, (_, i) => ({ role: i % 2 ? "agent" : "user", text: `t${i}` }));
    const data = ok(
      AgentTurnRequestSchema.safeParse({
        history: [
          { role: "system", content: "you are" },
          { role: "user", content: "" },
          { role: "assistant", content: "a".repeat(600) },
          ...turns,
          "garbage",
          null,
        ],
      })
    );
    // the long assistant turn sits just outside the window; t3 is an agent turn, t10 a user turn
    expect(data.history).toHaveLength(MAX_HISTORY_TURNS);
    expect(data.history.some((h) => h.content.startsWith("aaa"))).toBe(false);
    expect(data.history[0]).toEqual({ role: "assistant", content: "t3" });
    expect(data.history[MAX_HISTORY_TURNS - 1]).toEqual({ role: "user", content: `t${MAX_HISTORY_TURNS + 2}` });
  });

  it("keeps a long assistant turn, truncated, when it is inside the window", () => {
    const data = ok(
      AgentTurnRequestSchema.safeParse({ history: [{ role: "assistant", content: "a".repeat(600) }] })
    );
    expect(data.history).toEqual([{ role: "assistant", content: "a".repeat(500) }]);
  });

  it("fails only when the body is not an object", () => {
    for (const body of ["hello", 42, null, [{}], true]) {
      expect(AgentTurnRequestSchema.safeParse(body).success).toBe(false);
    }
  });
});

describe("AgentToolRequestSchema", () => {
  it("defaults the kind and truncates long pasted content", () => {
    const data = ok(AgentToolRequestSchema.safeParse({ input: "x".repeat(30_000), profile: { gpa: "3.6", junk: 1 } }));
    expect(data.kind).toBe("timeline");
    expect(data.input).toHaveLength(10_000);
    expect(data.profile).toEqual({ gpa: "3.6" });
    expect(data.stream).toBe(false);
  });

  it("accepts a known kind and the stream flag in either shape", () => {
    expect(ok(AgentToolRequestSchema.safeParse({ kind: "email", input: "Offer details" })).kind).toBe("email");
    expect(ok(AgentToolRequestSchema.safeParse({ stream: true })).stream).toBe(true);
    expect(ok(AgentToolRequestSchema.safeParse({ stream: "true" })).stream).toBe(true);
  });

  it("rejects an unknown tool kind or a body that is not an object", () => {
    for (const body of [{ kind: "bogus" }, { kind: 7 }, "email", []]) {
      expect(AgentToolRequestSchema.safeParse(body).success).toBe(false);
    }
  });
});

describe("sandbox schemas", () => {
  it("drops wrong-typed levers so the route defaults apply", () => {
    const state = ok(
      SandboxStateSchema.safeParse({
        school: 123,
        gpaBand: "95+",
        budgetWan: "NaN",
        rankingFloor: 5000,
        discipline: "",
        rejectedIds: "nope",
        customSchool: "  复旦大学  ",
        regionFilter: "香港",
        unknownLever: "kept?",
      })
    );
    expect(state).toEqual({ rejectedIds: [], rejectedSchoolIds: [], dislikedTags: [], chosenIds: [], shownPairIds: [], preferences: [], customSchool: "  复旦大学  ", regionFilter: "香港" });
    expect("school" in state).toBe(false);
    expect("discipline" in state).toBe(false);
    expect("unknownLever" in state).toBe(false);
  });

  it("caps long id lists and normalizes preference entries", () => {
    const state = ok(
      SandboxStateSchema.safeParse({
        chosenIds: Array.from({ length: 500 }, (_, i) => `p${i}`),
        rejectedIds: [1, "ok", null],
        preferences: [
          { dimension: "d", chosenLabel: "a", skippedLabel: "b", summary: "s", extra: 1 },
          "junk",
          { summary: "only-summary" },
        ],
        round: -5,
      })
    );
    expect(state.chosenIds).toHaveLength(200);
    expect(state.rejectedIds).toEqual(["ok"]);
    expect(state.preferences).toEqual([
      { dimension: "d", chosenLabel: "a", skippedLabel: "b", summary: "s" },
      { dimension: "", chosenLabel: "", skippedLabel: "", summary: "only-summary" },
    ]);
    expect("round" in state).toBe(false);
  });

  it("carries valid levers through unchanged", () => {
    const state = ok(
      SandboxStateSchema.safeParse({ school: "985", gpaBand: "85-90", language: "7.0+", budgetWan: 55, rankingFloor: 100, round: 3, careerGoal: "phd" })
    );
    expect(state).toMatchObject({ school: "985", gpaBand: "85-90", language: "7.0+", budgetWan: 55, rankingFloor: 100, round: 3, careerGoal: "phd" });
  });

  it("bounds what the insight prompt may see of an evaluation", () => {
    const data = ok(
      SandboxInsightRequestSchema.safeParse({
        state: { budgetWan: 60 },
        actionSummary: `a`.repeat(1000),
        evaluation: {
          insight: "i".repeat(1000),
          matchedCount: -4,
          unknownFeeCount: "12",
          gmatRequiredInPool: 3,
          tiers: { reach: 1, match: 2, safety: 3 },
          topCountries: Array.from({ length: 20 }, (_, i) => ({ country: `c${i}`, count: i })),
          pair: { left: { big: true } },
        },
      })
    );
    expect(data.actionSummary).toHaveLength(400);
    expect(data.evaluation.insight).toHaveLength(400);
    expect(data.evaluation.matchedCount).toBeUndefined();
    expect(data.evaluation.unknownFeeCount).toBeUndefined();
    expect(data.evaluation.gmatRequiredInPool).toBe(3);
    expect(data.evaluation.tiers).toEqual({ reach: 1, match: 2, safety: 3 });
    expect(data.evaluation.topCountries).toHaveLength(8);
    expect("pair" in data.evaluation).toBe(false);
  });

  it("evaluate request: empty body is valid, a non-object is not", () => {
    expect(ok(SandboxEvaluateRequestSchema.safeParse({}))).toEqual({ state: { rejectedIds: [], rejectedSchoolIds: [], dislikedTags: [], chosenIds: [], shownPairIds: [], preferences: [] }, prevMatchedCount: undefined });
    expect(ok(SandboxEvaluateRequestSchema.safeParse({ prevMatchedCount: 120.7 })).prevMatchedCount).toBeUndefined();
    expect(SandboxEvaluateRequestSchema.safeParse("{}").success).toBe(false);
  });

  it("diagnose request normalizes the slot map", () => {
    expect(ok(AgentDiagnoseRequestSchema.safeParse({ slots: { gpa: 3.6, nope: "x" } }))).toEqual({ slots: { gpa: "3.6" } });
    expect(AgentDiagnoseRequestSchema.safeParse([]).success).toBe(false);
  });
});

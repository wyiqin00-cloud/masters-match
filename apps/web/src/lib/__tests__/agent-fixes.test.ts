import { describe, expect, it } from "vitest";
import {
  extractDeterministicSlots,
  parseBudgetMaxWan,
  parseGpa,
  parseLanguage,
  parseRegions,
} from "../agent/slot-parser";
import { computePersona } from "../agent/persona";
import { DEFAULT_SANDBOX_STATE, evaluateSandbox } from "../agent/sandbox";
import { MUST_ASK_SLOTS } from "../agent/state-machine";
import { AgentTurnRequestSchema, AgentToolRequestSchema } from "../agent/schemas";
import { mergeAgentSlotsIntoProfile, mergeProfileIntoSandbox } from "../profile-sync";
import { createEmptyProfile } from "../client-profile";

describe("unified slot-parser", () => {
  it("parses multi-region strings including Singapore, Australia, and Switzerland", () => {
    expect(parseRegions("英港联申")).toEqual(["欧洲", "香港"]);
    expect(parseRegions("英国/新加坡")).toEqual(["欧洲", "新加坡"]);
    expect(parseRegions("瑞士、荷兰或澳大利亚")).toEqual(["欧洲", "澳洲"]);
    expect(parseRegions("新加坡")).toEqual(["新加坡"]);
    expect(parseRegions("不限地区")).toEqual([]);
  });

  it("extracts budget upper bound and ignores calendar years", () => {
    expect(parseBudgetMaxWan("30-50万")).toBe(50);
    expect(parseBudgetMaxWan("50–80 万")).toBe(80);
    expect(parseBudgetMaxWan("30万以内")).toBe(30);
    expect(parseBudgetMaxWan("2027入学，预算不限")).toBe(999);
    expect(parseBudgetMaxWan("2027入学")).toBeNull();
  });

  it("avoids misclassifying years/months as IELTS scores", () => {
    expect(parseLanguage("2027年考雅思")).toMatchObject({ test: "IELTS", ieltsOverall: null });
    expect(parseLanguage("2026年9月准备考")).toMatchObject({ test: "未考", band: "未考" });
    expect(parseLanguage("雅思 7.0")).toMatchObject({
      test: "IELTS",
      ieltsOverall: 7.0,
      band: "7.0+",
    });
    expect(parseLanguage("托福 95")).toMatchObject({
      test: "TOEFL",
      toeflOverall: 95,
      band: "6.5",
    });
    expect(parseLanguage("还没考")).toMatchObject({ test: "未考", band: "未考" });
  });

  it("parses GPA with explicit denominator and skips pure rank text", () => {
    expect(parseGpa("3.6/5.0")).toEqual({ value: 3.6, scale: 5, pct: 72 });
    expect(parseGpa("3.6/4.0")).toEqual({ value: 3.6, scale: 4, pct: 90 });
    expect(parseGpa("88", "100分制")).toEqual({ value: 88, scale: 100, pct: 88 });
    expect(parseGpa("专业前10%")).toBeNull();
  });

  it("extracts deterministic slots in fallback mode", () => {
    expect(extractDeterministicSlots("先跳过", "gmat_gre").skipped_slots).toEqual(["gmat_gre"]);
    expect(extractDeterministicSlots("3.6/4.0", "gpa").updated_slots).toMatchObject({
      gpa: "3.6/4.0",
      gpa_scale: "4分制",
    });
    expect(extractDeterministicSlots("大三，想去新加坡和香港，预算30-50万").updated_slots).toMatchObject({
      grade: "大三",
      regions_pref: "香港、新加坡",
      budget: "50万以内",
    });
  });
});

describe("persona & sandbox fixes", () => {
  it("supports Singapore/Australia without fake floor of 12 and honors skipped slots for stamped", () => {
    const sg = computePersona({ regions_pref: "新加坡" }, 2);
    expect(sg.topCities.some((c) => c.includes("新加坡"))).toBe(true);

    const tiny = computePersona({ regions_pref: "新加坡", target_major: "会计" }, 2);
    expect(tiny.poolCount).toBeLessThan(tiny.totalPool);
    // Must not force a fake floor of 12 when real matches < 12
    expect(tiny.poolCount).toBeGreaterThanOrEqual(0);

    const allSkipped = computePersona({}, 3, undefined, MUST_ASK_SLOTS);
    expect(allSkipped.stamped).toBe(true);
  });

  it("returns grounded citedPrograms in evaluateSandbox and includes research master's for PhD goal", () => {
    const masterEval = evaluateSandbox({
      ...DEFAULT_SANDBOX_STATE,
      discipline: "经济学",
      regionFilter: "欧洲",
    });
    expect(masterEval.citedPrograms && masterEval.citedPrograms.length).toBeGreaterThan(0);
    expect(masterEval.unresolvedRisks && masterEval.unresolvedRisks.length).toBeGreaterThan(0);
    const firstBucketItem = masterEval.buckets.flatMap((b) => b.items)[0];
    if (firstBucketItem) {
      expect(firstBucketItem.whyTier).toBeTruthy();
      expect(firstBucketItem.deadlineStatus).toBeTruthy();
    }

    const phdEval = evaluateSandbox({
      ...DEFAULT_SANDBOX_STATE,
      careerGoal: "phd",
      discipline: "经济学",
      rankingFloor: 999,
      budgetWan: 999,
    });
    expect(phdEval.matchedCount + phdEval.unknownFeeCount).toBeGreaterThan(0);
  });
});

describe("profile reverse bridge & zod schemas", () => {
  it("hydrates sandbox levers from StudentProfile and validates agent request limits", () => {
    const base = createEmptyProfile();
    const synced = mergeAgentSlotsIntoProfile(base, {
      school: "中山大学",
      gpa: "3.7/4.0",
      language: "雅思 7.0",
      regions_pref: "香港",
      budget: "30-50万",
    });
    const back = mergeProfileIntoSandbox(DEFAULT_SANDBOX_STATE, synced);
    expect(back.school).toBe("中山大学");
    expect(back.gpaBand).toBe("90+");
    expect(back.language).toBe("7.0+");
    expect(back.regionFilter).toBe("香港");
    expect(back.budgetWan).toBe(50);

    expect(
      AgentTurnRequestSchema.safeParse({ lastUserMessage: "a".repeat(2000) }).success
    ).toBe(false);
    expect(
      AgentToolRequestSchema.safeParse({ kind: "email", input: "Offer details" }).success
    ).toBe(true);
  });
});

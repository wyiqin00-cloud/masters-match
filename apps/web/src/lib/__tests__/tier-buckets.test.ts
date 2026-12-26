import { describe, expect, it } from "vitest";
import { pickTierBuckets } from "../agent/tier-buckets";
import type { TierResult } from "../tiering";

const tier = (t: "冲刺" | "匹配" | "保底", blocked = false): TierResult => ({
  selectivity: blocked ? 3 : 1,
  tier: t,
  hardGateBlocked: blocked,
});
const tierOf =
  (table: Record<string, TierResult>) =>
  (entry: string): TierResult =>
    table[entry];

describe("pickTierBuckets", () => {
  it("takes up to three per tier in ranked order", () => {
    const buckets = pickTierBuckets(
      ["r1", "r2", "r3", "r4", "m1", "m2", "s1"],
      tierOf({
        r1: tier("冲刺"),
        r2: tier("冲刺", true),
        r3: tier("冲刺"),
        r4: tier("冲刺"),
        m1: tier("匹配"),
        m2: tier("匹配"),
        s1: tier("保底"),
      })
    );
    expect(buckets.reach).toEqual(["r1", "r2", "r3"]);
    expect(buckets.match).toEqual(["m1", "m2"]);
    // only r4 is left un-used and un-blocked, so it fills the second safety slot
    expect(buckets.safety).toEqual(["s1", "r4"]);
    expect(buckets.backfilled).toEqual(new Set(["r4"]));
  });

  it("never backfills 保底 with a program that failed a hard gate", () => {
    // Reach and Match take their three each; what is left to pad 保底 with is H, I
    // (open) and A, B (blocked). Only the open ones may be used.
    const buckets = pickTierBuckets(
      ["A", "B", "C", "D", "E", "G", "H", "I", "F"],
      tierOf({
        A: tier("冲刺", true),
        B: tier("冲刺", true),
        C: tier("冲刺"),
        D: tier("匹配"),
        E: tier("匹配"),
        G: tier("匹配"),
        H: tier("匹配"),
        I: tier("冲刺"),
        F: tier("保底"),
      })
    );
    expect(buckets.reach).toEqual(["A", "B", "C"]);
    expect(buckets.match).toEqual(["D", "E", "G"]);
    expect(buckets.safety).toEqual(["F", "H", "I"]);
    expect(buckets.backfilled).toEqual(new Set(["H", "I"]));
  });

  it("leaves 保底 short when only hard-gate-blocked programs remain", () => {
    const buckets = pickTierBuckets(
      ["A", "B", "C"],
      tierOf({ A: tier("冲刺", true), B: tier("冲刺", true), C: tier("保底") })
    );
    expect(buckets.safety).toEqual(["C"]);
    expect(buckets.backfilled.size).toBe(0);
  });

  it("fills from the least selective end, true 匹配 programs first", () => {
    const buckets = pickTierBuckets(
      ["r1", "r2", "r3", "m1", "m2", "m3", "m4", "m5", "r4"],
      tierOf({
        r1: tier("冲刺"),
        r2: tier("冲刺"),
        r3: tier("冲刺"),
        // least selective leftover is an open 冲刺, yet the 匹配 leftovers win out
        r4: tier("冲刺"),
        m1: tier("匹配"),
        m2: tier("匹配"),
        m3: tier("匹配"),
        m4: tier("匹配"),
        m5: tier("匹配"),
      })
    );
    expect(buckets.safety).toEqual(["m5", "m4", "r4"]);
    expect(buckets.backfilled).toEqual(new Set(["m5", "m4", "r4"]));
  });

  it("does not repeat a program across buckets and keeps a full bucket untouched", () => {
    const buckets = pickTierBuckets(
      ["s1", "s2", "s3", "r1"],
      tierOf({ s1: tier("保底"), s2: tier("保底"), s3: tier("保底"), r1: tier("冲刺") })
    );
    expect(buckets.safety).toEqual(["s1", "s2", "s3"]);
    expect(buckets.backfilled.size).toBe(0);
    const all = [...buckets.reach, ...buckets.match, ...buckets.safety];
    expect(new Set(all).size).toBe(all.length);
  });
});

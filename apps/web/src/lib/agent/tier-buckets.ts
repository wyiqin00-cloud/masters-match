import type { TierResult } from "../tiering";

export interface TierBuckets<T> {
  reach: T[];
  match: T[];
  safety: T[];
  /** Safety cards that are not true "保底" and only fill the bucket so it is not left too short. */
  backfilled: Set<T>;
}

/**
 * Split a ranked pool into Reach / Match / Safety cards (3 each).
 * A program failing a hard gate is always "冲刺" (补齐后申). It must never be backfilled into
 * 保底: when there are too few true safety programs the bucket stays short instead.
 */
export function pickTierBuckets<T>(
  ranked: T[],
  tierOf: (entry: T) => TierResult,
  size = 3
): TierBuckets<T> {
  const tiers = ranked.map((entry) => ({ entry, tier: tierOf(entry) }));
  const used = new Set<T>();
  const take = (candidates: { entry: T }[]) => {
    const picked = candidates
      .filter((c) => !used.has(c.entry))
      .slice(0, size)
      .map((c) => c.entry);
    picked.forEach((entry) => used.add(entry));
    return picked;
  };

  const reach = take(tiers.filter((t) => t.tier.tier === "冲刺"));
  const match = take(tiers.filter((t) => t.tier.tier === "匹配"));
  const safety = take(tiers.filter((t) => t.tier.tier === "保底"));
  const backfilled = new Set<T>();

  if (safety.length < size) {
    // Fill from the least selective end, true "匹配" programs first.
    const rest = tiers
      .filter((t) => !used.has(t.entry) && !t.tier.hardGateBlocked)
      .reverse();
    const ordered = [
      ...rest.filter((t) => t.tier.tier === "匹配"),
      ...rest.filter((t) => t.tier.tier === "冲刺"),
    ];
    for (const t of ordered.slice(0, size - safety.length)) {
      safety.push(t.entry);
      backfilled.add(t.entry);
      used.add(t.entry);
    }
  }

  return { reach, match, safety, backfilled };
}

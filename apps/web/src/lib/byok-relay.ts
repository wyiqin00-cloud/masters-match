/**
 * Minimal fixed-window rate limiter for BYOK relay routes (#63).
 *
 * The relay forwards user-supplied credentials to third-party hosts, so it
 * needs its own guard independent of feature routes: a small per-IP window
 * keeps the endpoint from being used as an open scraping/probing proxy.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export function checkRelayRateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number }
): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterSec: 0 };
  }
  if (bucket.count >= limit) {
    return { ok: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  bucket.count += 1;
  return { ok: true, retryAfterSec: 0 };
}

/** Best-effort client key: first proxy hop + user agent segment. */
export function relayClientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for") ?? "";
  const ip = fwd.split(",")[0].trim() || "local";
  return `${ip}:${(req.headers.get("user-agent") ?? "").slice(0, 40)}`;
}

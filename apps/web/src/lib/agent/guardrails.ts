const FABRICATED_RATE_RE =
  /(?:录取率|上岸率|上岸概率|通过率|成功概率)\s*(?:约|大约|大概|约为|在|有)?\s*\d{1,3}(?:\.\d+)?\s*%|\d{1,3}(?:\.\d+)?\s*%\s*(?:的)?\s*(?:录取率|上岸率|上岸概率|通过率|成功概率|概率|机会)|稳录|保录|必录|100\s*%\s*录|一定能录|十拿九稳/i;

const BANNED_FLUFF_RE =
  /别慌|太正常了|贴心|小手卡|梦想之旅|开启旅程|加油哦|完全没关系|底子挺扎实的/;

export function hasFabricatedRate(text: string): boolean {
  return FABRICATED_RATE_RE.test(text);
}

export function hasBannedFluff(text: string): boolean {
  return BANNED_FLUFF_RE.test(text);
}

/**
 * Clamp and sanitize untrusted user text before forwarding to an LLM route.
 */
export function sanitizeUserInput(raw: unknown, maxChars = 2000): string {
  const s = String(raw ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ")
    .trim();
  return s.length > maxChars ? s.slice(0, maxChars) : s;
}

/**
 * Enforce hard output guardrails on short LLM text fields:
 * reject fabricated acceptance rates, banned filler phrases, and overlong essays.
 */
export function sanitizeAgentText(
  candidate: unknown,
  fallback: string,
  options?: { maxChars?: number; stripFluff?: boolean }
): string {
  if (typeof candidate !== "string") return fallback;
  const trimmed = candidate.trim();
  if (!trimmed) return fallback;
  if (hasFabricatedRate(trimmed)) return fallback;
  if (options?.stripFluff !== false && hasBannedFluff(trimmed)) return fallback;
  const maxChars = options?.maxChars ?? 160;
  return trimmed.length > maxChars ? `${trimmed.slice(0, maxChars - 1)}…` : trimmed;
}

/**
 * Enforce safety guardrails on longer markdown outputs from agent tools.
 */
export function sanitizeToolOutput(raw: string): string {
  if (!raw.trim()) return raw;
  if (!hasFabricatedRate(raw)) return raw;
  return raw.replace(
    new RegExp(FABRICATED_RATE_RE.source, "gi"),
    "（已移除无依据的录取率表述，本项目不预测录取概率）"
  );
}

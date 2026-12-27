export type FeeStatusKind = "known" | "free" | "not_published" | "pending";

export interface FeeStatusInfo {
  kind: FeeStatusKind;
  /** Short badge label suitable for pills/tags */
  badgeLabel: string;
  /** Primary display text for tuition cell */
  displayText: string;
  /** Normalized tuition amount (万元) safe for budget comparison, or null when unconfirmed */
  budgetWan: number | null;
  /** Reason budget cannot be confirmed when budgetWan is null */
  budgetPendingReason: string | null;
}

const FREE_RE = /免学费|无学费|零学费|no tuition|tuition[- ]?free|free of tuition/i;
const FULL_FUND_RE = /全奖资助|全额学费奖学金|全额学费减免|full tuition remission/i;
const NOT_PUBLISHED_RE = /尚未公布|未公布|未公开|not published|尚未发布/i;
const PENDING_MARKER_RE = /待核验|待核|拟定|待批|待确认|未知|待补充/;
const HAS_AMOUNT_RE = /(?:CNY|RMB|USD|CAD|HKD|SGD|AUD|EUR|GBP|CHF|SEK|NOK|DKK|¥|￥|\$|£|€)\s*\d|\d+(?:\.\d+)?\s*万/i;

/**
 * Distinguishes known tuition, official tuition-free/funded, officially unpublished,
 * and pending-verification records so UI surfaces never lump them into one ambiguous label.
 */
export function classifyFeeStatus(input: {
  display?: string | null;
  note?: string | null;
  tuitionWan?: number | null;
  kind?: "master" | "doctoral";
}): FeeStatusInfo {
  const rawDisplay = (input.display ?? "").trim();
  const note = (input.note ?? "").trim();
  const combined = `${rawDisplay} ${note}`;
  const wan = input.tuitionWan ?? null;

  if (FULL_FUND_RE.test(combined) || (wan === 0 && input.kind === "doctoral")) {
    return {
      kind: "free",
      badgeLabel: "全奖 / 资助",
      displayText:
        rawDisplay && !/¥0\.0\s*万/.test(rawDisplay)
          ? rawDisplay
          : "全奖资助/待核",
      budgetWan: 0,
      budgetPendingReason: null,
    };
  }

  if (FREE_RE.test(combined) || (wan === 0 && !/待核/.test(rawDisplay))) {
    return {
      kind: "free",
      badgeLabel: "官方免学费",
      displayText: "官方免学费",
      budgetWan: 0,
      budgetPendingReason: null,
    };
  }

  if (NOT_PUBLISHED_RE.test(rawDisplay) || (wan === null && NOT_PUBLISHED_RE.test(note) && !HAS_AMOUNT_RE.test(rawDisplay))) {
    return {
      kind: "not_published",
      badgeLabel: "官方未公布",
      displayText: "官方未公布",
      budgetWan: null,
      budgetPendingReason: "学费官方未公布",
    };
  }

  if (wan !== null && wan > 0) {
    const clean =
      rawDisplay && !/^待核/.test(rawDisplay) ? rawDisplay : `约 ¥${wan.toFixed(1)} 万`;
    return {
      kind: PENDING_MARKER_RE.test(rawDisplay) ? "pending" : "known",
      badgeLabel: PENDING_MARKER_RE.test(rawDisplay) ? "待核验" : "已列费用",
      displayText: clean,
      budgetWan: PENDING_MARKER_RE.test(rawDisplay) ? null : wan,
      budgetPendingReason: PENDING_MARKER_RE.test(rawDisplay) ? "学费金额待核" : null,
    };
  }

  if (rawDisplay && HAS_AMOUNT_RE.test(rawDisplay)) {
    const isPending = PENDING_MARKER_RE.test(rawDisplay);
    return {
      kind: isPending ? "pending" : "known",
      badgeLabel: isPending ? "待核验" : "原币参考",
      displayText: rawDisplay,
      budgetWan: null,
      budgetPendingReason: isPending ? "学费金额待核" : "学费人民币估算金额待核",
    };
  }

  return {
    kind: "pending",
    badgeLabel: "待核验",
    displayText: "待核验",
    budgetWan: null,
    budgetPendingReason: "学费金额待核",
  };
}

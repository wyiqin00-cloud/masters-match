import { QUESTION_BANK, SLOT_LABELS } from "./question-bank";
import { parseBudgetWan, parseTargetRegions } from "./profile-parser";
import type { SlotKey } from "./types";

type Extraction = {
  updated_slots: Partial<Record<SlotKey, string>>;
  skipped_slots: SlotKey[];
};

export function extractDeterministicSlots(message: string, asked?: SlotKey): Extraction {
  const text = message.trim().replace(/[。！!]+$/, "");
  const updated: Extraction["updated_slots"] = {};
  const result: Extraction = { updated_slots: updated, skipped_slots: [] };
  if (!text) return result;
  if (asked && /^(?:(?:这项|这个|不清楚|待出分|没有)?先?跳过|不想说|skip)$/i.test(text)) {
    result.skipped_slots.push(asked);
    return result;
  }

  // A selected option has an unambiguous owner. Free text can answer a different question.
  if (asked && QUESTION_BANK.some(q => q.slot === asked && q.options?.includes(text))) {
    updated[asked] = text;
    return result;
  }
  // Only affirmative plans are preferences. A place in an education or work history
  // and a negated destination must not restrict the next search.
  const clauses = text.split(/[，。；,;]/).map(c => c.trim());
  const positive = clauses.filter(c => !/不要|不想|不考虑|不去|不读|不申请|不打算|排除|不希望/.test(c));
  const major = positive.join("，").match(
    /(?:目标专业|申请方向|(?:想|要|打算|计划|准备|希望)(?:申请|读|学|申|报|念|转))\s*(?:是|：|:|一个?)?\s*(商业分析|数据分析|金融(?:学)?|经济(?:学)?|会计|税务|管理|量化|BA\b|MiM\b|MiF\b)/i
  );
  if (major) updated.target_major = major[1];
  const regions = positive.flatMap(part => {
    const plan = part.match(/(?:想去|打算去|希望去|准备去|计划去|申请|目标地区|考虑|只看|限定|(?:想|要|打算|准备|计划|希望)申)(.*)/);
    if (plan) return parseTargetRegions(plan[1]);
    if (/本科|就读|毕业|工作|交换|实习|曾经|目前在/.test(part)) return [];
    return asked === "regions_pref" || /^(?:英国|美国|北美|欧洲|香港|新加坡|澳洲|大陆)$/.test(part)
      ? parseTargetRegions(part) : [];
  });
  if (regions.length) updated.regions_pref = [...new Set(regions)].join("、");

  // Match the figure with its 元 suffix first so a following 以上/起 can be seen
  // as a direction marker on the amount, not as unrelated text (#81 评审 P1:
  // 预算30万元以上 must not become 30万以内).
  const amount = text.match(/预算\s*(?:上限|最多|不超过|是|为|大概|大约|约|就|[:：])?\s*(\d+(?:\.\d+)?(?:\s*[-–到至]\s*\d+(?:\.\d+)?)?\s*万(?:元|块)?)(?![\d.万])/)
    ?? (asked === "budget" ? text.match(/^(\d+(?:\.\d+)?\s*万(?:元|块)?)(?:以内|以下)?$|^(\d+(?:\.\d+)?)$/) : null);
  if (amount && !/^\s*(?:以上|起|到不了|或更多|左右|上下)/.test(text.slice((amount.index ?? 0) + amount[0].length))) {
    const budget = parseBudgetWan(amount[1] ?? amount[2] ?? "");
    if (budget !== null) updated.budget = `${budget}万以内`;
  }
  if (/(?:不含|不算)生活费/.test(text)) updated.budget_scope = "只算学费";
  else if (/含生活费|含食宿|不只算学费/.test(text)) updated.budget_scope = "含生活费总计";
  else if (/仅学费|只算学费/.test(text)) updated.budget_scope = "只算学费";
  return result;
}

export function buildFallbackAck(result: Extraction, message: string): string {
  if (!message.trim()) return "跟我说说你的情况就行。";
  if (result.skipped_slots.length) return "好，这项先跳过。";
  const labels = Object.keys(result.updated_slots).map(k => SLOT_LABELS[k as SlotKey]);
  return labels.length ? `记下「${labels.join("、")}」。` : "这句没记下新条件。换个说法或直接点选项告诉我。";
}

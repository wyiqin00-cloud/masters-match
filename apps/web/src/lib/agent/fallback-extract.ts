import { QUESTION_BANK, SLOT_LABELS } from "./question-bank";
import { parseBudgetWan, parseGpa, parseLanguage, parseTargetRegions } from "./profile-parser";
import type { SlotKey } from "./types";

type Extraction = {
  updated_slots: Partial<Record<SlotKey, string>>;
  skipped_slots: SlotKey[];
  /** Targeted follow-up when a stated value cannot be recorded as-is (#52 评审). */
  pendingNote?: string;
};

function hasScoreWord(text: string): boolean {
  return /GPA|绩点|均分/i.test(text);
}

export function extractDeterministicSlots(message: string, asked?: SlotKey, previous: Extraction["updated_slots"] = {}): Extraction {
  const text = message.trim().replace(/[。！!]+$/, "");
  const updated: Extraction["updated_slots"] = {};
  const result: Extraction = { updated_slots: updated, skipped_slots: [] };
  if (!text) return result;
  if (asked && /^(?:(?:这项|这个|不清楚|待出分|没有)?先?跳过|不想说|skip)$/i.test(text)) {
    result.skipped_slots.push(asked);
    return result;
  }

  // A selected option has an unambiguous owner. Free text can answer a different question.
  if (asked && text !== "其他" && QUESTION_BANK.some(q => q.slot === asked && q.options?.includes(text))) {
    updated[asked] = text;
    return result;
  }
  // A bare answer to the rank question is the student's own claim — record it
  // as typed (前15% / 前 15 / 15%) instead of dropping it (#52 验收2).
  if (asked === "rank" && /^(?:前\s*\d+(?:\.\d+)?\s*%?|百分之[一二三四五六七八九十]+)$/.test(text)) {
    updated.rank = text.replace(/\s+/g, " ");
    return result;
  }
  const current = text.split(/[,，。；;]/).filter(c => !/希望|想去|目标|打算|计划|申请|准备|将来|想读|考虑|明年/.test(c));
  const grade = current.find(c => /目前|现在|在读/.test(c))?.match(/大[一二三四五]|研[一二三]|已毕业|已工作|gap\s*year/i)
    ?? current.join("，").match(/大[一二三四五]|研[一二三]|已毕业|已工作|gap\s*year/i);
  if (grade) updated.grade = grade[0];

  for (const chunk of current) {
    const part = chunk.trim().replace(/^(?:我(?:是|在)?|就读于|本科(?:就读于|在)?|学校是|毕业于|大[一二三四五])+/g, "");
    const edu = part.match(/^([\u4e00-\u9fa5]{2,12}大学|清华|复旦|北大|中大|985|211|双非|海本)(?:的|本科)?\s*(.*)$/);
    if (edu && !/申请|想去|目标|希望|想读|考虑/.test(edu[1])) updated.school = edu[1];
    const field = (edu?.[2] ?? part).replace(/^(?:专业(?:是|为)?|主修|学的是|读的是|本科专业)\s*[:：]?\s*/, "");
    if (/^(?:金融(?:工程|学)?|经济(?:学)?|会计(?:学)?|商业分析|计算机(?:科学与技术)?|统计(?:学)?|数学|管理(?:学)?|数据科学|CS)$/i.test(field)) {
      if (!edu && asked === "target_major") updated.target_major = field;
      else if (edu || asked === "major" || part !== field) updated.major = field;
    }
  }

  const scores = text.split(/[,，。；;]/)
    .map(part => part.split(/希望|目标|打算|计划|准备考|将来|明年|想考|想拿|想要|争取|预计|力争|下次/)[0])
    .join("，");
  const resultText = scores.match(/(?:GPA|绩点|均分)\s*[:：]?\s*(\d+(?:\.\d+)?(?:\s*[/／]\s*\d+(?:\.\d+)?)?)/i)?.[1]
    ?? (asked === "gpa" && /^\d+(?:\.\d+)?(?:\s*[/／]\s*\d+(?:\.\d+)?)?$/.test(text) ? text : "");
  const scale = scores.match(/(?:百分制|满分\s*\d+(?:\.\d+)?|(?:4(?:\.[03])?|5(?:\.0)?|100)\s*分?制)/)?.[0];
  const parsed = parseGpa(resultText, scale);
  if (parsed.gpa !== null) {
    updated.gpa = resultText;
    if (scale || /[/／]/.test(resultText)) updated.gpa_scale = `${parsed.gpaScale}分制`;
  } else if (asked === "gpa_scale" && scale) {
    updated.gpa_scale = scale;
  } else if (/\d/.test(resultText) && (resultText !== text || hasScoreWord(text) || asked === "gpa")) {
    // 非法分数不落档也不静默：原样引用并请用户确认满分制（#52 评审）。
    result.pendingNote =
      `「${resultText}」读不出有效成绩（分数不应超过你写的满分制）。` +
      `请确认写法，如「88/100」「3.6/4.0」「3.6，满分5」。`;
  }

  // A goal statement about a score is not an achieved result (#82 评审 P1):
  // 目标雅思7分 / 雅思想拿7分 / 雅思7分是目标，不是成绩 must never create or
  // overwrite a real score, while 目前雅思6.5，目标雅思7分 keeps the real 6.5.
  // Plan A: match on `scores` (everything after a goal word is already cut),
  // but the cut can leave a dangling "雅思7分是" when the goal word follows the
  // figure — so also reject any raw-text form where the exam phrase turns into
  // a goal (score followed by 是目标/算目标 and similar).
  const examIsGoal = /(?:雅思|托福|IELTS|TOEFL)[\d.\s]{0,6}分?\s*(?:就?是|算作?|作为)?\s*(?:目标|理想分?数?|期望)/i.test(text);
  const exam = examIsGoal
    ? null
    : scores.match(/(?:雅思|托福|IELTS|TOEFL)[^，,。；;]*(?:[，,、]\s*(?:小分|单项|最低|听力|阅读|写作|口语|[LRWS])\s*[:：]?\s*[\d.]+)*/i);
  const raw = exam
    ? exam[0]
    : asked === "language_score" && /托福|TOEFL/i.test(previous.language ?? "") && /^\d{2,3}$/.test(text)
      ? "托福 " + text
    : (asked === "language" || asked === "language_score") && /^(?:还没考|未考|没考|[4-9](?:\.[05])?)$/.test(text) ? text : "";
  const lang = parseLanguage(raw);
  if (lang.englishTest === "未考") updated.language = "未考";
  else if (lang.ieltsOverall !== null || lang.toeflOverall !== null) {
    updated.language = `${lang.ieltsOverall !== null ? "雅思" : "托福"} ${lang.ieltsOverall ?? lang.toeflOverall}`;
    updated.language_score = raw;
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
  if (result.pendingNote) return result.pendingNote;
  if (result.skipped_slots.length) return "好，这项先跳过。";
  const labels = Object.keys(result.updated_slots).map(k => SLOT_LABELS[k as SlotKey]);
  return labels.length ? `记下「${labels.join("、")}」。` : "这句没记下新条件。换个说法或直接点选项告诉我。";
}

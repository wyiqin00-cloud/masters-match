import { createEmptyProfile } from "../client-profile";
import type { StudentProfile } from "../types";
import type { GpaBand } from "./sandbox-shared";
import type { SlotKey } from "./types";

type InternshipItem = StudentProfile["competitiveness"]["internships"][number];

/** Representative average behind each GPA band label, shared by profile-sync and the parser. */
export const GPA_BAND_MIDPOINTS: Record<GpaBand, number> = {
  "<80": 78,
  "80-85": 82.5,
  "85-90": 87.5,
  "90+": 92,
};

export function parseTargetRegions(raw: string): string[] {
  if (!raw.trim()) return [];
  // Strip "新加坡" before checking single-character "加" so it never triggers North America.
  const withoutSg = raw.replace(/新加坡/g, "");
  const regs: string[] = [];
  if (
    /北美|美国|美硕|美博|加拿大|加国|加硕/.test(withoutSg) ||
    (/(?<![拉南中完])美(?![国语])/.test(withoutSg) && !/拉美|南美/.test(withoutSg))
  ) {
    regs.push("北美");
  }
  // Single characters only where they really name a place: "英语授课", "没想法" and "完美"
  // must not read as 英国 / 法国 / 美国, while "英港联申" still does.
  if (/欧洲|欧陆|北欧|西欧|英国|英校|英格兰|爱尔兰|法国|德国|荷兰|瑞士|瑞典|丹麦|意大利|西班牙|[英法德荷瑞][港新美澳加英法德荷瑞]+(?:联申|混申|同申)|[港新美澳加]+[英法德荷瑞](?:联申|混申|同申)/.test(withoutSg)) regs.push("欧洲");
  if (/港|HK/i.test(withoutSg)) regs.push("香港");
  if (/新加坡|新国立|南洋|NUS|NTU|SMU/i.test(raw)) regs.push("新加坡");
  if (/澳|悉尼|墨尔本|莫纳什|蒙纳什|昆士兰|UNSW|澳国立/i.test(withoutSg)) regs.push("澳洲");
  if (/大陆|国内|清北|中大/.test(withoutSg)) regs.push("大陆");
  return regs;
}

export function preferenceRegions(raw: string) {
  const broad = parseTargetRegions(raw);
  if (raw.includes("欧洲")) return broad;
  const precise: string[] = [];
  if (/英国|英校|英格兰|英港|港英/.test(raw)) precise.push("英国");
  if (/欧陆|北欧|西欧|法国|德国|荷兰|瑞士|瑞典|丹麦|意大利|西班牙|爱尔兰/.test(raw)) precise.push("欧陆");
  return broad.flatMap(region => region === "欧洲" && precise.length ? precise : [region]);
}

function normalizeScale(scale: number): number | null {
  if (scale === 4.3) return 4.3;
  return scale === 4 || scale === 5 || scale === 100 ? scale : null;
}

/**
 * Scale the user stated in words: "4分制", "5.0 制", "100 制", "百分制", "满分 4.0".
 * A bare scale digit must not be the tail of the score itself (3.85分, 4.5分).
 */
function detectDeclaredScale(text: string): number | null {
  if (/百分制|百分比制|百分成绩/.test(text)) return 100;
  if (/四分制|满分四/.test(text)) return 4;
  if (/五分制|满分五/.test(text)) return 5;

  const maxMatch = text.match(/满分(?:绩点|成绩)?\s*(\d+(?:\.\d+)?)\s*(?:分|制)?/);
  if (maxMatch) return normalizeScale(parseFloat(maxMatch[1]));

  const scaleMatch = text.match(
    /(?<![\d.])(4(?:\.0)?|4\.3|5(?:\.0)?|100)\s*(?:分制|制|分)(?!\d)/
  );
  return scaleMatch ? normalizeScale(parseFloat(scaleMatch[1])) : null;
}

function inferScaleByMagnitude(val: number): number {
  if (val > 5) return 100;
  if (val > 4.3) return 5;
  return 4;
}

/** A stated scale only wins when the score can actually live on it ("88 + 100 制", "3.6 + 5分制"). */
function isPlausibleOnScale(val: number, scale: number): boolean {
  if (scale === 100) return val > 5;
  return val <= scale;
}

export function parseGpa(
  gpaText: string,
  scaleHint = ""
): { gpa: number | null; gpaScale: number | null } {
  const cleaned = gpaText.trim();
  if (!cleaned) return { gpa: null, gpaScale: null };

  // A band label is what the sandbox lever bridge writes into a slot (own keys only: user text).
  const band = Object.hasOwn(GPA_BAND_MIDPOINTS, cleaned)
    ? GPA_BAND_MIDPOINTS[cleaned as GpaBand]
    : undefined;
  if (band !== undefined) return { gpa: band, gpaScale: 100 };

  // A percentage or ratio rank is not a GPA ("专业前10%", "排名 5/120"). Without a real
  // score next to it there is nothing to read; with one, read only the score that follows the
  // score word, never the rank.
  const hasRank = /前\s*\d+(?:\.\d+)?\s*%|排名/.test(cleaned);
  const afterScoreWord = hasRank
    ? cleaned.match(
        /(GPA|绩点|均分)\s*[:：]?\s*(\d+(?:\.\d+)?(?:\s*[/／]\s*(?:\d+(?:\.\d+)?))?)/i
      )
    : null;
  if (hasRank && !afterScoreWord) return { gpa: null, gpaScale: null };
  const text = afterScoreWord ? afterScoreWord[2] : cleaned;

  // Prefer explicit inline fraction like "4.5/5", "3.7 / 4.0", "87/100".
  const fracMatch = text.match(/(?<![\d.–—-])(\d+(?:\.\d+)?)\s*[/／]\s*(\d+(?:\.\d+)?)(?![\d.–—-])/);
  if (fracMatch) {
    const val = parseFloat(fracMatch[1]);
    const scale = parseFloat(fracMatch[2]);
    if (val > 0 && val <= scale && normalizeScale(scale)) return { gpa: val, gpaScale: scale };
    return { gpa: null, gpaScale: null };
  }

  const numMatch = text.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return { gpa: null, gpaScale: null };
  const val = parseFloat(numMatch[1]);
  // Nothing outside (0, 100] can be a score or an average.
  if (Number.isNaN(val) || val <= 0 || val > 100) return { gpa: null, gpaScale: null };

  const declared = detectDeclaredScale(`${text} ${scaleHint}`);
  if (declared !== null && isPlausibleOnScale(val, declared)) {
    return { gpa: val, gpaScale: declared };
  }
  if (declared !== null && declared < 100 && val <= 5) return { gpa: null, gpaScale: null };
  return { gpa: val, gpaScale: inferScaleByMagnitude(val) };
}

/** "Not taken yet" wording. 没考好 is excluded on purpose: that student does have a score. */
const NOT_TAKEN_RE = /还没考|未考|没考(?!好)|没出分|无成绩|暂无|打算考|准备考|备考中|准备中/;
/** A goal or plan, not a result: the number that follows must not become a score. */
const TARGET_CLAUSE_RE = /(?:目标|打算|准备|计划|考到|冲刺|预计|希望|理想)[^，,；;。\n]*/g;

export function parseLanguage(
  languageSlot = "",
  scoreSlot = ""
): {
  englishTest: StudentProfile["eligibility"]["englishTest"];
  ieltsOverall: number | null;
  ieltsListening: number | null;
  ieltsReading: number | null;
  ieltsWriting: number | null;
  ieltsSpeaking: number | null;
  toeflOverall: number | null;
} {
  const combined = `${languageSlot} ${scoreSlot}`.trim();
  const base = {
    englishTest: null as StudentProfile["eligibility"]["englishTest"],
    ieltsOverall: null as number | null,
    ieltsListening: null as number | null,
    ieltsReading: null as number | null,
    ieltsWriting: null as number | null,
    ieltsSpeaking: null as number | null,
    toeflOverall: null as number | null,
  };
  if (!combined) return base;
  // Stated as not taken yet: a target score in the same sentence ("还没考，目标7分") is not a result.
  if (NOT_TAKEN_RE.test(combined)) {
    return { ...base, englishTest: "未考" };
  }

  // Dates are not scores ("2027年考", "9月出分"), and a target is not the current score.
  const text = combined
    .replace(/\b20[2-3]\d\s*年?\s*(?:\d{1,2}\s*月)?/g, " ")
    .replace(/\b\d{1,2}\s*月(?:份|底|初|中|考|出分)?/g, " ")
    .replace(TARGET_CLAUSE_RE, " ");

  if (/托福|TOEFL/i.test(text)) {
    const tm = text.match(/(\d{2,3})/);
    const score = tm ? parseInt(tm[1], 10) : null;
    return {
      ...base,
      englishTest: "TOEFL",
      toeflOverall: score !== null && score >= 60 && score <= 120 ? score : null,
    };
  }

  if (/雅思|IELTS/i.test(text)) {
    base.englishTest = "IELTS";
    // The score right after the keyword, or else the first standalone one ("雅思之前没考好，二战 7.5").
    const overallMatch =
      text.match(/(?:雅思|IELTS)\D{0,8}(\d(?:\.5|\.0)?)/i) ??
      text.match(/(?<![\d.])([4-9](?:\.5|\.0)?)(?![\d.])/);
    const overall = overallMatch ? parseFloat(overallMatch[1]) : null;
    if (overall !== null && overall >= 4 && overall <= 9) {
      base.ieltsOverall = overall;
    }

    // Parse per-skill scores like L6.5 R7 W6 S6 or 听力6.5 阅读7.0 写作6 口语6
    const l = text.match(/(?:\bL|听力)\s*[:：]?\s*(\d(?:\.5|\.0)?)/i);
    const r = text.match(/(?:\bR|阅读)\s*[:：]?\s*(\d(?:\.5|\.0)?)/i);
    const w = text.match(/(?:\bW|写作)\s*[:：]?\s*(\d(?:\.5|\.0)?)/i);
    const s = text.match(/(?:\bS|口语)\s*[:：]?\s*(\d(?:\.5|\.0)?)/i);
    if (l) base.ieltsListening = parseFloat(l[1]);
    if (r) base.ieltsReading = parseFloat(r[1]);
    if (w) base.ieltsWriting = parseFloat(w[1]);
    if (s) base.ieltsSpeaking = parseFloat(s[1]);

    // Parse uniform subscore wording like "小分6.0" / "单项不低于6.5" / "6.5(6.0)"
    const subMatch = text.match(
      /(?:小分|单项|最低)\D{0,6}(\d(?:\.5|\.0)?)|[（(]\s*(\d(?:\.5|\.0)?)\s*[）)]/
    );
    const uniformSub = subMatch ? parseFloat(subMatch[1] ?? subMatch[2]) : null;
    if (uniformSub !== null && uniformSub >= 4 && uniformSub <= 9) {
      if (base.ieltsListening === null) base.ieltsListening = uniformSub;
      if (base.ieltsReading === null) base.ieltsReading = uniformSub;
      if (base.ieltsWriting === null) base.ieltsWriting = uniformSub;
      if (base.ieltsSpeaking === null) base.ieltsSpeaking = uniformSub;
    }
    return base;
  }

  // A bare score or band ("7.0+", "6.5") is what the sandbox lever bridge writes into the slot.
  const bare = text.match(/^\s*(\d(?:\.\d)?)\s*\+?\s*$/);
  if (bare) {
    const score = parseFloat(bare[1]);
    if (score >= 4 && score <= 9) return { ...base, englishTest: "IELTS", ieltsOverall: score };
  }

  return base;
}

function parseDurationMonths(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:个?月|months?|\bm\b)/i);
  if (m) {
    const val = Math.round(parseFloat(m[1]));
    return val > 0 && val <= 36 ? val : null;
  }
  if (/半年/.test(text)) return 6;
  if (/一年/.test(text)) return 12;
  if (/暑期/.test(text)) return 2;
  return null;
}

export function parseInternships(raw: string): InternshipItem[] {
  const text = raw.trim();
  if (!text || /^(?:暂时没有|没有|无|暂无|跳过)$/.test(text)) return [];

  // Split multi-entry strings on semicolons, newlines, enumeration commas, or numbered markers.
  const parts = text
    .split(/[；;\n]+|\s+\d+[.、)\]]\s*|(?<=[^\d])、/)
    .map((x) => x.replace(/^\d+[.、)\]]\s*/, "").trim())
    .filter((x) => x.length >= 2 && !/^(?:没有|无|暂无)$/.test(x));

  const items = (parts.length > 0 ? parts : [text]).slice(0, 6);
  return items.map((item) => ({
    org: item.slice(0, 28),
    role: "实习经历",
    durationMonths: parseDurationMonths(item),
    highlight: item,
    quality: /头部|券商|投行|咨询|MBB|四大|中金|中信|高盛|摩根|麦肯锡|BCG|贝恩/i.test(item)
      ? "头部机构"
      : /知名|外企|互联网|银行|基金|PE|VC/i.test(item)
        ? "知名企业"
        : "常规实习",
  }));
}

/**
 * Budget ceiling in 万元. A range contributes its upper bound ("50-80万" → 80), which is what
 * /api/agent/diagnose and the sandbox budget lever both use.
 */
export function parseBudgetWan(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  // Calendar years are not budgets ("2027入学，预算 60 万").
  const cleaned = text.replace(/\b20[2-3]\d\b/g, " ");

  // A lone lower bound ("30万以上/起步") is not a ceiling — with no
  // explicit upper limit there is nothing to record (#48 评审).
  if (/(?:以上|起步)(?!.*(?:以内|以下|之内))/.test(cleaned) && !/(?:[-–—~～至到])/.test(cleaned)) {
    return null;
  }

  const range = cleaned.match(/(\d{1,3}(?:\.\d+)?)\s*万?\s*(?:[-–—~～至到])\s*(\d{1,3}(?:\.\d+)?)/);
  if (range) return Number(range[2]);
  const single = cleaned.match(/(?<![\d.])(\d{1,3}(?:\.\d+)?)(?![\d.])\s*万?/);
  if (single) return Number(single[1]);
  // "不限" only means unlimited when no figure is given at all.
  return null;
}

export function slotsToStudentProfile(
  slots: Partial<Record<SlotKey, string>>,
  base?: StudentProfile
): StudentProfile {
  const p: StudentProfile = base
    ? {
        ...base,
        updatedAt: new Date().toISOString(),
        eligibility: { ...base.eligibility },
        competitiveness: { ...base.competitiveness },
        preferences: { ...base.preferences },
      }
    : createEmptyProfile();
  if (!base) p.confirmed = true;

  if (slots.school) p.eligibility.undergradSchool = slots.school;
  if (slots.major) p.eligibility.major = slots.major;

  if (slots.gpa) {
    const { gpa, gpaScale } = parseGpa(slots.gpa, slots.gpa_scale ?? "");
    if (gpa !== null) {
      p.competitiveness.gpaRange = null;
      p.competitiveness.gpa = gpa;
      p.competitiveness.gpaScale = gpaScale;
    }
  }

  if (slots.language || slots.language_score) {
    const lang = parseLanguage(slots.language ?? "", slots.language_score ?? "");
    if (lang.englishTest) p.eligibility.englishTest = lang.englishTest;
    if (lang.ieltsOverall !== null) {
      p.eligibility.ieltsOverall = lang.ieltsOverall;
      p.eligibility.ieltsOverallRange = null;
    }
    if (lang.ieltsListening !== null) p.eligibility.ieltsListening = lang.ieltsListening;
    if (lang.ieltsReading !== null) p.eligibility.ieltsReading = lang.ieltsReading;
    if (lang.ieltsWriting !== null) p.eligibility.ieltsWriting = lang.ieltsWriting;
    if (lang.ieltsSpeaking !== null) p.eligibility.ieltsSpeaking = lang.ieltsSpeaking;
    if (lang.toeflOverall !== null) p.eligibility.toeflOverall = lang.toeflOverall;
  }

  const testStr = slots.gmat_gre ?? "";
  const gm = testStr.match(/(\d{3})/);
  if (/GMAT/i.test(testStr) && gm) {
    p.eligibility.standardizedTest = "GMAT";
    p.eligibility.gmatScore = parseInt(gm[1], 10);
  } else if (/GRE/i.test(testStr) && gm) {
    p.eligibility.standardizedTest = "GRE";
    p.eligibility.greScore = parseInt(gm[1], 10);
  }

  if (slots.courses && !/没修|暂无/.test(slots.courses)) {
    p.eligibility.prerequisites = slots.courses
      .split(/[、,，/+\s]+/)
      .map((x) => x.trim())
      .filter((x) => x.length >= 1)
      .slice(0, 10);
  }

  if (slots.internships) {
    const parsedInternships = parseInternships(slots.internships);
    if (parsedInternships.length > 0) {
      p.competitiveness.internships = parsedInternships;
    }
  }

  if (slots.research && !/暂时没有|没有|无/.test(slots.research)) {
    p.competitiveness.research = [slots.research];
  }
  if (slots.awards && !/没有|无|跳过/.test(slots.awards)) {
    p.competitiveness.competitions = [slots.awards];
  }
  if (slots.overseas && !/没有|无/.test(slots.overseas)) {
    p.competitiveness.overseasExperience = slots.overseas;
  }

  if (slots.regions_pref) {
    const regs = preferenceRegions(slots.regions_pref);
    if (regs.length > 0) p.preferences.targetRegions = regs;
  }

  if (slots.budget) {
    const b = /以上|灵活|不限/.test(slots.budget) ? 999 : parseBudgetWan(slots.budget);
    if (b !== null) p.preferences.budgetMaxWan = b === 999 ? null : b;
  }

  if (slots.budget_scope) {
    if (/不含|仅学费|只算学费|只学费/.test(slots.budget_scope)) p.preferences.budgetIncludeLiving = false;
    else if (/含生活|含总|总预算|总计/.test(slots.budget_scope)) p.preferences.budgetIncludeLiving = true;
  }
  if (/一年/.test(slots.duration ?? "")) p.preferences.preferredDurationMaxMonths = 15;
  else if (/两年/.test(slots.duration ?? "")) p.preferences.preferredDurationMaxMonths = 28;

  if (slots.target_major) p.preferences.careerDirections = [slots.target_major];
  return p;
}

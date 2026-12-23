import { createEmptyProfile } from "../client-profile";
import type { StudentProfile } from "../types";
import type { SlotKey } from "./types";

type InternshipItem = StudentProfile["competitiveness"]["internships"][number];

export function parseTargetRegions(raw: string): string[] {
  if (!raw.trim()) return [];
  // Strip "新加坡" before checking single-character "加" so it never triggers North America.
  const withoutSg = raw.replace(/新加坡/g, "");
  const regs: string[] = [];
  if (
    /北美|美国|美硕|美博|加拿大|加国|加硕/.test(withoutSg) ||
    (/(?<![拉南中])美(?![国])/.test(withoutSg) && !/拉美|南美/.test(withoutSg))
  ) {
    regs.push("北美");
  }
  if (/欧|英|法|德|荷|瑞/.test(withoutSg)) regs.push("欧洲");
  if (/港|HK/i.test(withoutSg)) regs.push("香港");
  if (/新加坡|新国立|南洋|NUS|NTU|SMU/i.test(raw)) regs.push("新加坡");
  if (/澳|悉尼|墨尔本|莫纳什|蒙纳什|昆士兰|UNSW|澳国立/i.test(withoutSg)) regs.push("澳洲");
  if (/大陆|国内|清北|中大/.test(withoutSg)) regs.push("大陆");
  return regs;
}

export function parseGpa(
  gpaText: string,
  scaleHint = ""
): { gpa: number | null; gpaScale: number | null } {
  const cleaned = gpaText.trim();
  if (!cleaned) return { gpa: null, gpaScale: null };

  // Prefer explicit inline fraction like "4.5/5", "3.7 / 4.0", "87/100".
  const fracMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*[/／]\s*(4(?:\.0)?|4\.3|5(?:\.0)?|100)/);
  if (fracMatch) {
    const val = parseFloat(fracMatch[1]);
    const scale = parseFloat(fracMatch[2]);
    if (!Number.isNaN(val) && !Number.isNaN(scale)) {
      return { gpa: val, gpaScale: scale === 4.3 ? 4 : scale };
    }
  }

  const numMatch = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return { gpa: null, gpaScale: null };
  const val = parseFloat(numMatch[1]);
  if (Number.isNaN(val)) return { gpa: null, gpaScale: null };

  const hint = `${cleaned} ${scaleHint}`;
  if (/100|百分|分制/.test(hint) || val > 5) {
    return { gpa: val, gpaScale: 100 };
  }
  if (/5\s*分|5\.0|五分/.test(hint) || val > 4.3) {
    return { gpa: val, gpaScale: 5 };
  }
  return { gpa: val, gpaScale: 4 };
}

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
  if (/还没考|未考|没考/.test(combined)) {
    return { ...base, englishTest: "未考" };
  }

  if (/托福|TOEFL/i.test(combined)) {
    const tm = combined.match(/(\d{2,3})/);
    const score = tm ? parseInt(tm[1], 10) : null;
    return {
      ...base,
      englishTest: "TOEFL",
      toeflOverall: score !== null && score >= 60 && score <= 120 ? score : null,
    };
  }

  if (/雅思|IELTS/i.test(combined)) {
    base.englishTest = "IELTS";
    const overallMatch = combined.match(/(?:雅思|IELTS)\D{0,8}(\d(?:\.5|\.0)?)/i);
    const overall = overallMatch ? parseFloat(overallMatch[1]) : null;
    if (overall !== null && overall >= 4 && overall <= 9) {
      base.ieltsOverall = overall;
    }

    // Parse per-skill scores like L6.5 R7 W6 S6 or 听力6.5 阅读7.0 写作6 口语6
    const l = combined.match(/(?:\bL|听力)\s*[:：]?\s*(\d(?:\.5|\.0)?)/i);
    const r = combined.match(/(?:\bR|阅读)\s*[:：]?\s*(\d(?:\.5|\.0)?)/i);
    const w = combined.match(/(?:\bW|写作)\s*[:：]?\s*(\d(?:\.5|\.0)?)/i);
    const s = combined.match(/(?:\bS|口语)\s*[:：]?\s*(\d(?:\.5|\.0)?)/i);
    if (l) base.ieltsListening = parseFloat(l[1]);
    if (r) base.ieltsReading = parseFloat(r[1]);
    if (w) base.ieltsWriting = parseFloat(w[1]);
    if (s) base.ieltsSpeaking = parseFloat(s[1]);

    // Parse uniform subscore wording like "小分6.0" / "单项不低于6.5" / "6.5(6.0)"
    const subMatch = combined.match(
      /(?:小分|单项|最低)\D{0,6}(\d(?:\.5|\.0)?)|[（(]\s*(\d(?:\.5|\.0)?)\s*[）)]/
    );
    const uniformSub = subMatch ? parseFloat(subMatch[1] ?? subMatch[2]) : null;
    if (uniformSub !== null && uniformSub >= 4 && uniformSub <= 9) {
      if (base.ieltsListening === null) base.ieltsListening = uniformSub;
      if (base.ieltsReading === null) base.ieltsReading = uniformSub;
      if (base.ieltsWriting === null) base.ieltsWriting = uniformSub;
      if (base.ieltsSpeaking === null) base.ieltsSpeaking = uniformSub;
    }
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

export function parseBudgetWan(raw: string): number | null {
  if (!raw.trim()) return null;
  if (/30\s*万以内|30万内/.test(raw)) return 30;
  if (/30[–—-]50/.test(raw)) return 50;
  if (/50[–—-]80/.test(raw)) return 80;
  if (/不限/.test(raw)) return null;
  const bm = raw.match(/(\d{2,3})/);
  return bm ? parseInt(bm[1], 10) : null;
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
      p.competitiveness.gpa = gpa;
      p.competitiveness.gpaScale = gpaScale;
    }
  }

  if (slots.language || slots.language_score) {
    const lang = parseLanguage(slots.language ?? "", slots.language_score ?? "");
    if (lang.englishTest) p.eligibility.englishTest = lang.englishTest;
    if (lang.ieltsOverall !== null) p.eligibility.ieltsOverall = lang.ieltsOverall;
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
    const regs = parseTargetRegions(slots.regions_pref);
    if (regs.length > 0) p.preferences.targetRegions = regs;
  }

  if (slots.budget) {
    const b = parseBudgetWan(slots.budget);
    if (b !== null) p.preferences.budgetMaxWan = b;
  }

  if (/一年/.test(slots.duration ?? "")) p.preferences.preferredDurationMaxMonths = 15;
  else if (/两年/.test(slots.duration ?? "")) p.preferences.preferredDurationMaxMonths = 28;

  if (slots.target_major) p.preferences.careerDirections = [slots.target_major];
  return p;
}

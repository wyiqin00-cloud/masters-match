import type { StudentProfile } from "./types";

function examResult(text: string, exam: RegExp, low: number, high: number): number | null {
  for (const clause of text.split(/[，,；;。\n]/)) {
    const clean = clause.replace(/[（(]?\s*(?:19|20)\d{2}(?:[.年/-]\s*\d{1,2}月?)?\s*[）)]?/g, " ");
    const match = clean.match(exam);
    if (!match) continue;
    const before = clean.slice(0, match.index);
    if (/(?:计划|报考|备考|准备考|未考|预计|目标|待出分|未出分|打算)[^，。；\d]{0,12}$/.test(before)) continue;
    const token = clean.slice(match.index! + match[0].length)
      .match(/^\s*(?:总分|成绩|得分|分数)?\s*[:：为]?\s*(\d+(?:\.\d+)?)(?![\d.]|\s*[月年日])/);
    if (!token) continue;
    const suffix = clean.slice(match.index! + match[0].length + token[0].length);
    if (/^\s*分?\s*(?:就?是|算作?|作为)?\s*(?:目标|理想分?数?|期望)/.test(suffix)) continue;
    const value = Number(token[1]);
    if (value >= low && value <= high && Number.isInteger(value * (high === 9 ? 2 : 1))) return value;
  }
  return null;
}

export function fallbackRegexExtract(text: string): StudentProfile {
  const ielts = examResult(text, /IELTS|雅思/i, 1, 9);
  const toefl = examResult(text, /TOEFL|托福/i, 1, 120);
  const gre = examResult(text, /\bGRE(?![a-z])/i, 260, 340);
  const gmat = examResult(text, /\bGMAT(?![a-z])/i, 200, 805);
  const gpaMatch = text.match(/(?:GPA|绩点|均分)\s*[:：]?\s*(\d+(?:\.\d+)?)(?:\s*[/／]\s*(\d+(?:\.\d+)?))?/i);
  const scale = gpaMatch?.[2] ? Number(gpaMatch[2]) : null;
  const score = gpaMatch ? Number(gpaMatch[1]) : null;
  const valid = score !== null && score > 0 && score <= (scale ?? 100);

  const prereqCandidates = ["微积分", "线性代数", "概率论", "统计学", "计量经济学", "Python", "SQL", "R语言", "会计学", "公司金融"];
  // Keep coordinated lists together so “未修 A、B 和 C” negates the entire list.
  const confirmed = text.split(/[，,；;。\n]|(?:但是|但|然而|而(?=未|没|不))/)
    .filter(part => !/未(?:曾)?(?:修|学|掌握|接触)|没(?:有)?(?:修|学|掌握|接触)|不会|不熟悉|不掌握|计划学习|打算学/.test(part))
    .join(" ").toLowerCase();
  const prereqs = prereqCandidates.filter(k => confirmed.includes(k.toLowerCase()));

  return {
    confirmed: false,
    updatedAt: new Date().toISOString(),
    eligibility: {
      undergradSchool: text.includes("中山大学") ? "中山大学" : null,
      major: null,
      rankScope: null,
      rankPercent: null,
      baoyanStatus: null,
      englishTest: ielts != null ? "IELTS" : toefl != null ? "TOEFL" : null,
      ieltsOverall: ielts,
      ieltsListening: null,
      ieltsReading: null,
      ieltsWriting: null,
      ieltsSpeaking: null,
      toeflReading: null, toeflListening: null, toeflWriting: null, toeflSpeaking: null,
      greVerbal: null,
      toeflOverall: toefl,
      cet6Score: null,
      standardizedTest: gmat != null ? "GMAT" : gre != null ? "GRE" : null,
      gmatScore: gmat,
      greScore: gre,
      greQuant: null,
      prerequisites: prereqs,
    },
    competitiveness: {
      gpa: valid ? score : null,
      gpaScale: valid ? scale : null,
      internships: [],
      research: [],
      competitions: [],
      overseasExperience: null,
    },
    preferences: {
      careerDirections: [],
      targetRegions: [],
      budgetMaxWan: null,
      preferredDurationMaxMonths: null,
      degreePreference: null,
    },
    extractionMeta: {
      sourceType: "resume_text",
      provider: "local-regex",
      extractedAt: new Date().toISOString(),
      snippets: {},
      unknownFields: ["本科专业", "排名口径", "推免状态", "雅思/托福单项", "实习经历明细"],
    },
  };
}

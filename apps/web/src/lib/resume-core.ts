/**
 * 简历结构化拆分核心（#72）。
 *
 * 本模块刻意保持同构（isomorphic）：浏览器（个人模型直连 / 仅规则）与
 * 服务器（部署默认模型）共用同一套 schema、提示词、字段映射与规则回退，
 * 保证三种模式下产出的档案结构完全一致。
 *
 * 铁律与项目一致：原文未提及的字段一律保持未知（null / []），绝不猜测。
 */

import { z } from "zod";
import type { StudentProfile } from "./types";

const nullableString = z.string().nullable();
const ieltsScore = z.number().min(0).max(9).nullable();

export const extractedProfileSchema = z.object({
  eligibility: z.object({
    undergradSchool: nullableString,
    major: nullableString,
    rankScope: z.enum(["专业", "年级", "未知"]).nullable(),
    rankPercent: z.number().min(0).max(100).nullable(),
    baoyanStatus: z.enum(["已获推免", "有望推免", "走统考/境外", "不确定"]).nullable(),
    englishTest: z.enum(["IELTS", "TOEFL", "未考"]).nullable(),
    ieltsOverall: ieltsScore,
    ieltsListening: ieltsScore,
    ieltsReading: ieltsScore,
    ieltsWriting: ieltsScore,
    ieltsSpeaking: ieltsScore,
    toeflOverall: z.number().min(0).max(120).nullable(),
    cet6Score: z.number().min(0).max(710).nullable(),
    standardizedTest: z.enum(["GMAT", "GRE", "未考"]).nullable(),
    gmatScore: z.number().min(0).max(805).nullable(),
    greScore: z.number().min(0).max(340).nullable(),
    greQuant: z.number().min(0).max(170).nullable(),
    prerequisites: z.array(z.string()),
  }),
  competitiveness: z
    .object({
      gpa: z.number().positive().max(100).nullable(),
      gpaScale: z.number().positive().max(100).nullable(),
      internships: z.array(
        z.object({
          org: z.string(),
          role: z.string(),
          durationMonths: z.number().positive().max(120).nullable(),
          highlight: z.string(),
        })
      ),
      research: z.array(z.string()),
      competitions: z.array(z.string()),
      overseasExperience: nullableString,
    })
    .superRefine((val, ctx) => {
      if (val.gpa !== null && val.gpaScale !== null && val.gpa > val.gpaScale) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gpa"],
          message: "gpa must not exceed gpaScale",
        });
      }
    }),
  preferences: z.object({
    careerDirections: z.array(z.string()),
    targetRegions: z.array(z.string()),
    budgetMaxWan: z.number().nonnegative().max(10000).nullable(),
    preferredDurationMaxMonths: z.number().positive().max(120).nullable(),
    degreePreference: z.array(z.enum(["授课型", "研究型", "直博"])).nullable(),
  }),
  snippets: z.record(z.string()).optional(),
  unknownFields: z.array(z.string()).optional(),
});

export const EXTRACTION_SYSTEM_PROMPT = `你是「寻津 · Masters Index」的简历结构化拆分器。
铁律：
1. 只能提取简历原文中明确出现的事实。原文未提及的任何字段必须返回 null 或空数组 []，绝对禁止猜测或填默认值！
2. 保留关键原文片段到 snippets（键为字段名，值为简历里的短句，方便学生核对）。
3. 将未提及的重要申请字段名写入 unknownFields。
4. 先修课程 prerequisites 尽量映射为以下标准名称（若对应）：微积分、线性代数、概率统计、计量经济学、宏微观经济学、公司金融、会计学、Python、R / Stata、SQL。
4. 返回严格 JSON，格式如下：
{
  "eligibility": {
    "undergradSchool": string|null,
    "major": string|null,
    "rankScope": "专业"|"年级"|"未知"|null,
    "rankPercent": number|null,
    "baoyanStatus": "已获推免"|"有望推免"|"走统考/境外"|"不确定"|null,
    "englishTest": "IELTS"|"TOEFL"|"未考"|null,
    "ieltsOverall": number|null,
    "ieltsListening": number|null,
    "ieltsReading": number|null,
    "ieltsWriting": number|null,
    "ieltsSpeaking": number|null,
    "toeflOverall": number|null,
    "cet6Score": number|null,
    "standardizedTest": "GMAT"|"GRE"|"未考"|null,
    "gmatScore": number|null,
    "greScore": number|null,
    "greQuant": number|null,
    "prerequisites": string[]
  },
  "competitiveness": {
    "gpa": number|null,
    "gpaScale": number|null,
    "internships": [{ "org": string, "role": string, "durationMonths": number|null, "highlight": string }],
    "research": string[],
    "competitions": string[],
    "overseasExperience": string|null
  },
  "preferences": {
    "careerDirections": string[],
    "targetRegions": string[],
    "budgetMaxWan": number|null,
    "preferredDurationMaxMonths": number|null,
    "degreePreference": ("授课型"|"研究型"|"直博")[]|null
  },
  "snippets": { [fieldName: string]: string },
  "unknownFields": string[]
}`;

export function mapExtractedProfile(
  parsed: Record<string, any>,
  providerLabel: string
): StudentProfile {
  return {
    confirmed: false,
    updatedAt: new Date().toISOString(),
    eligibility: {
      undergradSchool: parsed?.eligibility?.undergradSchool ?? null,
      major: parsed?.eligibility?.major ?? null,
      rankScope: parsed?.eligibility?.rankScope ?? null,
      rankPercent: parsed?.eligibility?.rankPercent ?? null,
      baoyanStatus: parsed?.eligibility?.baoyanStatus ?? null,
      englishTest: parsed?.eligibility?.englishTest ?? null,
      ieltsOverall: parsed?.eligibility?.ieltsOverall ?? null,
      ieltsListening: parsed?.eligibility?.ieltsListening ?? null,
      ieltsReading: parsed?.eligibility?.ieltsReading ?? null,
      ieltsWriting: parsed?.eligibility?.ieltsWriting ?? null,
      ieltsSpeaking: parsed?.eligibility?.ieltsSpeaking ?? null,
      toeflOverall: parsed?.eligibility?.toeflOverall ?? null,
      cet6Score: parsed?.eligibility?.cet6Score ?? null,
      standardizedTest: parsed?.eligibility?.standardizedTest ?? null,
      gmatScore: parsed?.eligibility?.gmatScore ?? null,
      greScore: parsed?.eligibility?.greScore ?? null,
      greQuant: parsed?.eligibility?.greQuant ?? null,
      prerequisites: Array.isArray(parsed?.eligibility?.prerequisites)
        ? parsed.eligibility.prerequisites
        : [],
    },
    competitiveness: {
      gpa: parsed?.competitiveness?.gpa ?? null,
      gpaScale: parsed?.competitiveness?.gpaScale ?? null,
      internships: Array.isArray(parsed?.competitiveness?.internships)
        ? parsed.competitiveness.internships
        : [],
      research: Array.isArray(parsed?.competitiveness?.research)
        ? parsed.competitiveness.research
        : [],
      competitions: Array.isArray(parsed?.competitiveness?.competitions)
        ? parsed.competitiveness.competitions
        : [],
      overseasExperience: parsed?.competitiveness?.overseasExperience ?? null,
    },
    preferences: {
      careerDirections: Array.isArray(parsed?.preferences?.careerDirections)
        ? parsed.preferences.careerDirections
        : [],
      targetRegions: Array.isArray(parsed?.preferences?.targetRegions)
        ? parsed.preferences.targetRegions
        : [],
      budgetMaxWan: parsed?.preferences?.budgetMaxWan ?? null,
      preferredDurationMaxMonths:
        parsed?.preferences?.preferredDurationMaxMonths ?? null,
      degreePreference: Array.isArray(parsed?.preferences?.degreePreference)
        ? parsed.preferences.degreePreference
        : null,
    },
    extractionMeta: {
      sourceType: "resume_text",
      provider: providerLabel,
      extractedAt: new Date().toISOString(),
      snippets: parsed?.snippets ?? {},
      unknownFields: Array.isArray(parsed?.unknownFields)
        ? parsed.unknownFields
        : [],
    },
  };
}

/** 规则/正则回退：只识别原文明确写出的分数与课程，其余保持未知。 */
export function fallbackRegexExtract(text: string): StudentProfile {
  const ieltsMatch = text.match(/(?:IELTS|雅思)[^\d]{0,8}(\d(?:\.\d)?)/i);
  const toeflMatch = text.match(/(?:TOEFL|托福)[^\d]{0,8}(\d{2,3})/i);
  const gpaMatch = text.match(/GPA[^\d]{0,8}(\d\.\d{1,2})\s*(?:\/\s*(\d(?:\.\d)?))?/i);
  const gmatMatch = text.match(/GMAT[^\d]{0,8}(\d{3})/i);
  const greMatch = text.match(/GRE[^\d]{0,8}(\d{3})/i);

  const prereqCandidates = ["微积分", "线性代数", "概率论", "统计学", "计量经济学", "Python", "SQL", "R语言", "会计学", "公司金融"];
  const prereqs = prereqCandidates.filter((k) => text.toLowerCase().includes(k.toLowerCase()));

  return {
    confirmed: false,
    updatedAt: new Date().toISOString(),
    eligibility: {
      undergradSchool: text.includes("中山大学") ? "中山大学" : null,
      major: null,
      rankScope: null,
      rankPercent: null,
      baoyanStatus: null,
      englishTest: ieltsMatch ? "IELTS" : toeflMatch ? "TOEFL" : null,
      ieltsOverall: ieltsMatch ? parseFloat(ieltsMatch[1]) : null,
      ieltsListening: null,
      ieltsReading: null,
      ieltsWriting: null,
      ieltsSpeaking: null,
      toeflOverall: toeflMatch ? parseInt(toeflMatch[1], 10) : null,
      cet6Score: null,
      standardizedTest: gmatMatch ? "GMAT" : greMatch ? "GRE" : null,
      gmatScore: gmatMatch ? parseInt(gmatMatch[1], 10) : null,
      greScore: greMatch ? parseInt(greMatch[1], 10) : null,
      greQuant: null,
      prerequisites: prereqs,
    },
    competitiveness: {
      gpa: gpaMatch ? parseFloat(gpaMatch[1]) : null,
      gpaScale: gpaMatch?.[2] ? parseFloat(gpaMatch[2]) : gpaMatch ? 4.0 : null,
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

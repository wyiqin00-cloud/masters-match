import { z } from "zod";
import {
  classifyAIError,
  generateAIObject,
  generateAIObjectWith,
  isAIConfigured,
  type AIConfig,
} from "./ai";
import type {
  CanonicalProgram,
  DecisionSignals,
  DiagnosticBullet,
  GateCheckItem,
  StudentProfile,
} from "./types";

const nullableString = z.string().nullable();
const ieltsScore = z.number().min(0).max(9).nullable();

const extractedProfileSchema = z.object({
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

const explanationBulletSchema = z
  .object({
    title: z.string().trim().min(1),
    detail: z.string().trim().min(1),
    studentFact: z.string().trim().min(1),
    projectBasis: z.string().trim().min(1),
  })
  .passthrough();

const explainerSchema = z.object({
  summaryReason: z.string().trim().min(1),
  strengths: z.array(explanationBulletSchema),
  optionalUpgrades: z.array(explanationBulletSchema),
});

/**
 * Extract structured 3-layer StudentProfile from raw resume text.
 * Never invents missing facts: unmentioned fields MUST be null.
 *
 * When a BYOK config is supplied (#63) it is used for this call only and
 * its failure is thrown — never silently downgraded to the deployment
 * model or the local regex path.
 */
export async function extractProfileFromText(
  rawText: string,
  options?: { useRemoteAI?: boolean; byok?: AIConfig }
): Promise<{
  profile: StudentProfile;
  provider: string;
}> {
  const cleaned = rawText.trim().slice(0, 12000);
  if (options?.useRemoteAI === false || (!options?.byok && !isAIConfigured())) {
    return { profile: fallbackRegexExtract(cleaned), provider: "local-regex" };
  }

  const run = async () => {
    const common = {
      schema: extractedProfileSchema,
      system: `你是「寻津 · Masters Index」的简历结构化拆分器。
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
    "toeflReading": number|null,
    "toeflListening": number|null,
    "toeflWriting": number|null,
    "toeflSpeaking": number|null,
    "cet6Score": number|null,
    "standardizedTest": "GMAT"|"GRE"|"未考"|null,
    "gmatScore": number|null,
    "greScore": number|null,
    "greQuant": number|null,
    "greVerbal": number|null,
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
}`,
      prompt: cleaned,
      temperature: 0,
      timeoutMs: 20000,
    };
    return options?.byok
      ? generateAIObjectWith(options.byok, common)
      : generateAIObject(common);
  };

  try {
    const { object, provider, model } = await run();
    const validated = extractedProfileSchema.parse(object);
    const parsed = validated as unknown as Record<string, any>;
    const providerLabel = `${provider} (${model})`;
    return { profile: mapExtractedProfile(parsed, providerLabel), provider: providerLabel };
  } catch (err) {
    if (options?.byok) {
      // BYOK failures must not silently downgrade (#63): surface the error
      // so the user can fix their config or switch modes deliberately.
      throw err;
    }
    console.warn("[LLM Extractor] falling back to local regex:", err);
    return { profile: fallbackRegexExtract(cleaned), provider: "local-regex" };
  }
}

function mapExtractedProfile(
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
      toeflReading: parsed?.eligibility?.toeflReading ?? null,
      toeflListening: parsed?.eligibility?.toeflListening ?? null,
      toeflWriting: parsed?.eligibility?.toeflWriting ?? null,
      toeflSpeaking: parsed?.eligibility?.toeflSpeaking ?? null,
      toeflScale: parsed?.eligibility?.toeflScale === "new" ? "new" : "legacy",
      cet6Score: parsed?.eligibility?.cet6Score ?? null,
      standardizedTest: parsed?.eligibility?.standardizedTest ?? null,
      gmatScore: parsed?.eligibility?.gmatScore ?? null,
      greScore: parsed?.eligibility?.greScore ?? null,
      greQuant: parsed?.eligibility?.greQuant ?? null,
      greVerbal: parsed?.eligibility?.greVerbal ?? null,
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

/**
 * System Two Explainer: turns deterministic rule gates + System One signals
 * into crisp, evidence-cited strengths & optional upgrades.
 * NEVER fabricates acceptance rates or unverified preferences.
 */
export async function generateStructuredExplanation(
  program: CanonicalProgram,
  profile: StudentProfile,
  gates: GateCheckItem[],
  signals: DecisionSignals,
  options?: { useRemoteAI?: boolean; byok?: AIConfig }
): Promise<{
  strengths: DiagnosticBullet[];
  optionalUpgrades: DiagnosticBullet[];
  summaryReason: string;
  used: "deepseek" | "openai-compatible" | "template";
  model?: string | null;
  /** Set when a personal (BYOK) model call failed — never a silent downgrade. */
  byokError?: string;
}> {
  const sids = program.provenance.sourceIds.slice(0, 3);
  const templateFallback = buildTemplateExplanation(program, profile, gates, signals);

  const byok = options?.byok ?? null;
  if (options?.useRemoteAI === false || (!byok && !isAIConfigured())) {
    return { ...templateFallback, used: "template", model: null };
  }

  try {
    const explainCommon = {
      schema: explainerSchema,
      system: `你是「寻津 · Masters Index」的匹配诊断撰写器（System Two 解释层）。
铁律：
1. 严禁输出任何“录取率/上岸概率”预测。
2. 严禁把项目未公开的偏好写成“招生方会优先录取”。
3. 严禁把学生未填（null）的信息算作短板。
4. 语言克制、文雅、精准，像一位顶级商学院申请顾问的批注。
5. 只返回严格 JSON：
{
  "summaryReason": "不超过60字的总体判断摘要",
  "strengths": [
    { "title": "短标题", "detail": "具体联系学生经历与项目培养内容", "studentFact": "学生事实", "projectBasis": "项目依据" }
  ],
  "optionalUpgrades": [
    { "title": "短标题", "detail": "说明改善哪个维度，避免把偏好写成门槛", "studentFact": "当前情况", "projectBasis": "项目参考" }
  ]
}
strengths 与 optionalUpgrades 各 1–3 条即可，无依据时宁可少写。`,
      prompt: JSON.stringify({
              program: {
                school: program.schoolNameZh || program.schoolNameEn,
                name: program.name,
                discipline: program.discipline,
                curriculum: program.curriculum.overview.slice(0, 400),
                practicum: program.curriculum.practicum.slice(0, 200),
                internshipReq: program.admissions.internship.slice(0, 180),
                researchReq: program.admissions.research.slice(0, 180),
                lingnanPrep: program.admissions.lingnanPrep.slice(0, 180),
              },
              student: {
                major: profile.eligibility.major,
                prerequisites: profile.eligibility.prerequisites,
                internships: profile.competitiveness.internships,
                research: profile.competitiveness.research,
                competitions: profile.competitiveness.competitions,
                overseas: profile.competitiveness.overseasExperience,
              },
              gateSummary: gates.map((g) => `${g.label}: ${g.status}`),
              tier: signals.tier,}),
      temperature: 0.2,
      timeoutMs: 15000,
    };
    const { object: parsed, provider, model } = byok
      ? await generateAIObjectWith(byok, explainCommon)
      : await generateAIObject(explainCommon);

    const validated = explainerSchema.parse(parsed);
    const strengths: DiagnosticBullet[] = validated.strengths.slice(0, 3).map((b) => ({
      title: b.title,
      detail: b.detail,
      studentFact: b.studentFact,
      projectBasis: b.projectBasis,
      evidenceKind: "推论" as const,
      sourceIds: sids,
    }));

    const optionalUpgrades: DiagnosticBullet[] = validated.optionalUpgrades
      .slice(0, 3)
      .map((b) => ({
        title: b.title,
        detail: b.detail,
        studentFact: b.studentFact,
        projectBasis: b.projectBasis,
        evidenceKind: "推论" as const,
        sourceIds: sids,
      }));

    if (strengths.length === 0 || optionalUpgrades.length === 0) {
      return { ...templateFallback, used: "template", model: null };
    }

    return {
      strengths,
      optionalUpgrades,
      summaryReason: validated.summaryReason,
      used: provider,
      model,
    };
  } catch (err) {
    if (byok) {
      // Report the personal-model failure instead of silently swapping in
      // the deployment model or a template (#63).
      return {
        ...templateFallback,
        used: "template",
        model: null,
        byokError: classifyAIError(err).label,
      };
    }
    console.warn("[LLM Explainer] falling back to template:", err);
    return { ...templateFallback, used: "template", model: null };
  }
}

function buildTemplateExplanation(
  program: CanonicalProgram,
  profile: StudentProfile,
  gates: GateCheckItem[],
  signals: DecisionSignals
) {
  const sids = program.provenance.sourceIds.slice(0, 3);
  const strengths: DiagnosticBullet[] = [];
  const optionalUpgrades: DiagnosticBullet[] = [];

  if (profile.competitiveness.internships.length > 0) {
    const first = profile.competitiveness.internships[0];
    strengths.push({
      title: "实习经历可支撑课程与职业叙事",
      detail: `「${first.org} · ${first.role}」可用于论证对 ${program.discipline} 训练内容的理解与实务准备。若项目未公布实习偏好，不代表招生方据此优先录取。`,
      studentFact: `${profile.competitiveness.internships.length} 段实习经历`,
      projectBasis: program.curriculum.overview.slice(0, 90) || program.admissions.internship || "项目培养内容",
      evidenceKind: "推论",
      sourceIds: sids,
    });
  }
  if (profile.competitiveness.research.length > 0) {
    strengths.push({
      title: "研究训练与论文背景",
      detail: `现有科研经历有助于支撑学术目的陈述（SOP）中的方法论与问题意识${program.kind === "doctoral" ? "，对直博项目尤为关键" : ""}。`,
      studentFact: profile.competitiveness.research.slice(0, 2).join("；"),
      projectBasis: program.admissions.research.slice(0, 90) || "项目学术/研究训练要求",
      evidenceKind: "推论",
      sourceIds: sids,
    });
  }
  if (profile.eligibility.prerequisites.length >= 2) {
    strengths.push({
      title: "先修课程基础",
      detail: `已具备 ${profile.eligibility.prerequisites.slice(0, 4).join("、")} 等基础，可与项目课程设置逐门对照。`,
      studentFact: profile.eligibility.prerequisites.join("、"),
      projectBasis: program.admissions.prerequisites.slice(0, 90) || program.admissions.lingnanPrep.slice(0, 90) || "核心量化/经管先修",
      evidenceKind: "官网",
      sourceIds: sids,
    });
  }
  if (strengths.length === 0) {
    strengths.push({
      title: "待补充经历以生成精准亮点",
      detail: "当前档案尚未录入具体实习、科研或先修课程，建议补充后重新分析。",
      studentFact: "经历字段待填",
      projectBasis: "不将未填写视为短板",
      evidenceKind: "待核",
      sourceIds: [],
    });
  }

  if (program.admissions.lingnanPrep) {
    optionalUpgrades.push({
      title: "岭院针对性先修/技能补强",
      detail: program.admissions.lingnanPrep,
      studentFact: profile.eligibility.major ?? "待核本科课程",
      projectBasis: "项目适配建议",
      evidenceKind: "推论",
      sourceIds: sids,
    });
  }
  if (program.admissions.testPolicy === "可选/可豁免" && !profile.eligibility.gmatScore && !profile.eligibility.greScore) {
    optionalUpgrades.push({
      title: "可选提交高分 GMAT / GRE",
      detail: "该项目标化非硬门槛，但若量化背景或绩点需进一步佐证，高分标化可改善竞争呈现。",
      studentFact: "暂未提交标化",
      projectBasis: program.admissions.standardizedTests.slice(0, 100),
      evidenceKind: "官网",
      sourceIds: sids,
    });
  }
  if (program.kind === "master" && optionalUpgrades.length < 2) {
    optionalUpgrades.push({
      title: "对照往届去标识化案例与官方课程页",
      detail: "建议将个人课程成绩单与核心必修课逐一映射，并在文书中体现明确的学习动机与职业衔接。",
      studentFact: profile.preferences.careerDirections.join("、") || "职业方向未填",
      projectBasis: program.curriculum.practicum.slice(0, 90) || "官网培养方案",
      evidenceKind: "推论",
      sourceIds: sids,
    });
  }

  const failedCount = gates.filter((g) => g.id !== "budget-note" && g.status === "不符合").length;
  const passedCount = gates.filter((g) => g.id !== "budget-note" && g.status === "符合").length;
  const summaryReason =
    failedCount > 0
      ? `判定为「${signals.tier}」：有 ${passedCount} 项条件满足，${failedCount} 项存在明确缺口，请优先处理「必须补足」清单。`
      : `判定为「${signals.tier}」：${signals.rationale}。具体细节与待核事项已分列如下。`;

  return { strengths, optionalUpgrades, summaryReason };
}

function fallbackRegexExtract(text: string): StudentProfile {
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
      toeflReading: null,
      toeflListening: null,
      toeflWriting: null,
      toeflSpeaking: null,
      toeflScale: "legacy",
      cet6Score: null,
      standardizedTest: gmatMatch ? "GMAT" : greMatch ? "GRE" : null,
      gmatScore: gmatMatch ? parseInt(gmatMatch[1], 10) : null,
      greScore: greMatch ? parseInt(greMatch[1], 10) : null,
      greQuant: null,
      greVerbal: null,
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

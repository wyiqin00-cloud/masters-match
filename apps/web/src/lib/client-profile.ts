import type { StudentProfile } from "./types";

export function createEmptyProfile(): StudentProfile {
  return {
    confirmed: false,
    eligibility: {
      undergradSchool: null,
      major: null,
      academicStage: null,
      rankScope: null,
      rankPercent: null,
      baoyanStatus: null,
      englishTest: null,
      ieltsOverall: null,
      ieltsListening: null,
      ieltsReading: null,
      ieltsWriting: null,
      ieltsSpeaking: null,
      toeflOverall: null,
      cet6Score: null,
      standardizedTest: null,
      gmatScore: null,
      greScore: null,
      greQuant: null,
      prerequisites: [],
    },
    competitiveness: {
      gpa: null,
      gpaScale: null,
      gpaBand: null,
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
    goals: {
      targetDegree: null,
      primaryGoal: null,
      targetDisciplines: [],
      goalNote: null,
    },
    constraints: {
      budgetWan: null,
      budgetScope: null,
      budgetStrictness: null,
      intake: null,
      excludedRegions: [],
      durationLimit: null,
    },
    negotiablePreferences: {
      priorityFocus: null,
      preferenceSignals: [],
    },
    fieldStatus: {},
    pendingConfirmations: [],
  };
}

/**
 * Safely migrate older saved profiles into the unified 5-category StudentProfile.
 * Never invents values or marks unconfirmed demo fields as confirmed.
 */
export function normalizeStudentProfile(raw: unknown): StudentProfile {
  const base = createEmptyProfile();
  if (!raw || typeof raw !== "object") return base;
  const src = raw as Partial<StudentProfile>;

  const merged: StudentProfile = {
    ...base,
    ...src,
    eligibility: {
      ...base.eligibility,
      ...(src.eligibility ?? {}),
      prerequisites: Array.isArray(src.eligibility?.prerequisites)
        ? src.eligibility.prerequisites
        : [],
    },
    competitiveness: {
      ...base.competitiveness,
      ...(src.competitiveness ?? {}),
      internships: Array.isArray(src.competitiveness?.internships)
        ? src.competitiveness.internships
        : [],
      research: Array.isArray(src.competitiveness?.research)
        ? src.competitiveness.research
        : [],
      competitions: Array.isArray(src.competitiveness?.competitions)
        ? src.competitiveness.competitions
        : [],
    },
    preferences: {
      ...base.preferences,
      ...(src.preferences ?? {}),
      careerDirections: Array.isArray(src.preferences?.careerDirections)
        ? src.preferences.careerDirections
        : [],
      targetRegions: Array.isArray(src.preferences?.targetRegions)
        ? src.preferences.targetRegions
        : [],
    },
    goals: {
      ...base.goals!,
      ...(src.goals ?? {}),
      targetDisciplines: Array.isArray(src.goals?.targetDisciplines)
        ? src.goals.targetDisciplines
        : [],
    },
    constraints: {
      ...base.constraints!,
      ...(src.constraints ?? {}),
      budgetWan:
        src.constraints?.budgetWan ?? src.preferences?.budgetMaxWan ?? null,
      excludedRegions: Array.isArray(src.constraints?.excludedRegions)
        ? src.constraints.excludedRegions
        : [],
    },
    negotiablePreferences: {
      ...base.negotiablePreferences!,
      ...(src.negotiablePreferences ?? {}),
      preferenceSignals: Array.isArray(
        src.negotiablePreferences?.preferenceSignals
      )
        ? src.negotiablePreferences.preferenceSignals
        : [],
    },
    fieldStatus: {
      ...(src.fieldStatus ?? {}),
    },
    pendingConfirmations: Array.isArray(src.pendingConfirmations)
      ? src.pendingConfirmations
      : [],
  };

  return merged;
}

/** Realistic Lingnan University demo profile for quick exploration */
export function createDemoLingnanProfile(): StudentProfile {
  return {
    confirmed: true,
    updatedAt: new Date().toISOString(),
    eligibility: {
      undergradSchool: "中山大学（岭南学院）",
      major: "经济学 / 金融学",
      rankScope: "专业",
      rankPercent: 18,
      baoyanStatus: "有望推免",
      englishTest: "IELTS",
      ieltsOverall: 7.0,
      ieltsListening: 7.5,
      ieltsReading: 7.5,
      ieltsWriting: 6.5,
      ieltsSpeaking: 6.5,
      toeflOverall: null,
      cet6Score: 604,
      standardizedTest: "GRE",
      gmatScore: null,
      greScore: 325,
      greQuant: 168,
      prerequisites: ["微积分", "线性代数", "概率统计", "计量经济学", "公司金融", "Python"],
    },
    competitiveness: {
      gpa: 3.72,
      gpaScale: 4.0,
      internships: [
        {
          org: "头部券商研究所",
          role: "行业研究实习生",
          durationMonths: 4,
          highlight: "参与宏观与消费板块数据建模及深度报告撰写",
          quality: "头部机构",
        },
        {
          org: "外资银行广州分行",
          role: "企业金融分析实习生",
          durationMonths: 3,
          highlight: "协助信贷尽调与财务报表分析",
          quality: "知名企业",
        },
      ],
      research: ["指导老师实证金融课题助理（面板回归与 Stata/Python 清洗）"],
      competitions: ["美国大学生数学建模竞赛 H 奖"],
      overseasExperience: "大三秋季欧洲交换一学期（英文授课）",
    },
    preferences: {
      careerDirections: ["金融研究 / 买方", "投行 / 资产管理"],
      targetRegions: ["欧洲", "香港", "北美", "大陆"],
      budgetMaxWan: 50,
      preferredDurationMaxMonths: 24,
      degreePreference: ["授课型", "研究型"],
    },
  };
}

export const DEMO_RESUME_SAMPLE = `张三 | 中山大学岭南学院 2023级 经济学本科
GPA: 3.74 / 4.00（专业排名前 15%，有望获得推免资格）
语言成绩: IELTS Academic 7.0（听力 7.5 / 阅读 8.0 / 写作 6.0 / 口语 6.5），CET-6 598
标化考试: GRE 324（Quant 168）
核心先修课: 微积分、线性代数、概率论与数理统计、计量经济学、中级宏观/微观经济学、公司金融、Python数据分析

实习经历:
1. 某头部券商研究所 — 金融工程与宏观研究实习生（4个月）
   负责Wind数据抓取与因子回测，使用Python构建宏观景气度追踪框架。
2. 某四大会计师事务所 — 咨询/审计实习生（2个月）
   参与上市公司财务底稿核对与行业对标分析。

科研与竞赛:
- 参与学院教师“绿色金融与企业融资约束”实证研究项目（Stata/R回归分析）
- 全国大学生数学建模竞赛省一等奖

申请意向:
目标方向为券商行研/资产管理，优先考虑欧洲、香港及北美授课型金融/经济硕士，学费预算约 45 万元以内。`;

export function countProfileFilled(profile: StudentProfile | null): {
  filled: number;
  total: number;
} {
  if (!profile) return { filled: 0, total: 10 };
  const checks = [
    Boolean(profile.eligibility.undergradSchool),
    Boolean(profile.eligibility.major),
    profile.eligibility.baoyanStatus !== null,
    profile.eligibility.ieltsOverall !== null || profile.eligibility.toeflOverall !== null || profile.eligibility.cet6Score !== null,
    profile.eligibility.gmatScore !== null || profile.eligibility.greScore !== null || profile.eligibility.standardizedTest === "未考",
    profile.eligibility.prerequisites.length > 0,
    profile.competitiveness.gpa !== null,
    profile.competitiveness.internships.length > 0,
    profile.competitiveness.research.length > 0 || profile.competitiveness.competitions.length > 0,
    profile.preferences.targetRegions.length > 0 || profile.preferences.budgetMaxWan !== null || profile.preferences.careerDirections.length > 0,
  ];
  return {
    filled: checks.filter(Boolean).length,
    total: checks.length,
  };
}

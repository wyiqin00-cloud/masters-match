import type { InternshipItem, StudentProfile } from "./types";

export function isSubstantiveInternship(
  item: Pick<InternshipItem, "org" | "role" | "highlight">
): boolean {
  return Boolean(item.org?.trim() || item.role?.trim() || item.highlight?.trim());
}

export function createEmptyProfile(): StudentProfile {
  return {
    confirmed: false,
    nickname: null,
    eligibility: {
      undergradSchool: null,
      major: null,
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
      toeflReading: null,
      toeflListening: null,
      toeflWriting: null,
      toeflSpeaking: null,
      toeflScale: "legacy",
      cet6Score: null,
      standardizedTest: null,
      gmatScore: null,
      greScore: null,
      quantAssessmentCompleted: null,
      greQuant: null,
      greVerbal: null,
      prerequisites: [],
    },
    competitiveness: {
      gpa: null,
      gpaScale: 4.0,
      internships: [],
      research: [],
      competitions: [],
      overseasExperience: null,
    },
    preferences: {
      careerDirections: [],
      targetRegions: [],
      budgetMaxWan: null,
      budgetIncludeLiving: false,
      preferredDurationMaxMonths: null,
      degreePreference: null,
    },
  };
}

export function mergeProfileWithDefaults(
  saved: Partial<StudentProfile> | null | undefined
): StudentProfile {
  const defaults = createEmptyProfile();
  return {
    ...defaults,
    ...saved,
    eligibility: { ...defaults.eligibility, ...(saved?.eligibility ?? {}) },
    competitiveness: { ...defaults.competitiveness, ...(saved?.competitiveness ?? {}) },
    preferences: { ...defaults.preferences, ...(saved?.preferences ?? {}) },
  };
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
      toeflReading: null,
      toeflListening: null,
      toeflWriting: null,
      toeflSpeaking: null,
      cet6Score: 604,
      standardizedTest: "GRE",
      gmatScore: null,
      greScore: 325,
      greQuant: 168,
      greVerbal: null,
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

/**
 * Outbound profile payload for this site's APIs (#156 评审补充).
 * The nickname is a device-local salutation — it must never leave the
 * browser. Every client→server request that carries the profile goes
 * through this boundary so the promise「仅保存在本机」stays true.
 */
export function toOutboundProfile(profile: StudentProfile): StudentProfile {
  const { nickname: _deviceLocalOnly, ...rest } = profile;
  return rest as StudentProfile;
}

export function normalizeProfile(profile: StudentProfile): StudentProfile {
  const scale = profile.eligibility?.toeflScale;
  return {
    ...profile,
    eligibility: {
      ...profile.eligibility,
      toeflScale: scale === "new" || scale === "legacy" ? scale : "legacy",
    },
  };
}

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
    profile.competitiveness.internships.some(isSubstantiveInternship),
    profile.competitiveness.research.length > 0 || profile.competitiveness.competitions.length > 0,
    profile.preferences.targetRegions.length > 0 || profile.preferences.budgetMaxWan !== null || profile.preferences.careerDirections.length > 0,
  ];
  return {
    filled: checks.filter(Boolean).length,
    total: checks.length,
  };
}

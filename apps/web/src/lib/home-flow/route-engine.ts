import { getData } from "../data";
import { findCityForSchool } from "../agent/cities";
import type {
  CanonicalProgram,
  StudentProfile,
} from "../types";
import type {
  FeasibilityCategory,
  FollowUpOption,
  FollowUpQuestion,
  HomeEvaluation,
  ProgramFeeBreakdown,
  RouteOption,
  RouteProgramItem,
} from "./types";

const PENDING_TEXT = /^(待核|待核验|官网未公开|未知|不适用|尚未公布)/;

function estimateAnnualLivingWan(schoolId: string, country: string): number {
  const city = findCityForSchool(schoolId, country);
  if (city?.monthlyLivingCny) {
    const nums = city.monthlyLivingCny.match(/(\d+(?:\.\d+)?)/g);
    if (nums && nums.length > 0) {
      const avgMonthly = nums.map(Number).reduce((a, b) => a + b, 0) / nums.length;
      return Math.round(avgMonthly * 1.2 * 10) / 10;
    }
  }
  if (country === "美国") return 18;
  if (country === "英国") return 15;
  if (country === "瑞士") return 18;
  if (country === "中国香港") return 12;
  if (country === "新加坡") return 12;
  if (country === "澳大利亚") return 14;
  if (country === "中国大陆") return 4;
  return 11;
}

function buildFeeBreakdown(p: CanonicalProgram): ProgramFeeBreakdown {
  const tuitionWan =
    p.tuition.minWan !== null && p.tuition.minWan > 0 ? p.tuition.minWan : null;
  const rawDisplay = (p.tuition.display ?? "").trim();
  const tuitionDisplay =
    !rawDisplay || PENDING_TEXT.test(rawDisplay) || rawDisplay === "¥0.0万"
      ? "学费待核验"
      : rawDisplay;

  const annualLiving = estimateAnnualLivingWan(p.schoolId, p.country);
  const years = p.durationMonths
    ? Math.max(0.75, Math.min(2.5, p.durationMonths / 12))
    : 1;
  const livingEstimateWan = Math.round(annualLiving * years * 10) / 10;
  const totalEstimateWan =
    tuitionWan !== null
      ? Math.round((tuitionWan + livingEstimateWan) * 10) / 10
      : null;

  let unverifiedPart: string | null = null;
  if (tuitionWan === null) {
    unverifiedPart = "官方学费尚未结构化，总预算暂无法核实";
  } else {
    unverifiedPart = `生活费为按城市估算（约 ${livingEstimateWan} 万），实际因住宿与个人消费而异`;
  }

  return {
    tuitionDisplay,
    tuitionWan,
    livingEstimateWan,
    totalEstimateWan,
    unverifiedPart,
  };
}

function hasStrongUserGpa(profile: StudentProfile): "strong" | "mid" | "low" | "unknown" {
  const { gpa, gpaScale, gpaBand } = profile.competitiveness;
  if (gpa !== null && gpaScale) {
    if (gpaScale === 100) {
      if (gpa >= 86) return "strong";
      if (gpa >= 80) return "mid";
      return "low";
    }
    if (gpaScale === 4) {
      if (gpa >= 3.6) return "strong";
      if (gpa >= 3.2) return "mid";
      return "low";
    }
    if (gpaScale === 5) {
      if (gpa >= 4.2) return "strong";
      if (gpa >= 3.7) return "mid";
      return "low";
    }
  }
  if (gpaBand === "90+" || gpaBand === "85-90") return "strong";
  if (gpaBand === "80-85") return "mid";
  if (gpaBand === "<80") return "low";
  return "unknown";
}

function evaluateProgramForHome(
  p: CanonicalProgram,
  profile: StudentProfile
): {
  feasibility: FeasibilityCategory;
  checkedRequirements: string[];
  missingFromUser: string[];
  missingFromProgram: string[];
  relationToUser: string;
  fee: ProgramFeeBreakdown;
  nextStep: string;
  preferenceScore: number;
} {
  const fee = buildFeeBreakdown(p);
  const checked: string[] = [];
  const missingUser: string[] = [];
  const missingProg: string[] = [];

  const constraints = profile.constraints ?? {
    budgetWan: profile.preferences.budgetMaxWan,
    budgetScope: null,
    budgetStrictness: null,
    intake: null,
    excludedRegions: [],
    durationLimit: null,
  };
  const goals = profile.goals ?? {
    targetDegree: null,
    primaryGoal: null,
    targetDisciplines: [],
    goalNote: null,
  };

  // 1. Hard constraint: Excluded regions
  if (constraints.excludedRegions.includes(p.region)) {
    return {
      feasibility: "与明确约束冲突",
      checkedRequirements: [`地区「${p.region}」在你的排除范围内`],
      missingFromUser: [],
      missingFromProgram: [],
      relationToUser: `位于 ${p.region}（${p.country}），与你排除的地区冲突。`,
      fee,
      nextStep: "如需纳入考量，可在边界设置中取消排除该地区。",
      preferenceScore: -100,
    };
  }

  // 2. Hard constraint: Degree kind (master vs direct_phd)
  // Note: master_then_phd ("为未来读博做准备") MUST stay on master programs!
  const wantsDirectPhd = goals.targetDegree === "direct_phd";
  if (wantsDirectPhd && p.kind !== "doctoral") {
    return {
      feasibility: "与明确约束冲突",
      checkedRequirements: ["你选择了本次直接申请博士，该项目为硕士项目"],
      missingFromUser: [],
      missingFromProgram: [],
      relationToUser: "学位层级与本次直博目标不一致。",
      fee,
      nextStep: "若考虑先读研究型硕士衔接，可调整目标学位。",
      preferenceScore: -100,
    };
  }
  if (!wantsDirectPhd && p.kind === "doctoral") {
    return {
      feasibility: "与明确约束冲突",
      checkedRequirements: ["当前阶段按硕士项目筛选，该项目为直博/博士路径"],
      missingFromUser: [],
      missingFromProgram: [],
      relationToUser:
        goals.targetDegree === "master_then_phd"
          ? "你希望先读硕士为未来读博做准备，本轮优先核对硕士衔接路径。"
          : "该项目为博士项目。",
      fee,
      nextStep: "如确认本次直接申博，可在目标中切换为「本次直接申请博士」。",
      preferenceScore: -100,
    };
  }

  // 3. Hard constraint: Max 1-year duration limit
  if (
    constraints.durationLimit === "max_1yr" &&
    p.durationMonths !== null &&
    p.durationMonths > 15
  ) {
    return {
      feasibility: "与明确约束冲突",
      checkedRequirements: [
        `学制 ${p.durationText}（约 ${p.durationMonths} 个月），超出「最多一年」上限`,
      ],
      missingFromUser: [],
      missingFromProgram: [],
      relationToUser: "学制长度超出你确认的硬性上限。",
      fee,
      nextStep: "优先保留一年制项目，或将学制要求放宽为偏好。",
      preferenceScore: -100,
    };
  }

  // 4. Hard constraint: Budget cap
  const budgetWan = constraints.budgetWan ?? profile.preferences.budgetMaxWan;
  const budgetScope = constraints.budgetScope ?? "total";
  const strictness = constraints.budgetStrictness ?? "approx";
  const costToCheck =
    budgetScope === "tuition_only" ? fee.tuitionWan : fee.totalEstimateWan;

  if (budgetWan !== null) {
    if (costToCheck === null) {
      missingProg.push("官方学费金额尚未核实");
    } else if (costToCheck > budgetWan) {
      if (strictness === "hard_cap") {
        return {
          feasibility: "与明确约束冲突",
          checkedRequirements: [
            `${budgetScope === "tuition_only" ? "学费" : "估算全程总费用"}约 ${costToCheck} 万，超出硬性预算上限 ${budgetWan} 万`,
          ],
          missingFromUser: [],
          missingFromProgram: [],
          relationToUser: "费用超出你设定的不可突破上限。",
          fee,
          nextStep: "可尝试放宽预算上限或优先看欧陆/亚太低学费路线。",
          preferenceScore: -100,
        };
      }
      checked.push(
        `${budgetScope === "tuition_only" ? "学费" : "估算全程"}约 ${costToCheck} 万，略高于参考预算 ${budgetWan} 万（需留意奖学金或调整预算）`
      );
    } else {
      checked.push(
        `${budgetScope === "tuition_only" ? "学费" : "估算全程"}约 ${costToCheck} 万，在 ${budgetWan} 万${strictness === "hard_cap" ? "上限" : "参考预算"}内`
      );
    }
  } else {
    missingUser.push("预算上限尚未填写，暂未按费用过滤");
  }

  // 5. Academic GPA check (without mechanical cross-scale hard rejections)
  const gpaTier = hasStrongUserGpa(profile);
  const gpaHard = (p.admissions.gpaHard ?? "").trim();
  if (gpaTier === "unknown") {
    missingUser.push("本科成绩/区间尚未填写");
  } else if (!gpaHard || PENDING_TEXT.test(gpaHard)) {
    missingProg.push("官网未明确公布最低 GPA 硬线");
  } else {
    checked.push(
      `已提供成绩背景；项目要求「${gpaHard.slice(0, 42)}」（具体换算以目标院校官方口径为准）`
    );
  }

  // 6. Language check (未考 is NOT permanent rejection)
  const lang = profile.eligibility.englishTest;
  if (p.admissions.ieltsMin !== null || p.admissions.toeflMin !== null) {
    const reqText = [
      p.admissions.ieltsMin ? `雅思 ${p.admissions.ieltsMin}` : "",
      p.admissions.toeflMin ? `托福 ${p.admissions.toeflMin}` : "",
    ]
      .filter(Boolean)
      .join(" / ");
    if (!lang) {
      missingUser.push(`尚未填写语言成绩（项目参考要求：${reqText}）`);
    } else if (lang === "未考") {
      missingUser.push(`语言尚未考试（需在递交或入学前达到 ${reqText}）`);
    } else if (
      lang === "IELTS" &&
      profile.eligibility.ieltsOverall !== null &&
      p.admissions.ieltsMin !== null
    ) {
      if (profile.eligibility.ieltsOverall >= p.admissions.ieltsMin) {
        checked.push(`雅思 ${profile.eligibility.ieltsOverall} 达到项目参考线（${p.admissions.ieltsMin}）`);
      } else {
        checked.push(`雅思 ${profile.eligibility.ieltsOverall} 低于参考线 ${p.admissions.ieltsMin}，需补足语言分数`);
      }
    } else {
      checked.push(`项目参考语言要求：${reqText}`);
    }
  } else {
    missingProg.push("语言具体分数线待核");
  }

  // 7. Standardized test & prerequisites
  let needsAction = false;
  if (p.admissions.testPolicy === "必需") {
    if (profile.eligibility.gmatScore || profile.eligibility.greScore) {
      checked.push("已提供 GMAT/GRE 成绩，满足该项目必交标化要求");
    } else {
      needsAction = true;
      checked.push("该项目明确要求递交 GMAT / GRE，目前尚未提供");
    }
  }
  if (
    p.discipline === "商业分析与量化" &&
    profile.eligibility.prerequisites.length === 0
  ) {
    missingUser.push("需确认是否修过微积分、线代、概率统计或编程先修课");
  }

  // Determine overall feasibility category among the 4 non-conflict states
  let feasibility: FeasibilityCategory;
  if (needsAction) {
    feasibility = "有明确需要补足的条件";
  } else if (
    p.verificationStatus !== "已核验" &&
    (fee.tuitionWan === null || missingProg.length >= 2)
  ) {
    feasibility = "项目资料不足，暂时无法判断";
  } else if (missingUser.length > 0) {
    feasibility = "用户信息不足，暂时无法判断";
  } else if (missingProg.length > 0) {
    feasibility = "项目资料不足，暂时无法判断";
  } else {
    feasibility = "已提供的信息满足已核对要求";
  }

  // Build relation to user
  const relParts: string[] = [];
  if (profile.eligibility.major) {
    relParts.push(`衔接你的「${profile.eligibility.major}」背景`);
  }
  if (p.discipline === "商业分析与量化") {
    relParts.push("侧重数据分析与量化建模训练");
  } else if (p.discipline === "经济学") {
    relParts.push("侧重理论分析与研究方法训练");
  } else if (p.discipline === "金融与投资") {
    relParts.push("聚焦金融实务与资产分析");
  } else {
    relParts.push(`属于「${p.discipline}」培养方向`);
  }
  if (p.durationText && !PENDING_TEXT.test(p.durationText)) {
    relParts.push(`学制 ${p.durationText}`);
  }

  // Preference ranking score (ONLY affects ordering of feasible items!)
  let preferenceScore = p.verificationStatus === "已核验" ? 30 : 5;
  if (fee.tuitionWan !== null) preferenceScore += 15;
  if (p.admissions.ieltsMin !== null) preferenceScore += 8;
  if (p.lingnan) preferenceScore += 6;
  if (
    constraints.durationLimit === "prefer_1yr" &&
    p.durationMonths !== null &&
    p.durationMonths <= 15
  ) {
    preferenceScore += 12;
  }
  if (
    constraints.durationLimit === "prefer_2yr" &&
    p.durationMonths !== null &&
    p.durationMonths >= 20
  ) {
    preferenceScore += 12;
  }
  if (
    profile.preferences.targetRegions.length > 0 &&
    profile.preferences.targetRegions.includes(p.region)
  ) {
    preferenceScore += 14;
  }
  if (
    profile.negotiablePreferences?.priorityFocus === "curriculum" &&
    (p.curriculum?.overview || p.admissions.prerequisites)
  ) {
    preferenceScore += 8;
  }
  if (
    profile.negotiablePreferences?.priorityFocus === "career" &&
    (p.outcomes?.roles || profile.competitiveness.internships.length > 0)
  ) {
    preferenceScore += 8;
  }
  if (gpaTier === "strong" && p.focusLevel === "重点关注") {
    preferenceScore += 6;
  }

  // Optional lifestyle & transit preferences (ranking only, never hard exclusion)
  const cityInfo = findCityForSchool(p.schoolId, p.country);
  if (cityInfo) {
    if (
      profile.negotiablePreferences?.transitPreference === "no_car" &&
      cityInfo.carNeeded !== "建议或需要开车"
    ) {
      preferenceScore += 8;
    }
    if (
      profile.negotiablePreferences?.cityVibe === "metropolis" &&
      cityInfo.citySize === "大城市"
    ) {
      preferenceScore += 7;
    } else if (
      profile.negotiablePreferences?.cityVibe === "college_town" &&
      cityInfo.citySize === "大学城/小城"
    ) {
      preferenceScore += 7;
    }
    if (
      profile.negotiablePreferences?.communityPref === "chinese_rich" &&
      (cityInfo.chineseCommunity === "非常丰富" ||
        cityInfo.chineseCommunity === "较方便")
    ) {
      preferenceScore += 5;
    }
  }

  const nextStep =
    feasibility === "有明确需要补足的条件"
      ? "核对标化（GMAT/GRE）或先修课安排，确认是否纳入备考计划。"
      : feasibility === "用户信息不足，暂时无法判断"
        ? `优先补充：${missingUser[0] ?? "个人成绩或语言状态"}，以进一步核对门槛。`
        : feasibility === "项目资料不足，暂时无法判断"
          ? "查看下方官方信源核对当届学费与最新申请要求。"
          : "进入项目专页逐条核对申请轮次与文书材料清单。";

  return {
    feasibility,
    checkedRequirements: checked,
    missingFromUser: missingUser,
    missingFromProgram: missingProg,
    relationToUser: relParts.join("，") + "。",
    fee,
    nextStep,
    preferenceScore,
  };
}

interface RouteBlueprint {
  id: string;
  title: string;
  matchProgram: (p: CanonicalProgram, evalRes: ReturnType<typeof evaluateProgramForHome>) => boolean;
  relevanceScore: (profile: StudentProfile) => number;
  buildWhy: (profile: StudentProfile, items: RouteProgramItem[]) => string;
  buildTradeoff: (profile: StudentProfile, items: RouteProgramItem[]) => string;
  fitBasis: string;
}

const ROUTE_BLUEPRINTS: RouteBlueprint[] = [
  {
    id: "quant_data",
    title: "数据与商业分析路线",
    matchProgram: (p) =>
      p.discipline === "商业分析与量化" ||
      /data|analytics|quant|数据|量化|商业分析/i.test(`${p.name} ${p.nameZh}`),
    relevanceScore: (profile) => {
      let s = 18;
      const major = profile.eligibility.major ?? "";
      const note = profile.goals?.goalNote ?? "";
      const dirs = (profile.goals?.targetDisciplines ?? []).join(" ");
      if (/数字经济|数据|统计|信息|量化|金融工程/i.test(major)) s += 28;
      if (/数据|分析|量化|BA|AI/i.test(`${note} ${dirs}`)) s += 28;
      if (profile.goals?.primaryGoal === "deepen_major") s += 10;
      if (profile.goals?.primaryGoal === "career_boost") s += 12;
      if (profile.eligibility.prerequisites.some((x) => /Python|统计|计量|线代/i.test(x))) s += 10;
      return s;
    },
    buildWhy: (profile) => {
      const bits: string[] = [];
      if (profile.eligibility.major) {
        bits.push(`与你的「${profile.eligibility.major}」背景衔接紧密`);
      }
      if (profile.goals?.goalNote) {
        bits.push(`直接呼应你提到的「${profile.goals.goalNote}」`);
      } else {
        bits.push("兼顾数据分析训练与产业就业需求");
      }
      return bits.join("，") + "。";
    },
    buildTradeoff: (profile, items) => {
      if (profile.eligibility.prerequisites.length === 0) {
        return "待确认：多数项目看重微积分、统计与编程先修课基础。";
      }
      const needTest = items.some((i) =>
        i.checkedRequirements.some((r) => r.includes("GMAT / GRE"))
      );
      if (needTest) return "代价：部分热门项目要求递交 GRE/GMAT 或面试编程评估。";
      return "代价：需核对技术课占比是否符合你的职业预期。";
    },
    fitBasis: "基于本科专业相关性、定量课程衔接与就业导向匹配",
  },
  {
    id: "applied_finance",
    title: "应用金融与商科实践路线",
    matchProgram: (p) =>
      p.discipline === "金融与投资" || p.discipline === "会计与税务",
    relevanceScore: (profile) => {
      let s = 16;
      const major = profile.eligibility.major ?? "";
      const note = profile.goals?.goalNote ?? "";
      const dirs = (profile.goals?.targetDisciplines ?? []).join(" ");
      if (/金融|经济|会计|财务|投资/i.test(major)) s += 20;
      if (/金融|投资|投行|银行|资产|会计/i.test(`${note} ${dirs}`)) s += 25;
      if (profile.goals?.primaryGoal === "career_boost") s += 16;
      if (profile.competitiveness.internships.length > 0) s += 10;
      return s;
    },
    buildWhy: (profile) => {
      if (profile.competitiveness.internships.length > 0) {
        return "能把你的金融/商业实习经历直接转化为申请优势，项目节奏偏向就业落地。";
      }
      return "经管背景对口度高，课程与行业招聘体系高度成熟，适合以求职为导向优先考察。";
    },
    buildTradeoff: (_profile, items) => {
      const hasUnknownFee = items.some((i) => i.fee.tuitionWan === null);
      if (hasUnknownFee) {
        return "待核：部分院校学费较高或当届费用尚待核验，需确认全程预算边界。";
      }
      return "代价：头部项目学费偏高且常需 GMAT/GRE，竞争集中度高。";
    },
    fitBasis: "基于商科就业匹配度、实习转化率与课程成熟度",
  },
  {
    id: "econ_research_prep",
    title: "经济学与研究 / 申博衔接路线",
    matchProgram: (p) =>
      p.discipline === "经济学" ||
      p.kind === "doctoral" ||
      /研究|MRes|MPhil|Research|Economics/i.test(`${p.degreeType} ${p.name}`),
    relevanceScore: (profile) => {
      let s = 12;
      if (
        profile.goals?.primaryGoal === "future_phd" ||
        profile.goals?.targetDegree === "master_then_phd" ||
        profile.goals?.targetDegree === "direct_phd"
      ) {
        s += 42;
      }
      if (/经济/i.test(profile.eligibility.major ?? "")) s += 14;
      if (profile.competitiveness.research.length > 0) s += 14;
      if (profile.negotiablePreferences?.priorityFocus === "research") s += 15;
      return s;
    },
    buildWhy: (profile) => {
      if (profile.goals?.targetDegree === "master_then_phd") {
        return "保留本次硕士申请身份，同时筛选理论深度与论文训练充足的硕士项目，为后续申博留出接口。";
      }
      if (profile.goals?.targetDegree === "direct_phd") {
        return "对应你明确的直博申请目标，优先核对本科直博通道与研究匹配门槛。";
      }
      return "偏重计量与理论方法论训练，适合看重学术扎实度或保留深造空间的选择。";
    },
    buildTradeoff: () =>
      "代价：更看重高阶数理/计量基础与研究经历，部分研究型项目学制为两年。",
    fitBasis: "基于学术研究训练深度与未来深造衔接性",
  },
  {
    id: "cost_controlled_eu_asia",
    title: "低学费公立与高性价比路线",
    matchProgram: (p, evalRes) =>
      (p.region === "欧洲" && p.country !== "英国") ||
      p.region === "大陆" ||
      (evalRes.fee.totalEstimateWan !== null && evalRes.fee.totalEstimateWan <= 36),
    relevanceScore: (profile) => {
      let s = 10;
      const b = profile.constraints?.budgetWan ?? profile.preferences.budgetMaxWan;
      if (b !== null && b <= 35) s += 38;
      else if (b !== null && b <= 45) s += 20;
      if (profile.goals?.primaryGoal === "explore") s += 12;
      return s;
    },
    buildWhy: (profile) => {
      const b = profile.constraints?.budgetWan ?? profile.preferences.budgetMaxWan;
      return b !== null
        ? `针对你的 ${b} 万左右预算，欧陆公立及部分亚太项目能把学费与生活费控制在更稳妥的区间。`
        : "提供学费相对温和的公立及区域选项，适合在不拉高资金压力的前提下拓宽选择面。";
    },
    buildTradeoff: () =>
      "待核：非英语母语国家需留意英文授课比例、当地实习语言及学制差异（多为 1.5–2 年）。",
    fitBasis: "基于全程总费用可控性与地区多元化机会",
  },
  {
    id: "management_pivot",
    title: "管理学与跨方向复合路线",
    matchProgram: (p) =>
      p.discipline === "管理与商业" || p.discipline === "交叉商科/其他",
    relevanceScore: (profile) => {
      let s = 10;
      if (profile.goals?.primaryGoal === "pivot_direction") s += 32;
      if (profile.goals?.primaryGoal === "explore") s += 18;
      if (profile.eligibility.prerequisites.length === 0) s += 8;
      return s;
    },
    buildWhy: (profile) => {
      if (profile.goals?.primaryGoal === "pivot_direction") {
        return "对本科背景限制相对宽松，适合希望切换行业或拓展泛商科管理视野的申请人。";
      }
      return "课程涵盖战略、市场与组织管理，适合在方向尚未完全收敛时保持职业选择弹性。";
    },
    buildTradeoff: () =>
      "代价：同质化竞争较强，需要更清晰地说明职业动机与跨界理由。",
    fitBasis: "基于跨申友好度与通用商科培养弹性",
  },
];

function formatFeeRange(nums: number[]): string {
  if (nums.length === 0) return "暂无已核实金额";
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  if (Math.abs(max - min) < 1) return `约 ¥${min.toFixed(1)} 万`;
  return `约 ¥${min.toFixed(0)}–${max.toFixed(0)} 万`;
}

function buildProfileSummary(
  profile: StudentProfile,
  routes: RouteOption[],
  unknowns: string[]
): string {
  const facts: string[] = [];
  if (profile.eligibility.undergradSchool) {
    facts.push(profile.eligibility.undergradSchool);
  }
  if (profile.eligibility.major) {
    facts.push(`${profile.eligibility.major}专业`);
  }
  if (profile.eligibility.academicStage) {
    facts.push(profile.eligibility.academicStage);
  }
  if (profile.competitiveness.gpa !== null && profile.competitiveness.gpaScale) {
    facts.push(`成绩 ${profile.competitiveness.gpa}/${profile.competitiveness.gpaScale}`);
  } else if (profile.competitiveness.gpaBand) {
    facts.push(`均分大致在 ${profile.competitiveness.gpaBand} 区间`);
  }

  const factClause =
    facts.length > 0
      ? `你目前有 ${facts.join("、")} 的基础`
      : "你目前暂未填写完整学业背景";

  let goalClause = "希望先探索可行的升学方向";
  const g = profile.goals;
  if (g?.targetDegree === "direct_phd") {
    goalClause = "计划本次直接申请博士";
  } else if (g?.targetDegree === "master_then_phd" || g?.primaryGoal === "future_phd") {
    goalClause = "希望先申请硕士为未来读博做准备";
  } else if (g?.primaryGoal === "deepen_major") {
    goalClause = "希望沿着现有专业继续深入";
  } else if (g?.primaryGoal === "pivot_direction") {
    goalClause = "希望转向新的专业或职业方向";
  } else if (g?.primaryGoal === "career_boost") {
    goalClause = "希望通过硕士阶段增加相关工作机会";
  }
  if (g?.goalNote) {
    goalClause += `（${g.goalNote}）`;
  }

  const c = profile.constraints;
  const budgetWan = c?.budgetWan ?? profile.preferences.budgetMaxWan;
  const limitParts: string[] = [];
  if (budgetWan !== null) {
    limitParts.push(
      `${c?.budgetScope === "tuition_only" ? "仅学费" : "全程"}预算${c?.budgetStrictness === "hard_cap" ? "严格不超过" : "大约在"} ${budgetWan} 万人民币`
    );
  }
  if (c?.intake && c.intake !== "暂未确定") {
    limitParts.push(`目标 ${c.intake} 入学`);
  }
  if (c?.durationLimit === "max_1yr") {
    limitParts.push("学制最多接受一年");
  }
  const limitClause =
    limitParts.length > 0 ? `，主要参考条件为${limitParts.join("、")}` : "";

  const routeNames = routes.map((r) => `「${r.title}」`).join("与");
  const leadSentence =
    routes.length > 0
      ? `我会优先带你核对 ${routeNames}。`
      : "当前条件较严格或资料尚不足，下面说明主要冲突与可调整空间。";

  const unknownClause =
    unknowns.length > 0
      ? `目前还不能确定的是${unknowns.slice(0, 2).join("和")}，这会直接影响部分项目的门槛判断。`
      : "当前核心条件已基本明确，可以进一步围绕路线差异做取舍。";

  return `${factClause}，${goalClause}${limitClause}。${leadSentence}${unknownClause}`;
}

export function pickNextFollowUp(
  profile: StudentProfile,
  routes: RouteOption[],
  askedKeys: string[] = []
): FollowUpQuestion | null {
  const asked = new Set(askedKeys);
  const c = profile.constraints;
  const budgetWan = c?.budgetWan ?? profile.preferences.budgetMaxWan;

  // 1. Budget scope unclear when budget exists
  if (budgetWan !== null && !c?.budgetScope && !asked.has("budget_scope")) {
    return {
      key: "budget_scope",
      slotLabel: "预算口径",
      question: `你刚才提到的 ${budgetWan} 万预算，是指“学费 + 生活费”全程总计，还是只算学费？`,
      whyAsking: "把生活费算进来后，英美与欧陆/亚太的实际可选范围差别很大。",
      options: [
        { id: "total", label: "学费 + 生活费全程总计", value: "total" },
        { id: "tuition_only", label: "主要指学费（生活费另算）", value: "tuition_only" },
        { id: "unsure", label: "不确定，先按全程估算看", value: "unsure" },
      ],
      allowFreeText: true,
    };
  }

  // 2. Budget strictness unclear
  if (budgetWan !== null && !c?.budgetStrictness && !asked.has("budget_strictness")) {
    return {
      key: "budget_strictness",
      slotLabel: "预算弹性",
      question: `${budgetWan} 万是一个大致参考区间，还是绝对不能突破的硬上限？`,
      whyAsking: "硬上限会直接排除超出预算的项目，而大致参考只会影响排序。",
      options: [
        { id: "approx", label: "大约在这个范围（可略微浮动）", value: "approx" },
        { id: "hard_cap", label: "明确不能超过这个上限", value: "hard_cap" },
        { id: "unsure", label: "不确定", value: "unsure" },
      ],
      allowFreeText: true,
    };
  }

  // 3. Quantitative prerequisites if quant/econ route is in top routes
  const hasQuantOrEcon = routes.some(
    (r) => r.id === "quant_data" || r.id === "econ_research_prep"
  );
  if (
    hasQuantOrEcon &&
    profile.eligibility.prerequisites.length === 0 &&
    !asked.has("prerequisites")
  ) {
    return {
      key: "prerequisites",
      slotLabel: "先修课程",
      question: "数据与量化/经济路线通常看重先修课，你本科修过哪些数理或编程课程？",
      whyAsking: "这决定你能否直接衔接量化商业分析或高级计量项目。",
      options: [
        {
          id: "full_quant",
          label: "微积分、线代、概率统计 + Python/R/Stata 都修过",
          value: "微积分,线性代数,概率统计,计量经济学,Python",
        },
        {
          id: "basic_math",
          label: "修过基础高数/统计，编程接触较少",
          value: "微积分,概率统计",
        },
        {
          id: "minimal",
          label: "数理与编程课程都较少",
          value: "minimal",
        },
        { id: "unsure", label: "不确定 / 暂不填写", value: "unsure" },
      ],
      allowFreeText: true,
    };
  }

  // 4. Region preference if empty
  if (profile.preferences.targetRegions.length === 0 && !asked.has("regions")) {
    return {
      key: "regions",
      slotLabel: "地区取舍",
      question: "当前路线跨多个地区，你在意哪些地区或是否有明确不想去的地区？",
      whyAsking: "明确地区倾向能立刻收敛学校范围，避免在不想去的国家浪费精力。",
      options: [
        { id: "eu_uk", label: "优先看英国 / 欧陆", value: "欧洲" },
        { id: "hk_sg_au", label: "优先看香港 / 新加坡 / 澳洲", value: "香港,新加坡,澳洲" },
        { id: "na", label: "优先看北美（美国 / 加拿大）", value: "北美" },
        { id: "open", label: "暂不限制地区，先看路线本身", value: "unsure" },
      ],
      allowFreeText: true,
    };
  }

  // 5. Duration preference vs hard limit
  if (!c?.durationLimit && !asked.has("duration")) {
    return {
      key: "duration",
      slotLabel: "学制取舍",
      question: "一年制硕士节奏快、总花费低，两年制有暑期实习和缓冲期，你更偏向哪种？",
      whyAsking: "这会直接区分英港澳一年制与欧陆/北美两年制项目的优先顺序。",
      options: [
        { id: "prefer_1yr", label: "更喜欢一年制（也可看两年制）", value: "prefer_1yr" },
        { id: "max_1yr", label: "最多只能接受一年制", value: "max_1yr" },
        { id: "prefer_2yr", label: "更喜欢两年制（重实习/深造缓冲）", value: "prefer_2yr" },
        { id: "unsure", label: "不确定", value: "unsure" },
      ],
      allowFreeText: true,
    };
  }

  // 6. Curriculum vs prestige trade-off
  if (!profile.negotiablePreferences?.priorityFocus && !asked.has("priority_focus")) {
    return {
      key: "priority_focus",
      slotLabel: "核心取舍",
      question: "当综合排名更高的学校与课程更贴合你的方向出现冲突时，你更倾向保哪一边？",
      whyAsking: "这会决定我们把“课程契合度”还是“校名知名度”放在排序前面。",
      options: [
        { id: "curriculum", label: "优先保课程内容与技能契合", value: "curriculum" },
        { id: "prestige", label: "优先保学校整体知名度/排名", value: "prestige" },
        { id: "career", label: "优先看就业去向与实习支持", value: "career" },
        { id: "unsure", label: "不确定，两边均衡看", value: "unsure" },
      ],
      allowFreeText: true,
    };
  }

  // 7. English status if completely unknown
  if (!profile.eligibility.englishTest && !asked.has("english")) {
    return {
      key: "english",
      slotLabel: "语言情况",
      question: "你目前的英语考试进度是怎样的？",
      whyAsking: "用于判断语言是否已满足核对要求，或需要纳入后续备考节奏。",
      options: [
        { id: "not_taken", label: "还没考（准备后续考）", value: "未考" },
        { id: "ielts_65", label: "已有雅思 6.5 左右", value: "IELTS:6.5" },
        { id: "ielts_70", label: "已有雅思 7.0 或以上", value: "IELTS:7.0" },
        { id: "unsure", label: "暂不填写", value: "unsure" },
      ],
      allowFreeText: true,
    };
  }

  // 8. Optional lifestyle & transit follow-ups
  if (!profile.negotiablePreferences?.transitPreference && !asked.has("transit_car")) {
    return {
      key: "transit_car",
      slotLabel: "日常出行",
      question: "在海外生活，你更习惯地铁公交便利的大城市，还是可以接受需要开车的大学城/郊区？",
      whyAsking: "美国不少校园和欧洲小城日常高度依赖开车，这会影响城市体验。",
      options: [
        { id: "no_car", label: "尽量不开车，偏好地铁/公交便利", value: "no_car" },
        { id: "car_ok", label: "可以接受学车或开车通勤", value: "car_ok" },
        { id: "any", label: "都可以，主要看项目本身", value: "any" },
      ],
      allowFreeText: true,
    };
  }

  if (!profile.negotiablePreferences?.cityVibe && !asked.has("city_vibe")) {
    return {
      key: "city_vibe",
      slotLabel: "城市氛围",
      question: "生活环境上，你更偏向热闹、实习机会多的大都市，还是安静省钱的大学城？",
      whyAsking: "大都市生活费更高但校外实习方便，大学城专注度高且生活成本更可控。",
      options: [
        { id: "metropolis", label: "大都市（通勤实习方便、生活配套全）", value: "metropolis" },
        { id: "college_town", label: "大学城/中小城（安静、生活费相对低）", value: "college_town" },
        { id: "any", label: "都可以", value: "any" },
      ],
      allowFreeText: true,
    };
  }

  return null;
}

export function evaluateHomeFlow(
  profile: StudentProfile,
  askedKeys: string[] = []
): HomeEvaluation {
  const { programs, listItems } = getData();
  const listMap = new Map(listItems.map((i) => [i.id, i]));

  const evaluated = programs.map((p) => ({
    program: p,
    listItem: listMap.get(p.id),
    evalRes: evaluateProgramForHome(p, profile),
  }));

  const feasible = evaluated.filter(
    (e) => e.evalRes.feasibility !== "与明确约束冲突"
  );
  const conflicted = evaluated.filter(
    (e) => e.evalRes.feasibility === "与明确约束冲突"
  );
  const unverifiedPoolCount = feasible.filter(
    (e) => e.evalRes.feasibility === "项目资料不足，暂时无法判断"
  ).length;

  // Score each route blueprint and pick top 2-3 genuinely distinct routes
  const scoredBlueprints = ROUTE_BLUEPRINTS.map((bp) => {
    const matching = feasible.filter((e) => bp.matchProgram(e.program, e.evalRes));
    return {
      bp,
      matching,
      relevance: bp.relevanceScore(profile),
    };
  })
    .filter((x) => x.matching.length > 0)
    .sort((a, b) => b.relevance - a.relevance);

  // Pick up to 3 routes, avoiding overlapping primary programs
  const usedProgramIds = new Set<string>();
  const routes: RouteOption[] = [];

  for (const { bp, matching } of scoredBlueprints) {
    if (routes.length >= 3) break;

    const sorted = [...matching].sort((a, b) => {
      const aUsed = usedProgramIds.has(a.program.id) ? -25 : 0;
      const bUsed = usedProgramIds.has(b.program.id) ? -25 : 0;
      const aShell = a.listItem?.isShell ? -40 : 0;
      const bShell = b.listItem?.isShell ? -40 : 0;
      return (
        b.evalRes.preferenceScore +
        bShell +
        bUsed -
        (a.evalRes.preferenceScore + aShell + aUsed)
      );
    });

    const reps = sorted.slice(0, 4);
    if (reps.length === 0) continue;
    reps.forEach((r) => usedProgramIds.add(r.program.id));

    const routeItems: RouteProgramItem[] = reps.map(({ program: p, evalRes }) => ({
      id: p.id,
      schoolId: p.schoolId,
      schoolName: p.schoolNameZh || p.schoolNameEn,
      programName: p.name,
      programNameZh: p.nameZh || p.name,
      region: p.region,
      country: p.country,
      kind: p.kind,
      discipline: p.discipline,
      durationText: p.durationText || "学制待核",
      durationMonths: p.durationMonths,
      feasibility: evalRes.feasibility,
      relationToUser: evalRes.relationToUser,
      checkedRequirements: evalRes.checkedRequirements,
      missingFromUser: evalRes.missingFromUser,
      missingFromProgram: evalRes.missingFromProgram,
      fee: evalRes.fee,
      sourceIds: p.provenance.sourceIds.slice(0, 3),
      sourceUrl: p.provenance.sourceUrl,
      nextStep: evalRes.nextStep,
    }));

    const tuitionNums = routeItems
      .map((i) => i.fee.tuitionWan)
      .filter((n): n is number => n !== null);
    const livingNums = routeItems
      .map((i) => i.fee.livingEstimateWan)
      .filter((n): n is number => n !== null);
    const totalNums = routeItems
      .map((i) => i.fee.totalEstimateWan)
      .filter((n): n is number => n !== null);
    const unverifiedFeeCount = matching.filter(
      (m) => m.evalRes.fee.tuitionWan === null
    ).length;

    const checkedSummary = Array.from(
      new Set(routeItems.flatMap((i) => i.checkedRequirements))
    ).slice(0, 4);
    const missingStudent = Array.from(
      new Set(routeItems.flatMap((i) => i.missingFromUser))
    ).slice(0, 4);
    const missingProgram = Array.from(
      new Set(routeItems.flatMap((i) => i.missingFromProgram))
    ).slice(0, 4);
    const allSources = Array.from(
      new Set(routeItems.flatMap((i) => i.sourceIds))
    ).slice(0, 6);

    const cityMap = new Map<
      string,
      {
        city: string;
        country: string;
        transit: string;
        carNeeded: string;
        monthlyLivingCny: string;
        chineseCommunity: string;
      }
    >();
    for (const item of routeItems) {
      const c = findCityForSchool(item.schoolId, item.country);
      if (c && !cityMap.has(c.city)) {
        cityMap.set(c.city, {
          city: c.city,
          country: c.country,
          transit: c.transit,
          carNeeded: c.carNeeded,
          monthlyLivingCny: c.monthlyLivingCny,
          chineseCommunity: c.chineseCommunity,
        });
      }
    }

    routes.push({
      id: bp.id,
      title: bp.title,
      whyForUser: bp.buildWhy(profile, routeItems),
      keyTradeoffOrGap: bp.buildTradeoff(profile, routeItems),
      fitBasis: bp.fitBasis,
      programs: routeItems,
      totalMatchedCount: matching.length,
      unverifiedFeeCount,
      checkedRequirementsSummary: checkedSummary,
      missingStudentInfo: missingStudent,
      missingProgramInfo: missingProgram,
      feeSummary: {
        tuitionRange: formatFeeRange(tuitionNums),
        livingEstimate: formatFeeRange(livingNums),
        totalRange: formatFeeRange(totalNums),
        unverifiedNote:
          unverifiedFeeCount > 0
            ? `该方向另有 ${unverifiedFeeCount} 个项目学费尚待核验，未计入满足预算。`
            : null,
      },
      sourceIds: allSources,
      cityNotes: Array.from(cityMap.values()).slice(0, 4),
      nextStep:
        missingStudent.length > 0
          ? `先补充 ${missingStudent[0]}，再点开代表项目核对具体课程与轮次。`
          : "展开代表项目进入专页，核对官方要求与截止轮次。",
    });
  }

  // Track unknowns
  const unknownHighlights: string[] = [];
  if (
    profile.competitiveness.gpa === null &&
    !profile.competitiveness.gpaBand
  ) {
    unknownHighlights.push("本科成绩/区间");
  }
  if (!profile.eligibility.englishTest || profile.eligibility.englishTest === "未考") {
    unknownHighlights.push("语言成绩（尚未考试或未填写）");
  }
  if (
    (profile.constraints?.budgetWan ?? profile.preferences.budgetMaxWan) === null
  ) {
    unknownHighlights.push("全程预算范围");
  }
  if (profile.eligibility.prerequisites.length === 0) {
    unknownHighlights.push("数理与编程先修课情况");
  }

  const knownFactsCount = [
    Boolean(profile.eligibility.undergradSchool),
    Boolean(profile.eligibility.major),
    Boolean(profile.eligibility.academicStage),
    profile.competitiveness.gpa !== null || Boolean(profile.competitiveness.gpaBand),
    (profile.constraints?.budgetWan ?? profile.preferences.budgetMaxWan) !== null,
    Boolean(profile.goals?.primaryGoal),
  ].filter(Boolean).length;

  let conflictNotice: string | null = null;
  if (routes.length === 0 && conflicted.length > 0) {
    conflictNotice =
      "按你当前确认的硬性限制（如预算上限、学制上限或学位层级），暂无完全符合的项目。你可以放宽预算上限、将一年制改为“偏好”而非“最多一年”，或允许查看更多地区。";
  }

  return {
    profileSummary: buildProfileSummary(profile, routes, unknownHighlights),
    knownFactsCount,
    unknownHighlights,
    routes,
    conflictNotice,
    unverifiedPoolCount,
    nextQuestion: pickNextFollowUp(profile, routes, askedKeys),
    generatedAt: new Date().toISOString(),
  };
}

export function summarizeEvaluationDiff(
  prev: HomeEvaluation | null | undefined,
  next: HomeEvaluation,
  confirmedLabel: string
): { summary: string; routesChanged: boolean } {
  if (!prev) {
    return {
      summary: `已记录「${confirmedLabel}」，并生成对应路线。`,
      routesChanged: true,
    };
  }
  const prevIds = prev.routes.map((r) => r.id).join(",");
  const nextIds = next.routes.map((r) => r.id).join(",");
  const prevProgs = prev.routes
    .map((r) => r.programs.map((p) => p.id).join(","))
    .join("|");
  const nextProgs = next.routes
    .map((r) => r.programs.map((p) => p.id).join(","))
    .join("|");

  if (prevIds !== nextIds) {
    return {
      summary: `已更新「${confirmedLabel}」。路线组合已调整为：${next.routes.map((r) => `「${r.title}」`).join("、")}。`,
      routesChanged: true,
    };
  }
  if (prevProgs !== nextProgs) {
    return {
      summary: `已确认「${confirmedLabel}」，各路线内的优先代表项目顺序已按新条件重排。`,
      routesChanged: true,
    };
  }
  return {
    summary: `这次补充确认了「${confirmedLabel}」，目前仍建议先看原来的路线。`,
    routesChanged: false,
  };
}

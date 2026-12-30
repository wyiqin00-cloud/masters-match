import { matchesRegions } from "./regions";
import { getData } from "./data";
import { classifyFeeStatus } from "./fee-status";
import { findCityForSchool } from "./agent/cities";
import { estimateAnnualLivingWan, estimateTotalCostWan } from "./agent/sandbox-shared";
import { computeLocalHeuristic, evaluateSystemOne } from "./decision-provider";
import { generateStructuredExplanation } from "./llm-service";
import { assessEligibility, deriveCompetitiveness } from "./eligibility";
import { evaluateRulesDeterministic } from "./rule-engine";
import type { AIConfig } from "./ai";
import type {
  DiagnosisReport,
  DiscoverResultItem,
  StudentProfile,
} from "./types";

const CAREER_TOPIC_PATTERNS: Record<string, RegExp> = {
  finance: /金融|投资|投行|银行|资产|证券|基金|私募|买方|卖方|财务|financ|invest|bank/i,
  accounting: /会计|审计|税务|account/i,
  analytics: /商业分析|数据分析|量化|数据|商业智能|analytics|data/i,
  consulting: /咨询|战略|运营|consult|strateg/i,
  economics: /经济|政策|宏观|研究|科研|学术|博士|econom|research|phd/i,
  marketing: /营销|市场|品牌|marketing/i,
  tech: /科技|互联网|信息|技术|软件|tech|software/i,
  general: /商科|商业|商管|管理|business/i,
};

function careerTopics(text: string): Set<string> {
  const topics = new Set<string>();
  for (const [topic, re] of Object.entries(CAREER_TOPIC_PATTERNS)) {
    if (re.test(text)) topics.add(topic);
  }
  return topics;
}

function usableCareerEvidence(raw: string): string | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  if (/^(待核|待补充|未核验|未公开|官网未公开|未知|暂无)/.test(text)) return null;
  return text;
}

/**
 * Single source of truth for diagnosing one program against one StudentProfile.
 * Both `/programs/[id]` and `/discover` share the exact same rule engine + signals.
 */
export async function diagnoseProgram(
  programId: string,
  profile: StudentProfile,
  options?: { useRemoteAI?: boolean; byok?: AIConfig }
): Promise<DiagnosisReport | null> {
  const { programById, rulesByProgram } = getData();
  const program = programById.get(programId);
  if (!program) return null;
  const rules = rulesByProgram[programId] ?? [];
  const useRemote = options?.useRemoteAI !== false;

  // Step 1 & 2: Deterministic hard rules
  const ruleRes = evaluateRulesDeterministic(program, rules, profile);

  // Step 3: System One (Jev / DeepSeek Adapter / Local Heuristic)
  const signals = await evaluateSystemOne(
    program,
    profile,
    ruleRes.hardRequirements,
    useRemote,
    options?.byok
  );
  const eligibility = assessEligibility(ruleRes.hardRequirements);
  const competitiveness = deriveCompetitiveness(signals, eligibility.status);

  // Step 4: System Two structured explanation
  const explanation = await generateStructuredExplanation(
    program,
    profile,
    ruleRes.hardRequirements,
    signals,
    { useRemoteAI: useRemote, byok: options?.byok }
  );

  // Goal fit matrix (NEVER infer unstated preferences)
  const pref = profile.preferences;
  const dimensions: DiagnosisReport["goalFit"]["dimensions"] = [];
  const hasPreferences =
    pref.careerDirections.length > 0 ||
    pref.targetRegions.length > 0 ||
    pref.budgetMaxWan !== null ||
    pref.preferredDurationMaxMonths !== null ||
    Boolean(pref.degreePreference?.length);

  if (!hasPreferences) {
    dimensions.push({
      label: "个人偏好",
      status: "未填偏好",
      detail: "你尚未填写地区、预算、学制或职业方向，系统不代为推断偏好。",
    });
  } else {
    if (pref.targetRegions.length > 0) {
      const hit = matchesRegions(pref.targetRegions, program);
      dimensions.push({
        label: "目标地区",
        status: hit ? "契合" : "冲突",
        detail: hit
          ? `位于你的目标地区「${program.region}（${program.country}）」`
          : `项目位于「${program.region}」，不在当前已选地区（${pref.targetRegions.join("、")}）内`,
      });
    }
    if (pref.budgetMaxWan !== null) {
      const includeLiving = Boolean(pref.budgetIncludeLiving);
      const fee = classifyFeeStatus({
        display: program.tuition.display,
        note: program.tuition.note,
        tuitionWan: program.tuition.minWan,
        kind: program.kind,
      });
      const budgetTuition = fee.budgetWan;
      if (budgetTuition === null) {
        dimensions.push({
          label: "学费预算",
          status: "项目待核",
          detail: includeLiving
            ? "该项目暂无确切学费估算，总价待核，需进一步核实官网费用页"
            : "该项目暂无确切人民币估算学费，需进一步核实官网费用页",
        });
      } else if (includeLiving) {
        const estimate = estimateTotalCostWan(
          budgetTuition,
          estimateAnnualLivingWan(
            findCityForSchool(program.schoolId, program.country),
            program.country
          ),
          program.durationMonths
        );
        if (estimate.pendingReason) {
          dimensions.push({
            label: "学费预算",
            status: "项目待核",
            detail:
              estimate.pendingReason === "duration"
                ? "该项目学制未知，无法估算累计生活费，总价待核；请先核实官网学制"
                : "该项目生活费暂无可用估算，总价待核，需进一步核实官网费用页",
          });
        } else {
          const totalWan = estimate.totalWan!;
          const livingCostWan = estimate.livingWan!;
          const within = totalWan <= pref.budgetMaxWan;
          dimensions.push({
            label: "学费预算",
            status: within ? "契合" : "权衡",
            detail: `估算总价约 ¥${totalWan}万（学费 ${program.tuition.display} + 生活费约 ¥${livingCostWan}万），${
              within
                ? `在预算上限 ¥${pref.budgetMaxWan}万 内`
                : `超出预算上限 ¥${pref.budgetMaxWan}万，建议核查奖学金`
            }（含生活费）`,
          });
        }
      } else if (budgetTuition <= pref.budgetMaxWan) {
        dimensions.push({
          label: "学费预算",
          status: "契合",
          detail: `估算学费 ${program.tuition.display}，在预算上限 ¥${pref.budgetMaxWan}万 内（未含生活费）`,
        });
      } else {
        dimensions.push({
          label: "学费预算",
          status: "权衡",
          detail: `估算学费 ${program.tuition.display}，超出预算上限 ¥${pref.budgetMaxWan}万，建议核查奖学金`,
        });
      }
    }
    if (pref.preferredDurationMaxMonths !== null) {
      if (program.durationMonths === null) {
        dimensions.push({
          label: "学制长度",
          status: "项目待核",
          detail: `学制记录为「${program.durationText}」，未解析出明确月数`,
        });
      } else {
        const ok = program.durationMonths <= pref.preferredDurationMaxMonths;
        dimensions.push({
          label: "学制长度",
          status: ok ? "契合" : "权衡",
          detail: ok
            ? `${program.durationText}（约 ${program.durationMonths} 个月），符合预期上限`
            : `${program.durationText}（约 ${program.durationMonths} 个月），略高于预期 ${pref.preferredDurationMaxMonths} 个月`,
        });
      }
    }
    if (pref.careerDirections.length > 0) {
      const targetText = pref.careerDirections.join("、");
      const evidence = usableCareerEvidence(program.outcomes.industries);
      if (!evidence) {
        dimensions.push({
          label: "职业方向",
          status: "项目待核",
          detail: `目标方向「${targetText}」，项目就业记录待核（${program.outcomes.industries || "未提供"}），暂不能判断方向契合度`,
        });
      } else {
        const targetTopics = careerTopics(targetText);
        const evidenceTopics = careerTopics(evidence);
        const matched = [...targetTopics].some((topic) => evidenceTopics.has(topic));
        if (targetTopics.size === 0 || evidenceTopics.size === 0) {
          dimensions.push({
            label: "职业方向",
            status: "项目待核",
            detail: `目标方向「${targetText}」，项目就业记录「${evidence}」缺少可比较的方向信息，暂不能判断是否契合`,
          });
        } else if (matched) {
          dimensions.push({
            label: "职业方向",
            status: "契合",
            detail: `目标方向「${targetText}」与项目就业记录「${evidence}」方向相符`,
          });
        } else {
          dimensions.push({
            label: "职业方向",
            status: "冲突",
            detail: `目标方向「${targetText}」与项目就业记录「${evidence}」未发现对应方向，请结合课程与个人规划判断`,
          });
        }
      }
    }
  }

  return {
    programId: program.id,
    programName: program.nameZh && program.nameZh !== program.name ? `${program.name} (${program.nameZh})` : program.name,
    schoolName: program.schoolNameZh ? `${program.schoolNameZh} · ${program.schoolNameEn}` : program.schoolNameEn,
    intake: program.intake || "2027",
    route: program.route,
    deadlineStatus: program.deadlineStatus,
    generatedAt: new Date().toISOString(),
    providerUsed: {
      rules: "deterministic",
      systemOne: signals.provider,
      explainer: explanation.used,
      model: signals.model ?? explanation.model ?? null,
    },
    signals,
    eligibility,
    competitiveness,
    hardRequirements: ruleRes.hardRequirements,
    strengths: explanation.strengths,
    mustImprove: ruleRes.mustImprove,
    immutableLimits: ruleRes.immutableLimits,
    optionalUpgrades: explanation.optionalUpgrades,
    goalFit: {
      hasPreferences,
      summary: hasPreferences
        ? "已严格对照你填写的个人偏好评估取舍。"
        : "未填写个人偏好，系统仅呈现客观条件与经历相关度。",
      dimensions,
    },
    pendingItems: {
      studentMissing: ruleRes.studentMissing,
      programMissing: ruleRes.programMissing,
    },
    summaryReason: explanation.summaryReason,
  };
}

/**
 * Fast, consistent batch discovery across all 1,051 canonical programs.
 * Uses the exact same deterministic rule engine + local System One signals
 * so results match `/programs/[id]` 100%.
 */
export function discoverPrograms(
  profile: StudentProfile,
  options?: { limit?: number; tier?: string; offset?: number }
): {
  active: DiscoverResultItem[];
  tierCounts: Record<string, number>;
  foldedClosed: DiscoverResultItem[];
  foldedIncomplete: DiscoverResultItem[];
  totalEvaluated: number;
} {
  const { programs, listItems, rulesByProgram } = getData();
  const listById = new Map(listItems.map((l) => [l.id, l]));
  const active: DiscoverResultItem[] = [];
  const foldedClosed: DiscoverResultItem[] = [];
  const foldedIncomplete: DiscoverResultItem[] = [];

  const regions = new Set(profile.preferences.targetRegions);
  const candidates = regions.size ? programs.filter(p => matchesRegions([...regions], p)) : programs;
  for (const program of candidates) {
    const item = listById.get(program.id);
    if (!item) continue;
    const rules = rulesByProgram[program.id] ?? [];
    const ruleRes = evaluateRulesDeterministic(program, rules, profile);
    const signals = computeLocalHeuristic(program, profile, ruleRes.hardRequirements);
    const eligibility = assessEligibility(ruleRes.hardRequirements);
    const competitiveness = deriveCompetitiveness(signals, eligibility.status);

    const realGates = ruleRes.hardRequirements.filter(
      (g) => g.id !== "budget-note" && g.status !== "不适用"
    );
    const passedGates = realGates.filter((g) => g.status === "符合").length;
    const failedGates = realGates.filter((g) => g.status === "不符合").length;
    const pendingGates = realGates.filter((g) => g.status === "待核").length;
    const keyBlocker =
      ruleRes.mustImprove[0]?.label ?? ruleRes.immutableLimits[0]?.label ?? null;

    const result: DiscoverResultItem = {
      program: item,
      tier: signals.tier,
      eligibility,
      competitiveness,
      signals,
      summaryReason: signals.rationale,
      passedGates,
      failedGates,
      pendingGates,
      keyBlocker,
    };

    if (program.deadlineStatus === "已截止") {
      foldedClosed.push(result);
    } else if (
      program.verificationStatus !== "已核验" &&
      !program.hasApacDetails &&
      signals.evidenceCompleteness < 0.45
    ) {
      foldedIncomplete.push(result);
    } else {
      active.push(result);
    }
  }

  const tierRank: Record<string, number> = {
    高度适配: 4,
    值得争取: 3,
    资料待核: 2,
    需补硬项: 1,
  };

  const sortFn = (a: DiscoverResultItem, b: DiscoverResultItem) => {
    const ta = tierRank[a.tier] ?? 0;
    const tb = tierRank[b.tier] ?? 0;
    if (tb !== ta) return tb - ta;
    const sa =
      a.signals.eligibilityCertainty * 0.4 +
      a.signals.experienceFit * 0.35 +
      (a.signals.preferenceFit ?? 0.5) * 0.25;
    const sb =
      b.signals.eligibilityCertainty * 0.4 +
      b.signals.experienceFit * 0.35 +
      (b.signals.preferenceFit ?? 0.5) * 0.25;
    return sb - sa || b.program.caseCount - a.program.caseCount ||
      a.program.id.localeCompare(b.program.id);
  };

  active.sort(sortFn);
  foldedClosed.sort(sortFn);
  foldedIncomplete.sort(sortFn);

  const lim = options?.limit ?? 120;
  // Counts always refer to the complete active pool, before filtering or paging.
  const tierCounts = {
    高度适配: active.filter((x) => x.tier === "高度适配").length,
    值得争取: active.filter((x) => x.tier === "值得争取").length,
    资料待核: active.filter((x) => x.tier === "资料待核").length,
    需补硬项: active.filter((x) => x.tier === "需补硬项").length,
  };
  const filtered = options?.tier && options.tier !== "全部"
    ? active.filter((item) => item.tier === options.tier)
    : active;
  const offset = options?.offset ?? 0;
  return {
    active: filtered.slice(offset, offset + lim),
    tierCounts,
    foldedClosed: offset ? [] : foldedClosed,
    foldedIncomplete: offset ? [] : foldedIncomplete,
    totalEvaluated: candidates.length,
  };
}

/** Compare the complete active set, with unresolved gates distinct from known failures. */
export function simulationChanges(before: StudentProfile, after: StudentProfile) {
  const limit = getData().programs.length;
  const previous = discoverPrograms(before, { limit }).active;
  const current = discoverPrograms(after, { limit }).active;
  const old = new Map(previous.map(row => [row.program.id, row]));
  return current.flatMap(row => {
    const prior = old.get(row.program.id);
    if (!prior || (prior.failedGates === 0) === (row.failedGates === 0)) return [];
    const entered = row.failedGates === 0;
    const blocker = (entered ? prior : row).keyBlocker ?? "硬性要求";
    return [{
      name: (row.program.schoolNameZh || row.program.schoolNameEn) + " · " + row.program.name,
      direction: entered ? "新增" : "移出",
      reason: entered ? blocker + "不再明确不符" : blocker + "不符合",
    }];
  });
}

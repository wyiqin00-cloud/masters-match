import { getData } from "../data";
import { classifyFeeStatus } from "../fee-status";
import { findCityForSchool } from "./cities";
import type { CityLifestyle } from "./types";
import type { ProgramListItem } from "@/lib/types";
import type {
  ContrastPair,
  HardGap,
  SandboxEvaluation,
  SandboxProgramCard,
  SandboxState,
} from "./sandbox-shared";

export * from "./sandbox-shared";

const ELITE_RE =
  /oxford|cambridge|lse|london-school-of-economics|imperial|mit|massachusetts-institute|harvard|stanford|princeton|yale|columbia|chicago|upenn|pennsylvania|hec-paris|eth-zurich|london-business-school|pku|s01|s02|s27|s26/i;
const STRONG_RE =
  /university-of-warwick|university-of-edinburgh|erasmus|bocconi|essec|escp|nyu|cornell|duke|michigan|carnegie-mellon|uc-berkeley|ucla|northwestern|johns-hopkins|hku|cuhk|hkust/i;

function parseQsNum(qsRank: string): number | null {
  const m = String(qsRank ?? "").match(/(\d{1,4})/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isNaN(n) || n <= 0 ? null : n;
}

function estimateAnnualLivingWan(city: CityLifestyle | null, country: string): number {
  if (city?.monthlyLivingCny) {
    const nums = city.monthlyLivingCny.match(/(\d+(?:\.\d+)?)/g);
    if (nums && nums.length > 0) {
      const vals = nums.map(Number);
      const avgMonthly = vals.reduce((a, b) => a + b, 0) / vals.length;
      return Math.round(avgMonthly * 10) / 10 * 1.2; // ~12 months rough estimate
    }
  }
  if (country === "美国") return 18;
  if (country === "英国") return 15;
  if (country === "瑞士") return 18;
  if (country === "中国香港") return 12;
  if (country === "中国大陆") return 4;
  return 11;
}

function computeTier(
  item: ProgramListItem,
  qsNum: number | null,
  state: SandboxState
): "冲刺" | "匹配" | "保底" {
  let selectivity = 1;
  if (ELITE_RE.test(item.schoolId) || (qsNum !== null && qsNum <= 35)) {
    selectivity = 3;
  } else if (
    STRONG_RE.test(item.schoolId) ||
    (qsNum !== null && qsNum <= 100) ||
    item.testPolicy === "必需"
  ) {
    selectivity = 2;
  }

  // Adjust relative to student's baseline tier (honest heuristic, NOT acceptance probability!)
  const strongSchool = state.school === "中山大学" || state.school === "985" || state.school === "海本";
  const strongBg = strongSchool && (state.gpaBand === "85-90" || state.gpaBand === "90+");
  const weakerGpa = state.gpaBand === "<80";
  const topGpa = state.gpaBand === "90+";

  if (selectivity === 3) {
    if (topGpa && strongBg && state.language === "7.0+" && item.testPolicy !== "必需") {
      return "匹配";
    }
    return "冲刺";
  }
  if (selectivity === 2) {
    if (weakerGpa || (!strongSchool && state.gpaBand === "80-85")) return "冲刺";
    if (topGpa && strongBg && state.hasInternship) return "保底";
    return "匹配";
  }
  if (weakerGpa) return "匹配";
  return "保底";
}

function cleanTuitionDisplay(item: ProgramListItem): string {
  const raw = (item.tuitionDisplay ?? "").trim();
  if (!raw || /待核验|待补充|未知/.test(raw) || raw === "¥0.0万") {
    return "费用待核验";
  }
  return raw;
}

function toCard(item: ProgramListItem, state: SandboxState): SandboxProgramCard {
  const cityInfo = findCityForSchool(item.schoolId, item.country);
  const qsNum = parseQsNum(item.qsRank);
  const fee = classifyFeeStatus({
    display: item.tuitionDisplay,
    tuitionWan: item.tuitionWan,
    kind: item.kind,
  });
  const tuitionWan = item.tuitionWan !== null && item.tuitionWan > 0 ? item.tuitionWan : null;
  const livingWan = estimateAnnualLivingWan(cityInfo, item.country);
  const years = item.durationMonths ? Math.max(0.75, Math.min(2.5, item.durationMonths / 12)) : 1;
  const estimatedTotalWan =
    fee.kind === "free"
      ? Math.round(livingWan * years * 10) / 10
      : tuitionWan !== null
        ? Math.round((tuitionWan + livingWan * years) * 10) / 10
        : null;
  const tier = computeTier(item, qsNum, state);

  const tags: string[] = [];
  if (item.testPolicy === "必需") tags.push("必交GMAT/GRE");
  if (item.durationMonths && item.durationMonths <= 14) tags.push("一年制");
  else if (item.durationMonths && item.durationMonths >= 20) tags.push("两年制");
  if (item.country === "中国香港" || item.country === "中国大陆") tags.push("离家近");
  if (qsNum !== null && qsNum <= 50) tags.push(`QS ${qsNum}`);
  if (cityInfo?.carNeeded === "不需要（地铁/公交便利）") tags.push("免开车");
  if (cityInfo?.carNeeded === "建议或需要开车") tags.push("需开车");
  if (item.hasLingnan) tags.push("有岭南关联");

  const whyParts: string[] = [];
  if (qsNum !== null) whyParts.push(`QS ${qsNum}`);
  if (item.testPolicy === "必需") whyParts.push("必交 GMAT/GRE");
  if (item.ieltsMin !== null) whyParts.push(`雅思 ${item.ieltsMin}`);
  if (state.language === "未考" && tier === "冲刺") whyParts.push("语言未出分");
  else if (state.language === "6.5" && item.ieltsMin !== null && item.ieltsMin >= 7) {
    whyParts.push("距雅思线差 0.5");
  }
  const whyTier =
    whyParts.length > 0
      ? tier === "冲刺"
        ? `按门槛偏高归为冲刺（${whyParts.join(" · ")}）`
        : tier === "匹配"
          ? `条件梯度接近（${whyParts.join(" · ")}）`
          : `门槛相对友好或缓冲充足（${whyParts.join(" · ")}）`
      : tier === "冲刺"
        ? "院校层级或要求较高，建议按高标准准备"
        : tier === "匹配"
          ? "背景与院校梯度接近，建议主申核验先修课"
          : "门槛相对友好，可作梯队缓冲";

  return {
    id: item.id,
    schoolId: item.schoolId,
    schoolName: item.schoolNameZh || item.schoolNameEn,
    schoolNameEn: item.schoolNameEn,
    name: item.name,
    nameZh: item.nameZh,
    region: item.region,
    country: item.country,
    kind: item.kind,
    discipline: item.discipline,
    durationText: item.durationText || "学制待核",
    durationMonths: item.durationMonths,
    tuitionDisplay: fee.displayText,
    tuitionWan,
    tuitionUnknown: fee.kind === "pending" || fee.kind === "not_published",
    feeStatus: fee.kind,
    feeBadgeLabel: fee.badgeLabel,
    estimatedTotalWan,
    qsRank: qsNum ? `QS ${qsNum}` : "QS 待核",
    qsNum,
    testPolicy: item.testPolicy,
    ieltsMin: item.ieltsMin,
    verificationStatus: item.verificationStatus,
    deadlineStatus: item.deadlineStatus,
    sourceUrl: item.sourceUrl || undefined,
    sourceIds: item.sourceIds,
    whyTier,
    tier,
    cityInfo,
    tags: tags.slice(0, 4),
  };
}

function pickContrastPair(
  candidates: SandboxProgramCard[],
  state: SandboxState
): ContrastPair | null {
  const fresh = candidates.filter(
    (c) => !state.shownPairIds.includes(c.id) && !state.chosenIds.includes(c.id)
  );
  const pool = fresh.length >= 2 ? fresh : candidates;
  if (pool.length < 2) return null;

  // Diversify by school so we never pit two programs from the same university against each other
  const scoredPairs: { pair: ContrastPair; score: number }[] = [];
  const sample = pool.slice(0, 45);
  for (let i = 0; i < Math.min(sample.length, 24); i++) {
    for (let j = i + 1; j < Math.min(sample.length, 32); j++) {
      const a = sample[i];
      const b = sample[j];
      if (a.schoolId === b.schoolId) continue;

      let dimension = "学校取舍";
      let prompt = "这两所先留一所，你更偏向哪张？";
      let score = 0;

      // Prefer known fees for sharper cost comparison
      if (!a.tuitionUnknown && !b.tuitionUnknown) score += 2.5;
      if (a.country !== b.country) {
        score += 3;
        dimension = "地区与环境";
        prompt = "一边是地区差异明显的两个真实项目，你先留哪一个？";
      }
      if (
        a.tuitionWan !== null &&
        b.tuitionWan !== null &&
        Math.abs(a.tuitionWan - b.tuitionWan) >= 12
      ) {
        score += 4;
        dimension = "成本 vs 校名";
        prompt = "预算与名气撞车时，你先保哪一边？";
      }
      const aShort = a.durationMonths !== null && a.durationMonths <= 14;
      const bShort = b.durationMonths !== null && b.durationMonths <= 14;
      if (aShort !== bShort) {
        score += 2.5;
        dimension = "一年制 vs 两年制";
        prompt = "更想要快节奏省时间，还是多一年实习缓冲？";
      }
      const aHome = a.country === "中国香港" || a.country === "中国大陆";
      const bHome = b.country === "中国香港" || b.country === "中国大陆";
      if (aHome !== bHome) {
        score += 3.5;
        dimension = "离家近 vs 远洋视野";
        prompt = "近水楼台和海外经历之间，你现在更倾向哪边？";
      }
      if (a.tier !== b.tier) {
        score += 2;
      }
      if ((a.testPolicy === "必需") !== (b.testPolicy === "必需")) {
        score += 2;
        if (score < 7) {
          dimension = "硬门槛取舍";
          prompt = "愿不愿意为了项目多啃一场 GMAT/GRE？";
        }
      }

      if (score >= 4) {
        scoredPairs.push({
          score,
          pair: { dimension, prompt, left: a, right: b },
        });
      }
    }
  }

  if (scoredPairs.length === 0) {
    const a = pool[0];
    const b = pool.find((x) => x.schoolId !== a.schoolId) ?? pool[1];
    return {
      dimension: "两所直选",
      prompt: "这两个项目里，你更想先去哪一个？",
      left: a,
      right: b,
    };
  }

  scoredPairs.sort((x, y) => y.score - x.score);
  // Rotate slightly by round so consecutive pairs feel fresh
  const idx = Math.min(state.round % 4, scoredPairs.length - 1);
  return scoredPairs[idx].pair;
}

function buildSeal(state: SandboxState, matchedCount: number): { title: string; reason: string } {
  const prefStr = state.preferences.map((p) => p.summary).join(" ");
  if (state.careerGoal === "phd") {
    return { title: "学术苗子", reason: "优先看研究训练与博士衔接，不被一年制快项目带偏。" };
  }
  if (state.budgetWan <= 35) {
    return { title: "精算省钱王", reason: "严控投入产出比，优先过滤高溢价项目。" };
  }
  if (/离家近/.test(prefStr) || state.regionFilter === "香港" || state.regionFilter === "大陆") {
    return { title: "港陆务实派", reason: "更看重回国便利与校招地理优势。" };
  }
  if (state.rankingFloor <= 50 && state.budgetWan >= 60) {
    return { title: "敢冲名校流", reason: "校名优先级靠前，愿意为头部平台投入预算和标化。" };
  }
  if (state.careerGoal === "stay") {
    return { title: "留当地实干", reason: "重点盯工签与当地就业出口，而非只看回国知名度。" };
  }
  if (matchedCount <= 25 && state.round >= 3) {
    return { title: "精准收敛型", reason: "已经把千条库压进小圈子，可以直接落到时间线。" };
  }
  return { title: "均衡归国派", reason: "兼顾成本、梯队与毕业去向，留有腾挪空间。" };
}

export function evaluateSandbox(
  state: SandboxState,
  prevMatchedCount?: number
): SandboxEvaluation {
  const { listItems } = getData();
  const totalBase = listItems.length;

  const rejectedSet = new Set(state.rejectedIds);
  const rejectedSchoolSet = new Set(state.rejectedSchoolIds);

  // 1. Base filter: degree kind (phd -> doctoral or research master's, else master) + discipline + region + rejected
  const baseEligible = listItems.filter((item) => {
    if (rejectedSet.has(item.id) || rejectedSchoolSet.has(item.schoolId)) return false;
    if (state.careerGoal === "phd") {
      const isResearchStep =
        item.kind === "doctoral" ||
        /\bmres\b|research|研究型/i.test(`${item.name} ${item.nameZh} ${item.route}`);
      if (!isResearchStep) return false;
    } else if (item.kind !== "master") {
      return false;
    }
    if (state.discipline !== "全部" && item.discipline !== state.discipline) return false;
    if (state.regionFilter !== "全球" && item.region !== state.regionFilter) return false;
    if (
      state.dislikedTags.includes("需开车") &&
      findCityForSchool(item.schoolId, item.country)?.carNeeded === "建议或需要开车"
    ) {
      return false;
    }
    if (
      state.dislikedTags.includes("必考GMAT/GRE") &&
      item.testPolicy === "必需"
    ) {
      return false;
    }
    return true;
  });

  const strictMatched: SandboxProgramCard[] = [];
  const unknownFeePool: SandboxProgramCard[] = [];
  let unknownRankCount = 0;
  let overBudgetCount = 0;
  let londonCutCount = 0;

  for (const item of baseEligible) {
    const card = toCard(item, state);

    // Check ranking floor (NEVER silently kill unknown QS!)
    const rankUnknown = card.qsNum === null;
    if (state.rankingFloor < 999) {
      if (rankUnknown) {
        unknownRankCount += 1;
      } else if (card.qsNum! > state.rankingFloor) {
        continue;
      }
    }

    // Check budget (NEVER silently kill unknown fee — put in unknownFeePool!)
    if (card.tuitionUnknown) {
      unknownFeePool.push(card);
      continue;
    }
    const costToCheck = state.includeLiving
      ? (card.estimatedTotalWan ?? card.tuitionWan!)
      : card.tuitionWan!;
    if (state.budgetWan < 999 && costToCheck > state.budgetWan) {
      overBudgetCount += 1;
      if (card.cityInfo?.city === "伦敦") londonCutCount += 1;
      continue;
    }

    strictMatched.push(card);
  }

  // Soft-sort strict matched: verified & chosen first, then balanced tiers
  const chosenSet = new Set(state.chosenIds);
  strictMatched.sort((a, b) => {
    const ac = chosenSet.has(a.id) ? 1 : 0;
    const bc = chosenSet.has(b.id) ? 1 : 0;
    if (bc !== ac) return bc - ac;
    const av = a.verificationStatus === "已核验" ? 1 : 0;
    const bv = b.verificationStatus === "已核验" ? 1 : 0;
    if (bv !== av) return bv - av;
    return (a.qsNum ?? 999) - (b.qsNum ?? 999);
  });

  // Combined pool for country highlight (strict + preserved unknown-fee count clearly tracked!)
  const countryCounts: Record<string, number> = {};
  for (const c of strictMatched) {
    countryCounts[c.country] = (countryCounts[c.country] ?? 0) + 1;
  }
  const topCountries = Object.entries(countryCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([country, count]) => ({ country, count }));

  const tiers = {
    reach: strictMatched.filter((x) => x.tier === "冲刺").length,
    match: strictMatched.filter((x) => x.tier === "匹配").length,
    safety: strictMatched.filter((x) => x.tier === "保底").length,
  };

  const gmatRequiredInPool = strictMatched.filter((x) => x.testPolicy === "必需").length;

  // Real, honest Hard Gaps computed from baseline + pool
  const hardGaps: HardGap[] = [];
  if (state.language === "未考" && state.regionFilter !== "大陆") {
    hardGaps.push({
      id: "lang",
      label: "语言未考",
      detail: "英港欧美多数项目要雅思 6.5–7.0（部分需带语言申请），建议优先锁考试时间。",
      severity: "high",
    });
  } else if (state.language === "6.5") {
    const need7 = strictMatched.filter((x) => x.ieltsMin !== null && x.ieltsMin >= 7).length;
    if (need7 > 0) {
      hardGaps.push({
        id: "lang-7",
        label: `${need7} 项卡雅思 7.0+`,
        detail: "6.5 可先递部分学校，但头部项目有小分/总分硬线。",
        severity: "mid",
      });
    }
  }
  if (gmatRequiredInPool > 0) {
    hardGaps.push({
      id: "gmat",
      label: `${gmatRequiredInPool} 项必交 GMAT/GRE`,
      detail: "未准备标化的话，这一批在首轮会直接卡资格。",
      severity: "mid",
    });
  }
  if (!state.hasInternship && state.discipline !== "经济学" && state.careerGoal !== "phd") {
    hardGaps.push({
      id: "intern",
      label: "缺核心实习",
      detail: "商科/金融/BA 申请时，相关实习能补平部分 GPA 差距。",
      severity: "mid",
    });
  }
  if (londonCutCount > 0 && state.budgetWan < 999) {
    hardGaps.push({
      id: "london",
      label: `预算卡掉 ${londonCutCount} 个伦敦项`,
      detail: state.includeLiving
        ? "伦敦学费加生活费通常需 55–70 万/年，欧陆和港校更宽裕。"
        : "若算上伦敦约 18–22 万生活费，总投入会再上一个台阶。",
      severity: "high",
    });
  }
  if (state.gpaBand === "<80" && state.rankingFloor <= 50) {
    hardGaps.push({
      id: "gpa",
      label: "均分与 QS 50 冲突",
      detail: "均分 80 以下硬冲前 50 容错极低，建议拉宽排名或补强标化。",
      severity: "high",
    });
  }

  // Instant sharp 1-sentence insight (real trade-off, zero fluff)
  let insight = "";
  const effectiveShown = strictMatched.length > 0 ? strictMatched : unknownFeePool;
  if (strictMatched.length === 0 && unknownFeePool.length > 0) {
    insight = `当前条件下「费用已核验」的项目归零了，但还有 ${unknownFeePool.length} 个费用待核项目保留着——可以把预算滑宽一档对比看看。`;
  } else if (overBudgetCount > 0 && state.budgetWan <= 45) {
    insight = `预算压在 ${state.budgetWan} 万${state.includeLiving ? "（含生活费）" : "（仅学费）"}挡掉了 ${overBudgetCount} 个已知费用项目${londonCutCount > 0 ? `（含 ${londonCutCount} 个伦敦项目）` : ""}；放宽到 60 万可以救回一批头部选项。`;
  } else if (gmatRequiredInPool > 0 && state.language === "未考") {
    insight = `池子里有 ${gmatRequiredInPool} 个明确必交 GMAT/GRE，而你语言还没考——时间线会撞车，建议二选一里先看看要不要放弃必考 G 的项目。`;
  } else if (prevMatchedCount !== undefined && prevMatchedCount !== strictMatched.length) {
    const diff = strictMatched.length - prevMatchedCount;
    insight =
      diff < 0
        ? `这一步把已知费用候选池从 ${prevMatchedCount} 收窄到 ${strictMatched.length}（另有 ${unknownFeePool.length} 项费用待核未误杀）。`
        : `这一步把已知费用候选池扩回了 ${strictMatched.length} 个（多出 ${diff} 个可比选项）。`;
  } else if (unknownFeePool.length > 0) {
    insight = `已核验费用内有 ${strictMatched.length} 项（另有 ${unknownFeePool.length} 项费用待核单独保留，没悄悄剔除）。先做一次二选一，暴露你真正的取舍。`;
  } else {
    insight = `当前 ${strictMatched.length} 个候选已按院校梯队初分为 冲 ${tiers.reach} · 稳 ${tiers.match} · 保 ${tiers.safety}（不预测录取率），做几组二选一会越收越准。`;
  }

  // Pick contrast pair from strict matches (fallback to unknown-fee pool if needed)
  const pair = pickContrastPair(
    strictMatched.length >= 2 ? strictMatched : effectiveShown,
    state
  );

  // Buckets for stage conclusion (max 3 each)
  const buckets: SandboxEvaluation["buckets"] = [
    { label: "冲刺", items: strictMatched.filter((x) => x.tier === "冲刺").slice(0, 3) },
    { label: "匹配", items: strictMatched.filter((x) => x.tier === "匹配").slice(0, 3) },
    { label: "保底", items: strictMatched.filter((x) => x.tier === "保底").slice(0, 3) },
  ];

  // Grounded citations: up to 3 distinct verified programs backing the pool/insight
  const itemById = new Map(listItems.map((it) => [it.id, it]));
  const citedPrograms: NonNullable<SandboxEvaluation["citedPrograms"]> = [];
  const seenCitedSchools = new Set<string>();
  for (const c of strictMatched.length > 0 ? strictMatched : effectiveShown) {
    if (seenCitedSchools.has(c.schoolId)) continue;
    seenCitedSchools.add(c.schoolId);
    const rawItem = itemById.get(c.id);
    citedPrograms.push({
      id: c.id,
      schoolName: c.schoolName,
      name: c.name,
      tuitionDisplay: c.tuitionDisplay,
      qsRank: c.qsRank,
      verificationStatus: c.verificationStatus,
      sourceUrl: rawItem?.sourceUrl || undefined,
    });
    if (citedPrograms.length >= 3) break;
  }

  // Avoid list: real programs filtered out by budget or high-test/quant friction (never duplicates buckets!)
  const bucketIds = new Set(buckets.flatMap((b) => b.items.map((x) => x.id)));
  const avoidList: NonNullable<SandboxEvaluation["avoidList"]> = [];
  const seenAvoid = new Set<string>();
  for (const item of baseEligible) {
    if (bucketIds.has(item.id) || seenAvoid.has(item.id)) continue;
    const card = toCard(item, state);
    const reasons: string[] = [];
    const costToCheck = state.includeLiving
      ? (card.estimatedTotalWan ?? card.tuitionWan)
      : card.tuitionWan;
    if (
      state.budgetWan < 999 &&
      costToCheck !== null &&
      costToCheck > state.budgetWan
    ) {
      reasons.push(
        `${state.includeLiving ? "预估总投入约" : "估算学费"} ¥${costToCheck}万，超出预算 ¥${state.budgetWan}万`
      );
    }
    if (
      state.language === "未考" &&
      item.testPolicy === "必需"
    ) {
      reasons.push("必交 GMAT/GRE 且当前语言未出分，备考撞车风险高");
    }
    if (
      state.gpaBand === "<80" &&
      card.qsNum !== null &&
      card.qsNum <= 35
    ) {
      reasons.push(`均分 <80 且 QS ${card.qsNum}，容错极低`);
    }
    if (reasons.length > 0) {
      seenAvoid.add(item.id);
      avoidList.push({
        id: card.id,
        schoolName: card.schoolName,
        name: card.name,
        reason: reasons.join("；"),
        sourceUrl: card.sourceUrl,
      });
      if (avoidList.length >= 3) break;
    }
  }

  const unresolvedRisks = [
    "官网招生要求、轮次日期和学费可能随时调整，递交前需点回原页二次确认。",
    "面试临场表现、文书真实度与推荐信分量无法由数据库提前量化。",
    "当前库内尚无全量拒信对照样本，不生成录取率百分比预测。",
  ];

  return {
    totalBase,
    matchedCount: strictMatched.length,
    unknownFeeCount: unknownFeePool.length,
    unknownRankCount,
    overBudgetCount,
    tiers,
    topCountries,
    countryCounts,
    hardGaps: hardGaps.slice(0, 3),
    insight,
    citedPrograms,
    avoidList,
    unresolvedRisks,
    pair,
    buckets,
    unknownFeeSamples: unknownFeePool.slice(0, 4),
    seal: buildSeal(state, strictMatched.length),
    gmatRequiredInPool,
    londonCutCount,
  };
}

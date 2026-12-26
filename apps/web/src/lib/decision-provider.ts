import { matchesRegions } from "./regions";
import { z } from "zod";
import { generateAIObjectWith, getAIConfig, isAIConfigured, type AIConfig } from "./ai";
import { findCityForSchool } from "./agent/cities";
import { estimateAnnualLivingWan, estimateTotalCostWan } from "./agent/sandbox-shared";
import { isSubstantiveInternship } from "./client-profile";
import { classifyFeeStatus } from "./fee-status";
import type { CanonicalProgram, DecisionSignals, GateCheckItem, StudentProfile } from "./types";

const systemOneSchema = z.object({
  experienceFit: z.number().min(0).max(1),
  majorCompatibleProb: z.number().min(0).max(1),
  rationale: z.string().trim().min(1),
  note: z.string().optional(),
});

/**
 * System One Decision Provider abstraction.
 * Priority when DECISION_PROVIDER=auto:
 *   1. TypeSafe AI Jev (`POST /v1/systemone`) if JEV_API_KEY is configured
 *   2. Default AI model adapter (`deepseek-adapter` / `openai-compatible-adapter`) if AI config is present
 *   3. Deterministic local heuristic (`heuristic`) — zero latency, offline safe
 * DECISION_PROVIDER accepts: auto | jev | ai | heuristic (legacy `deepseek` maps to `ai`).
 */
export async function evaluateSystemOne(
  program: CanonicalProgram,
  profile: StudentProfile,
  gates: GateCheckItem[],
  allowRemote = true,
  byok?: AIConfig
): Promise<DecisionSignals> {
  const rawMode = (process.env.DECISION_PROVIDER ?? "auto").toLowerCase();
  const mode =
    rawMode === "deepseek" || rawMode === "model" ? "ai" : rawMode;
  const hasJev = Boolean(process.env.JEV_API_KEY?.trim());
  const hasAI = isAIConfigured() || Boolean(byok);

  if (!allowRemote) {
    return computeLocalHeuristic(program, profile, gates);
  }

  // A personal model (#63) must never silently use Jev or the deployment
  // default model — only the user's own config, then the local heuristic.
  if (byok) {
    try {
      return await callAISystemOneAdapter(program, profile, gates, byok);
    } catch (err) {
      console.warn("[DecisionProvider] BYOK adapter failed, using local heuristic:", err);
      return computeLocalHeuristic(program, profile, gates);
    }
  }

  if (mode === "jev" || (mode === "auto" && hasJev)) {
    try {
      return await callJevApi(program, profile, gates);
    } catch (err) {
      console.warn("[DecisionProvider] Jev call failed, falling back:", err);
    }
  }

  if (mode === "ai" || (mode === "auto" && hasAI)) {
    try {
      return await callAISystemOneAdapter(program, profile, gates);
    } catch (err) {
      console.warn("[DecisionProvider] AI adapter failed, falling back:", err);
    }
  }

  return computeLocalHeuristic(program, profile, gates);
}

async function callJevApi(
  program: CanonicalProgram,
  profile: StudentProfile,
  gates: GateCheckItem[]
): Promise<DecisionSignals> {
  const url = process.env.JEV_BASE_URL || "https://api.typesafe.ai/v1/systemone";
  const model = process.env.JEV_MODEL || "jev-latest";
  const state = JSON.stringify({
    program: {
      name: program.name,
      school: program.schoolNameEn,
      discipline: program.discipline,
      admissions: program.admissions,
      curriculum: program.curriculum.overview.slice(0, 400),
      region: program.region,
      tuitionWan: program.tuition.minWan,
    },
    student: profile,
    ruleGates: gates.map((g) => ({ label: g.label, status: g.status })),
  });

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.JEV_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      state,
      questions: {
        experience_fit: {
          type: "score",
          instructions: "Rate how well the student's internships, research, and coursework fit this program (0 to 1).",
        },
        major_compatible: {
          type: "noul",
          instructions: "Is the student's undergraduate major/prerequisites plausibly eligible for this program?",
        },
        tier: {
          type: "choice",
          options: ["高度适配", "值得争取", "需补硬项", "资料待核"],
          instructions: "Classify the overall fit tier strictly based on ruleGates and factual alignment; never estimate acceptance rate.",
        },
      },
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) throw new Error(`Jev HTTP ${res.status}`);
  const data = await res.json();
  const base = computeLocalHeuristic(program, profile, gates);
  const expScore = clamp01(Number(data?.answers?.experience_fit?.value ?? base.experienceFit));
  const majorProb = clamp01(Number(data?.answers?.major_compatible?.probability ?? base.eligibilityCertainty));
  const choiceTier = data?.answers?.tier?.value as DecisionSignals["tier"] | undefined;

  return {
    ...base,
    provider: "jev",
    model,
    experienceFit: expScore,
    eligibilityCertainty: +(base.eligibilityCertainty * 0.6 + majorProb * 0.4).toFixed(2),
    tier:
      choiceTier && ["高度适配", "值得争取", "需补硬项", "资料待核"].includes(choiceTier)
        ? choiceTier
        : base.tier,
    notes: [...base.notes, "由 TypeSafe AI Jev (System One) 校准概率决策输出"],
  };
}

async function callAISystemOneAdapter(
  program: CanonicalProgram,
  profile: StudentProfile,
  gates: GateCheckItem[],
  byok?: AIConfig
): Promise<DecisionSignals> {
  const config = byok ?? getAIConfig();
  if (!config) throw new Error("默认模型未配置");
  const base = computeLocalHeuristic(program, profile, gates);
  const { object: parsed, provider, model } = await generateAIObjectWith(config, {
    schema: systemOneSchema,
    system: `你是「寻津 · Masters Index」的 System One 决策适配器（模拟 Jev 校准概率判断）。
严格规则：
1. 禁止估算或提及“录取率/上岸概率”。
2. 只能基于传入的 student 与 program 事实做判断，缺失字段标低证据完整度，不把未知算短板。
3. 仅返回 JSON：
{
  "experienceFit": 0到1小数,
  "majorCompatibleProb": 0到1小数,
  "rationale": "一句克制、具体、不夸大的中文适配理由（不超过48字）",
  "note": "可选一句提醒（不超过40字）"
}`,
    prompt: JSON.stringify({
            program: {
              school: program.schoolNameZh || program.schoolNameEn,
              name: program.name,
              discipline: program.discipline,
              degreeType: program.degreeType,
              majorRestriction: program.admissions.majorRestriction.slice(0, 220),
              curriculum: program.curriculum.overview.slice(0, 260),
              lingnanPrep: program.admissions.lingnanPrep.slice(0, 140),
            },
            student: {
              major: profile.eligibility.major,
              prerequisites: profile.eligibility.prerequisites,
              internships: profile.competitiveness.internships,
              research: profile.competitiveness.research,
              careerDirections: profile.preferences.careerDirections,
            },
            gates: gates.map((g) => ({ label: g.label, status: g.status })),}),
    temperature: 0.1,
    timeoutMs: 10000,
  });

  const exp = clamp01(parsed.experienceFit);
  const maj = clamp01(parsed.majorCompatibleProb);
  const mergedElig = +((base.eligibilityCertainty * 0.65 + maj * 0.35)).toFixed(2);
  const tier = deriveTier(
    gates,
    program.verificationStatus,
    mergedElig,
    exp,
    base.preferenceFit
  );

  return {
    ...base,
    provider:
      provider === "deepseek" ? "deepseek-adapter" : "openai-compatible-adapter",
    model,
    experienceFit: +exp.toFixed(2),
    eligibilityCertainty: mergedElig,
    tier,
    rationale: parsed.rationale.trim() || base.rationale,
    notes: parsed.note ? [String(parsed.note)] : base.notes,
  };
}

export function computeLocalHeuristic(
  program: CanonicalProgram,
  profile: StudentProfile,
  gates: GateCheckItem[]
): DecisionSignals {
  const realGates = gates.filter((g) => g.id !== "budget-note" && g.status !== "不适用");
  const passed = realGates.filter((g) => g.status === "符合").length;
  const failed = realGates.filter((g) => g.status === "不符合").length;
  const pending = realGates.filter((g) => g.status === "待核").length;
  const total = Math.max(1, realGates.length);

  const eligibilityCertainty = clamp01(
    (passed * 1.0 + pending * 0.45) / total - failed * 0.22
  );

  // Experience fit based on factual overlap (internships, research, prerequisites, discipline)
  const internships = profile.competitiveness.internships.filter(isSubstantiveInternship);
  const expText = [
    profile.eligibility.major ?? "",
    ...profile.eligibility.prerequisites,
    ...internships.map((i) => `${i.org} ${i.role} ${i.highlight}`),
    ...profile.competitiveness.research,
    ...profile.competitiveness.competitions,
  ]
    .join(" ")
    .toLowerCase();

  let expScore = 0.42;
  if (internships.length > 0) expScore += 0.14;
  if (internships.length >= 2) expScore += 0.08;
  if (internships.some((i) => i.quality === "头部机构")) expScore += 0.06;
  if (profile.competitiveness.research.length > 0) expScore += 0.12;
  if (profile.competitiveness.competitions.length > 0) expScore += 0.06;
  if (profile.competitiveness.overseasExperience) expScore += 0.04;
  if (profile.eligibility.prerequisites.length >= 3) expScore += 0.08;

  const isQuant = /量化|分析|统计|数据|quant|analytics|econometric/.test(
    `${program.discipline} ${program.name}`.toLowerCase()
  );
  const studentQuant = /python|sql|(?<![a-z])r(?![a-z])|计量|统计|微积分|线性代数|量化|数据|行研|建模/.test(expText);
  if (isQuant && studentQuant) expScore += 0.14;
  if (program.kind === "doctoral" && profile.competitiveness.research.length > 0) expScore += 0.12;
  if (program.kind === "doctoral" && profile.competitiveness.research.length === 0) expScore -= 0.15;

  const isFin = /金融|会计|税务|finance|account/.test(`${program.discipline} ${program.name}`.toLowerCase());
  const studentFin = /金融|券商|投行|基金|行研|审计|会计|银行|资管|econ|经济/.test(expText);
  if (isFin && studentFin) expScore += 0.1;

  expScore = clamp01(expScore);

  // Preference fit (ONLY computed when user explicitly filled preferences!)
  const pref = profile.preferences;
  const hasPrefs =
    pref.targetRegions.length > 0 ||
    pref.budgetMaxWan !== null ||
    pref.preferredDurationMaxMonths !== null ||
    pref.careerDirections.length > 0 ||
    (pref.degreePreference && pref.degreePreference.length > 0);

  let preferenceFit: number | null = null;
  let budgetPendingReason: string | null = null;
  if (hasPrefs) {
    let pHits = 0;
    let pTotal = 0;
    if (pref.targetRegions.length > 0) {
      pTotal++;
      if (matchesRegions(pref.targetRegions, program)) pHits++;
    }
    if (pref.budgetMaxWan !== null) {
      const fee = classifyFeeStatus({
        display: program.tuition.display,
        note: program.tuition.note,
        tuitionWan: program.tuition.minWan,
        kind: program.kind,
      });
      const budgetTuition = fee.budgetWan;
      const costWan =
        budgetTuition !== null
          ? pref.budgetIncludeLiving
            ? estimateTotalCostWan(
                budgetTuition,
                estimateAnnualLivingWan(
                  findCityForSchool(program.schoolId, program.country),
                  program.country
                ),
                program.durationMonths
              ).totalWan
            : budgetTuition
          : null;
      if (costWan !== null) {
        pTotal++;
        if (costWan <= pref.budgetMaxWan) pHits++;
      } else {
        budgetPendingReason =
          budgetTuition !== null && program.durationMonths === null
            ? "预算总价待核（学制未知）"
            : fee.budgetPendingReason ?? "预算金额待核（学费未确认）";
      }
    }
    if (pref.preferredDurationMaxMonths !== null && program.durationMonths !== null) {
      pTotal++;
      if (program.durationMonths <= pref.preferredDurationMaxMonths) pHits++;
    }
    if (pref.degreePreference && pref.degreePreference.length > 0) {
      pTotal++;
      const isDoc = program.kind === "doctoral";
      const isRes = program.cultivationType.includes("研究") || program.cultivationType.includes("学硕");
      if (
        (isDoc && pref.degreePreference.includes("直博")) ||
        (isRes && pref.degreePreference.includes("研究型")) ||
        (!isDoc && !isRes && pref.degreePreference.includes("授课型"))
      ) {
        pHits++;
      }
    }
    preferenceFit = pTotal > 0 ? +(pHits / pTotal).toFixed(2) : null;
    if (budgetPendingReason && preferenceFit !== null) {
      preferenceFit = Math.min(preferenceFit, 0.5);
    }
  }

  // Evidence completeness (program verification + key fields)
  let evScore = program.verificationStatus === "已核验" ? 0.55 : 0.25;
  if (program.admissions.ieltsMin || program.admissions.toeflMin || program.teachingLanguage.includes("中文")) evScore += 0.15;
  if (program.tuition.minWan !== null) evScore += 0.1;
  if (program.provenance.ruleCount > 0) evScore += 0.12;
  if (program.provenance.caseCount > 0) evScore += 0.08;
  evScore = clamp01(evScore);

  const tier = deriveTier(gates, program.verificationStatus, eligibilityCertainty, expScore, preferenceFit);

  const parts: string[] = [];
  if (failed === 0 && passed > 0) parts.push(`${passed} 项核心门槛已满足`);
  else if (failed > 0) parts.push(`${failed} 项有明确缺口`);
  else parts.push("关键条件待补充核对");
  if (studentFin && isFin) parts.push("经管/金融经历方向相关");
  if (isQuant && studentQuant) parts.push("数理/量化背景契合");
  if (program.provenance.caseCount > 0) parts.push(`含 ${program.provenance.caseCount} 条去标识案例`);
  if (budgetPendingReason) parts.push(`${budgetPendingReason}，不计入完全命中`);

  return {
    provider: "heuristic",
    eligibilityCertainty: +eligibilityCertainty.toFixed(2),
    experienceFit: +expScore.toFixed(2),
    preferenceFit,
    evidenceCompleteness: +evScore.toFixed(2),
    tier,
    rationale: parts.join(" · "),
    notes:
      program.verificationStatus !== "已核验"
        ? ["项目部分字段仍待二次核验，已避免将缺失信息算作你的短板"]
        : [],
  };
}

function deriveTier(
  gates: GateCheckItem[],
  verificationStatus: string,
  eligibility: number,
  experience: number,
  preference: number | null
): DecisionSignals["tier"] {
  const realFailed = gates.filter(
    (g) => g.id !== "budget-note" && g.status === "不符合"
  ).length;
  const realPassed = gates.filter(
    (g) => g.id !== "budget-note" && g.status === "符合"
  ).length;

  if (realFailed > 0) return "需补硬项";
  if (verificationStatus !== "已核验" && realPassed === 0) return "资料待核";
  const composite =
    preference !== null
      ? eligibility * 0.45 + experience * 0.35 + preference * 0.2
      : eligibility * 0.55 + experience * 0.45;
  if (composite >= 0.7 && realPassed >= 2) return "高度适配";
  if (verificationStatus !== "已核验" && composite < 0.52) return "资料待核";
  return "值得争取";
}

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0.5;
  return Math.max(0, Math.min(1, n));
}

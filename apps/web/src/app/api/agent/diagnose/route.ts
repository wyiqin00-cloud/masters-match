import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  classifyAIError,
  generateAIObject,
  generateAIObjectWith,
  isAIConfigured,
  resolveBYOKOverride,
} from "@/lib/ai";
import { getData } from "@/lib/data";
import { classifyFeeStatus } from "@/lib/fee-status";
import { findCityForSchool } from "@/lib/agent/cities";
import { discoverPrograms } from "@/lib/match-engine";
import { slotsToStudentProfile } from "@/lib/agent/profile-parser";
import { sanitizeAgentText } from "@/lib/agent/guardrails";
import { checkRateLimit } from "@/lib/agent/rate-limit";
import { parseRequest } from "@/lib/agent/request";
import { AgentDiagnoseRequestSchema } from "@/lib/agent/schemas";
import { pickTierBuckets } from "@/lib/agent/tier-buckets";
import {
  classifyProgramTier,
  deriveStudentStrengthSignals,
} from "@/lib/tiering";
import type { AgentDiagnosisPayload } from "@/lib/agent/types";

const gapSchema = z.object({
  biggestGap: z.string().trim().min(1),
  gapAction: z.string().trim().min(1),
  firstPriority: z.string().trim().min(1),
  priorityReason: z.string().trim().min(1),
});


export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, { scope: "agent-diagnose", limit: 15, windowMs: 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "诊断请求过于频繁，请稍后再试" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  try {
    const parsedReq = await parseRequest(req, AgentDiagnoseRequestSchema, "请求参数无效");
    if (!parsedReq.ok) return parsedReq.response;
    const byok = resolveBYOKOverride(parsedReq.data.byok);
    if (parsedReq.data.byok != null && !byok) {
      return NextResponse.json({ error: "个人模型配置无效，请重新核对设置。" }, { status: 400 });
    }
    const slots = parsedReq.data.slots;
    const profile = slotsToStudentProfile(slots);
    const { cases, schoolById, programById } = getData();

    // Run our shared deterministic discovery engine across all 1,051 programs!
    const disc = discoverPrograms(profile, { limit: getData().programs.length });
    const pool = disc.active;

    // Filter softly by lifestyle preferences if filled (keep city tags attached!)
    const wantsNoCar = /必须公交|不用买车|地铁/.test(slots.car_need ?? "");
    const wantsBigCity = /大城市/.test(slots.city_size_pref ?? "");
    const targetMajorKw = (slots.target_major ?? "").toLowerCase();

    const enriched = pool.map((r) => {
      const cityInfo = findCityForSchool(r.program.schoolId, r.program.country);
      const regionMatch =
        profile.preferences.targetRegions.length === 0 ||
        profile.preferences.targetRegions.includes(r.program.region);
      const disciplineHit =
        !targetMajorKw ||
        targetMajorKw.includes("不确定") ||
        (targetMajorKw.includes("金融") && r.program.discipline.includes("金融")) ||
        (targetMajorKw.includes("经济") && r.program.discipline.includes("经济")) ||
        (targetMajorKw.includes("管理") && r.program.discipline.includes("管理")) ||
        (targetMajorKw.includes("分析") && r.program.discipline.includes("分析")) ||
        (targetMajorKw.includes("会计") && r.program.discipline.includes("会计"));
      const lifestylePenalty =
        (wantsNoCar && cityInfo?.carNeeded === "建议或需要开车" ? 1 : 0) +
        (wantsBigCity && cityInfo?.citySize === "大学城/小城" ? 1 : 0);

      return { r, cityInfo, regionMatch, disciplineHit, lifestylePenalty };
    });

    const preferred = enriched.filter((e) => e.regionMatch && e.disciplineHit);
    const working = preferred.length >= 9 ? preferred : enriched.filter((e) => e.regionMatch);
    const finalPool = working.length >= 6 ? working : enriched;

    // Shared tiering model separates hard-gate blockage from competition tier (NO acceptance rate!)
    const studentStrength = deriveStudentStrengthSignals({
      undergradSchool: profile.eligibility.undergradSchool,
      gpa: profile.competitiveness.gpa,
      gpaScale: profile.competitiveness.gpaScale,
      ieltsOverall: profile.eligibility.ieltsOverall,
      toeflOverall: profile.eligibility.toeflOverall,
      internshipCount: profile.competitiveness.internships.length,
    });

    const tierOf = (e: (typeof enriched)[number]) =>
      classifyProgramTier({
        schoolId: e.r.program.schoolId,
        qsRank: e.r.program.qsRank,
        testPolicy: e.r.program.testPolicy,
        failedGates: e.r.failedGates,
        student: studentStrength,
      });

    const sortedPool = [...finalPool].sort((a, b) => {
      const ta = tierOf(a);
      const tb = tierOf(b);
      if (tb.selectivity !== ta.selectivity) return tb.selectivity - ta.selectivity;
      return b.r.signals.eligibilityCertainty - a.r.signals.eligibilityCertainty;
    });

    // 保底 is never padded with programs that fail a hard gate: those stay in 冲刺 as 补齐后申.
    const picked = pickTierBuckets(sortedPool, tierOf);
    const { reach, match, safety } = picked;

    const toCard = (
      entry: (typeof finalPool)[number],
      tierLabel: "冲刺" | "匹配" | "保底",
      backfilled = false
    ) => {
      const fee = classifyFeeStatus({
        display: entry.r.program.tuitionDisplay,
        tuitionWan: entry.r.program.tuitionWan,
        kind: entry.r.program.kind,
      });
      const blocked = tierOf(entry).hardGateBlocked;
      return {
      id: entry.r.program.id,
      name: entry.r.program.name,
      schoolName: entry.r.program.schoolNameZh || entry.r.program.schoolNameEn,
      region: entry.r.program.region,
      country: entry.r.program.country,
      tuitionDisplay: fee.displayText,
      feeStatus: fee.kind,
      feeBadgeLabel: fee.badgeLabel,
      durationText:
        entry.r.program.durationText &&
        !/待核验：|原始资料/.test(entry.r.program.durationText)
          ? entry.r.program.durationText
          : "学制待核",
      deadlineStatus: entry.r.program.deadlineStatus,
      verificationStatus: entry.r.program.verificationStatus,
      whyTier:
        tierLabel === "冲刺"
          ? blocked && entry.r.keyBlocker
            ? `存在待补硬项：${entry.r.keyBlocker}`
            : `院校/标化要求较高，建议按高标准准备`
          : tierLabel === "匹配"
            ? `${entry.r.summaryReason}${entry.cityInfo ? ` · ${entry.cityInfo.city}` : ""}`
            : backfilled
              ? "当前条件下保底项不足，以门槛相对友好的可选项目补位"
              : "标化要求相对友好或条件核对较清晰，可作缓冲",
      advice: blocked
          ? ("补齐后申" as const)
          : entry.r.program.verificationStatus !== "已核验"
            ? ("谨慎考虑" as const)
            : ("建议申" as const),
      sourceUrl: entry.r.program.sourceUrl,
      sourceIds: entry.r.program.sourceIds,
      cityInfo: entry.cityInfo,
      caseCount: entry.r.program.caseCount,
      };
    };

    // Avoid list: MUST exclude programs already shown in Reach / Match / Safety!
    const shownIds = new Set([...reach, ...match, ...safety].map((e) => e.r.program.id));
    const avoidCandidates = enriched.filter((e) => {
      if (shownIds.has(e.r.program.id)) return false;
      const overBudget =
        profile.preferences.budgetMaxWan !== null &&
        e.r.program.tuitionWan !== null &&
        e.r.program.tuitionWan > profile.preferences.budgetMaxWan;
      const carConflict = wantsNoCar && e.cityInfo?.carNeeded === "建议或需要开车";
      const bigCityConflict = wantsBigCity && e.cityInfo?.citySize === "大学城/小城";
      const quantRisk =
        /math|quant|financial engineering|计量|量化/i.test(e.r.program.name) &&
        (!slots.courses || /偏文科|没修/.test(slots.courses));
      return overBudget || carConflict || bigCityConflict || quantRisk;
    });
    const avoidList = avoidCandidates.slice(0, 3).map((e) => {
      const reasons: string[] = [];
      if (
        profile.preferences.budgetMaxWan !== null &&
        e.r.program.tuitionWan !== null &&
        e.r.program.tuitionWan > profile.preferences.budgetMaxWan
      ) {
        reasons.push(`估算学费 ${e.r.program.tuitionDisplay}，高于预算 ¥${profile.preferences.budgetMaxWan}万`);
      }
      if (wantsNoCar && e.cityInfo?.carNeeded === "建议或需要开车") {
        reasons.push(`${e.cityInfo.city}较依赖开车，与你对公共交通的偏好冲突`);
      }
      if (wantsBigCity && e.cityInfo?.citySize === "大学城/小城") {
        reasons.push(`${e.cityInfo.city}偏学术小镇，实习/商圈密度不如大城市`);
      }
      if (
        /math|quant|financial engineering|计量|量化/i.test(e.r.program.name) &&
        (!slots.courses || /偏文科|没修/.test(slots.courses))
      ) {
        reasons.push(`课程数理/量化强度很高，尚未确认先修课是否足够支撑`);
      }
      return {
        id: e.r.program.id,
        name: e.r.program.name,
        schoolName: e.r.program.schoolNameZh || e.r.program.schoolNameEn,
        reason: reasons.join("；"),
        sourceUrl: e.r.program.sourceUrl,
      };
    });

    // Only confirmed links to the selected programs are comparable.
    const pickedIds = new Set([...reach, ...match, ...safety].map((x) => x.r.program.id));
    const matchedCases = cases
      .filter((c) => c.isProgramCase && pickedIds.has(c.programId))
      .slice(0, 4)
      .map((c) => ({
        id: c.id,
        school: schoolById.get(c.schoolId)?.nameZh || schoolById.get(c.schoolId)?.nameEn || c.schoolId,
        program: programById.get(c.programId)?.name || "相关项目",
        background: c.undergraduateBackground || "公开记录",
        summary: `${c.thirdParty ? "第三方来源 · 非校方确认 · " : ""}${c.verificationStatus} · ${c.summary}`,
        sourceId: c.sourceIds[0] || "",
      }));

    // Deterministic baseline gap & 3-month priority
    let biggestGap = "语言或标化尚未出分";
    let gapAction = "先对照目标档位的最低分要求排考试时间表，避免赶不上首轮。";
    let firstPriority = "考出达标语言成绩（雅思/托福）";
    let priorityReason = "语言未过线会直接影响初筛和换取正式录取，最难靠文书弥补。";
    const secondary = ["核对目标项目的先修课缺口", "整理 1 段最相关实习/课程项目细节"];

    if (!slots.language || /还没考/.test(slots.language)) {
      biggestGap = "语言成绩尚未出分";
    } else if (/偏文科|没修/.test(slots.courses ?? "")) {
      biggestGap = "数理 / 量化先修课偏弱";
      gapAction = "若冲金融/量化/商业分析，建议补微积分、线代、统计或 Python 课程记录；否则优先考虑不限先修的 MiM / 交叉管理项目。";
      firstPriority = "补齐先修课证明或调整到邻近友好专业";
      priorityReason = "硬性学分要求很难临时靠实习绕开。";
    } else if (!slots.internships || /暂时没有|没有/.test(slots.internships)) {
      biggestGap = "缺乏直接相关的实习或项目经历";
      gapAction = "用 1 段短期行研/咨询/财务实习，或深挖一个带数据和结果的课程项目替代。";
      firstPriority = "补 1 段可量化的实习或实证项目";
      priorityReason = "既能支撑申请竞争力，也是后续写文书的核心素材。";
    } else if (/3\.0|3\.1|3\.2|78|80/.test(slots.gpa ?? "")) {
      biggestGap = "GPA 处于偏弱区间";
      gapAction = "优先看重整体评估或接受高分 GMAT/GRE 弥补的项目，同时合理拉开冲刺和保底梯度。";
      firstPriority = "拉高当学期核心课成绩 + 评估是否考 GMAT/GRE";
      priorityReason = "学校硬线之外，高标化和上升趋势是最直接的佐证。";
    }

    const matchingCountries = Array.from(
      new Set([...reach, ...match, ...safety].map((e) => e.r.program.country))
    );

    let providerUsed: AgentDiagnosisPayload["provider"] = "deterministic";
    let aiModel: string | null = null;
    let byokErrorNote: string | null = null;
    if (parsedReq.data.useRemoteAI !== false && (byok || isAIConfigured())) {
      try {
        const gapCommon = {
          schema: gapSchema,
          system: `你是「寻津」的申请诊断引擎。严禁抒情套话（禁用别慌/太正常了/贴心/加油），严禁估算录取率。只基于给定槽位简明输出 JSON：
{
  "biggestGap": "不超过24字",
  "gapAction": "不超过60字",
  "firstPriority": "不超过20字",
  "priorityReason": "不超过48字"
}`,
          prompt: JSON.stringify({ slots, defaultGap: biggestGap }),
          temperature: 0.2,
          timeoutMs: 10000,
        };
        const { object: parsed, provider, model } = byok
          ? await generateAIObjectWith(byok, gapCommon)
          : await generateAIObject(gapCommon);
        biggestGap = parsed.biggestGap;
        gapAction = parsed.gapAction;
        firstPriority = parsed.firstPriority;
        priorityReason = parsed.priorityReason;
        providerUsed = provider;
        aiModel = model;
      } catch (err) {
        // The deterministic buckets stay valid; only the AI summary layer is
        // skipped — never swapped to the deployment model (#63).
        if (byok) {
          byokErrorNote = `个人模型摘要生成失败：${classifyAIError(err).label}，已保留规则诊断结果。`;
        }
      }
    }

    const payload: AgentDiagnosisPayload = {
      biggestGap,
      gapAction,
      threeMonthPriority: {
        first: firstPriority,
        reason: priorityReason,
        secondary,
      },
      buckets: [
        { label: "冲刺", items: reach.map((e) => toCard(e, "冲刺")) },
        { label: "匹配", items: match.map((e) => toCard(e, "匹配")) },
        {
          label: "保底",
          items: safety.map((e) => toCard(e, "保底", picked.backfilled.has(e))),
        },
      ],
      avoidList,
      conflictOptions: [
        {
          title: "降一档学校，保专业对口",
          desc: "保持目标学科与课程训练，把学校范围放宽到匹配和保底档，提升整体稳妥度。",
          nextPrompt: "帮我按专业对口优先，放宽学校档次再筛一轮",
        },
        {
          title: "保学校档次，换邻近友好专业",
          desc: "改申同校不限背景或量化要求更低的管理 / MiM / 交叉方向，兼顾学校平台。",
          nextPrompt: "帮我看同档学校里对跨专业更友好的项目",
        },
        {
          title: "补背景或延后一年再申",
          desc: "如果年级还早或愿意 gap，优先修完核心先修课、考出高标化并补一段相关实习。",
          nextPrompt: "如果我要补背景，接下来应该修什么课、补哪类实习？",
        },
      ],
      comparableCases: matchedCases,
      caseNote:
        matchedCases.length > 0
          ? "以上为仓库内已去标识的项目升学记录，含第三方自报和机构披露。当前案例库不包含拒信对照样本，不能据此推算录取率。"
          : "当前选出的项目暂无录入可比案例（也没有拒信对照样本），判断主要依据官方要求字段。",
      unresolvedRisks: [
        "官网招生要求、轮次日期和学费可能随时调整，递交前需点回原页二次确认。",
        "面试临场表现、文书真实度与推荐信分量无法由数据库提前量化。",
        "签证政策、国际形势和当年申请人数波动属于外部变量。",
        "当前库内尚无全量拒信样本，不提供录取率百分比预测。",
      ],
      profileSnapshot: slots,
      matchingCountries,
      provider: providerUsed,
      model: aiModel,
      byokError: byokErrorNote ?? undefined,
    };

    return NextResponse.json(payload);
  } catch (err) {
    console.error("[/api/agent/diagnose]");
    return NextResponse.json({ error: "诊断生成失败" }, { status: 500 });
  }
}

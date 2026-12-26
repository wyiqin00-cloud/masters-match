import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  classifyAIError,
  generateAIObject,
  generateAIObjectWith,
  isAIConfigured,
  resolveBYOKOverride,
} from "@/lib/ai";
import type { SandboxEvaluation, SandboxState } from "@/lib/agent/sandbox";

const SYSTEM_PROMPT = `你是「寻津」的沙盘解说员（说话直白、犀利、真能“指点迷津”的岭南红灰小狮子）。
场景：用户刚在选校沙盘里做了一个动作（选了 A 还是 B、点了太贵/太冲/不喜欢、或拉动滑杆），你**绝对不要向用户提问**，只输出 **1 句锐评/点拨**（28–68字）：
- 点破这个动作暴露的真实优先级和隐藏代价（如：放弃排名省下来的预算、一年制没有暑期实习缓冲、某地区需要额外准备 GMAT/GRE、非欧盟留当地工签门槛等）。
- 不要虚构录取率。不要用套话（禁用：别慌、太正常了、贴心、小手卡、抽屉、梦想之旅、开启旅程、加油哦、完全没关系、底子挺扎实的）。
- 只返回严格 JSON：{ "insight": "...", "inferred_pref": "4-10字简短偏好结论（可选）" }`;

const insightSchema = z.object({
  insight: z.string().trim().min(1),
  inferred_pref: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const state = body?.state as SandboxState | undefined;
    const evalData = body?.evaluation as Partial<SandboxEvaluation> | undefined;
    const actionSummary = String(body?.actionSummary ?? "").trim();
    const byok = resolveBYOKOverride(body?.byok);

    if ((!byok && !isAIConfigured()) || !actionSummary) {
      return NextResponse.json({
        insight: evalData?.insight ?? "候选池已按你的动作重算，可以继续下一组对比。",
        provider: "heuristic",
      });
    }

    try {
      const insightCommon = {
        schema: insightSchema,
        system: SYSTEM_PROMPT,
        prompt: JSON.stringify({
          baseline: state
            ? {
                school:
                  state.school === "其他"
                    ? state.customSchool || "其他本科"
                    : "中山大学",
                gpaBand: state.gpaBand,
                language: state.language,
                hasInternship: state.hasInternship,
                discipline: state.discipline,
                rankingFloor:
                  state.rankingFloor === 999 ? "不限" : `QS ${state.rankingFloor}`,
                budgetWan: state.budgetWan === 999 ? "不限" : `${state.budgetWan}万`,
                includeLiving: state.includeLiving,
                careerGoal: state.careerGoal,
                regionFilter: state.regionFilters?.join("、") || state.regionFilter,
              }
            : null,
          action: actionSummary,
          pool_snapshot: evalData
            ? {
                matched: evalData.matchedCount,
                unknownFee: evalData.unknownFeeCount,
                overBudget: evalData.overBudgetCount,
                tiers: evalData.tiers,
                gmatRequired: evalData.gmatRequiredInPool,
                topCountries: evalData.topCountries,
              }
            : null,
          past_preferences: state?.preferences?.slice(-4) ?? [],
        }),
        temperature: 0.35,
        timeoutMs: 9000,
      };
      const { object: parsed, provider, model } = byok
        ? await generateAIObjectWith(byok, insightCommon)
        : await generateAIObject(insightCommon);

      return NextResponse.json({
        insight: parsed.insight,
        inferred_pref:
          typeof parsed.inferred_pref === "string" && parsed.inferred_pref.trim()
            ? parsed.inferred_pref.trim()
            : undefined,
        provider,
        model,
      });
    } catch (err) {
      console.warn("[/api/sandbox/insight]", err);
      return NextResponse.json({
        insight:
          evalData?.insight ?? "已按你的取舍更新候选池，可以继续下一组对比或看结论。",
        provider: "fallback",
        reason: classifyAIError(err).label,
        byokError: byok
          ? "个人模型锐评生成失败，已显示规则摘要；不会自动改用其他模型。"
          : undefined,
      });
    }
  } catch (err) {
    console.warn("[/api/sandbox/insight]", err);
    return NextResponse.json({
      insight: "已按你的取舍更新候选池，可以继续下一组对比或看结论。",
      provider: "fallback",
    });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { normalizeStudentProfile } from "@/lib/client-profile";
import {
  evaluateHomeFlow,
  summarizeEvaluationDiff,
} from "@/lib/home-flow/route-engine";
import type {
  HomeTurnRequest,
  HomeTurnResponse,
} from "@/lib/home-flow/types";
import type { PreferenceSignal, StudentProfile } from "@/lib/types";

function applyStructuredAnswer(
  profile: StudentProfile,
  questionKey: string,
  value: string,
  label: string,
  questionText: string
): {
  nextProfile: StudentProfile;
  confirmedLabel: string;
  signal: PreferenceSignal | null;
} {
  const next = normalizeStudentProfile(profile);
  next.confirmed = true;
  next.fieldStatus = { ...(next.fieldStatus ?? {}) };
  next.constraints = { ...(next.constraints ?? {
    budgetWan: next.preferences.budgetMaxWan,
    budgetScope: null,
    budgetStrictness: null,
    intake: null,
    excludedRegions: [],
    durationLimit: null,
  }) };
  next.negotiablePreferences = { ...(next.negotiablePreferences ?? {
    priorityFocus: null,
    preferenceSignals: [],
  }) };

  let confirmedLabel = label || value;
  let signal: PreferenceSignal | null = null;

  if (value === "unsure") {
    return {
      nextProfile: next,
      confirmedLabel: `${questionKey === "budget_scope" ? "预算口径" : "该项"}暂不确定（保持开放）`,
      signal: null,
    };
  }

  switch (questionKey) {
    case "budget_scope": {
      if (value === "total" || value === "tuition_only") {
        next.constraints.budgetScope = value;
        next.fieldStatus["constraints.budgetScope"] = "confirmed";
        confirmedLabel =
          value === "total" ? "预算口径：学费 + 生活费全程总计" : "预算口径：仅算学费";
      }
      break;
    }
    case "budget_strictness": {
      if (value === "approx" || value === "hard_cap") {
        next.constraints.budgetStrictness = value;
        next.fieldStatus["constraints.budgetStrictness"] = "confirmed";
        confirmedLabel =
          value === "hard_cap" ? "预算为硬性上限" : "预算为大约参考范围";
      }
      break;
    }
    case "prerequisites": {
      if (value === "minimal") {
        next.eligibility.prerequisites = [];
        next.fieldStatus["eligibility.prerequisites"] = "confirmed";
        confirmedLabel = "数理与编程先修课较少";
      } else {
        const list = value
          .split(/[,，、\s]+/)
          .map((x) => x.trim())
          .filter(Boolean);
        next.eligibility.prerequisites = list;
        next.fieldStatus["eligibility.prerequisites"] = "confirmed";
        confirmedLabel = `已修先修课：${list.join("、")}`;
      }
      break;
    }
    case "regions": {
      const regs = value
        .split(/[,，、\s]+/)
        .map((x) => x.trim())
        .filter(Boolean);
      next.preferences.targetRegions = regs;
      next.fieldStatus["preferences.targetRegions"] = "confirmed";
      confirmedLabel = `优先地区：${regs.join("、")}`;
      break;
    }
    case "duration": {
      if (
        value === "prefer_1yr" ||
        value === "max_1yr" ||
        value === "prefer_2yr"
      ) {
        next.constraints.durationLimit = value;
        next.preferences.preferredDurationMaxMonths =
          value === "prefer_2yr" ? 24 : 15;
        next.fieldStatus["constraints.durationLimit"] = "confirmed";
        confirmedLabel =
          value === "max_1yr"
            ? "硬性限制：最多一年制"
            : value === "prefer_1yr"
              ? "偏好一年制（可看两年制）"
              : "偏好两年制";

        if (value === "prefer_1yr" || value === "prefer_2yr") {
          signal = {
            id: `sig-duration-${Date.now()}`,
            dimension: "学制取舍",
            preferredLabel: value === "prefer_1yr" ? "一年制优先" : "两年制优先",
            summary:
              value === "prefer_1yr"
                ? "你刚才优先选择了更紧凑的一年制节奏，我暂时把一年制项目排在前面。"
                : "你刚才优先选择了两年制缓冲期，我暂时把两年制项目排在前面。",
            sourceQuestion: questionText,
            status: "inferred",
          };
          next.negotiablePreferences.preferenceSignals = [
            ...(next.negotiablePreferences.preferenceSignals ?? []),
            signal,
          ];
        }
      }
      break;
    }
    case "priority_focus": {
      if (
        value === "curriculum" ||
        value === "prestige" ||
        value === "career"
      ) {
        next.negotiablePreferences.priorityFocus = value;
        next.fieldStatus["negotiablePreferences.priorityFocus"] = "confirmed";
        const labelMap = {
          curriculum: "课程内容与技能契合",
          prestige: "学校整体知名度/排名",
          career: "就业去向与实习支持",
        };
        confirmedLabel = `排序优先：${labelMap[value]}`;
        signal = {
          id: `sig-focus-${Date.now()}`,
          dimension: "核心取舍",
          preferredLabel: labelMap[value],
          summary: `你刚才选择了「${labelMap[value]}」，我暂时把它放在推荐排序的前面。`,
          sourceQuestion: questionText,
          status: "inferred",
        };
        next.negotiablePreferences.preferenceSignals = [
          ...(next.negotiablePreferences.preferenceSignals ?? []),
          signal,
        ];
      }
      break;
    }
    case "english": {
      if (value === "未考") {
        next.eligibility.englishTest = "未考";
        next.fieldStatus["eligibility.englishTest"] = "confirmed";
        confirmedLabel = "英语尚未考试";
      } else if (value.startsWith("IELTS:")) {
        const score = parseFloat(value.split(":")[1] ?? "6.5");
        next.eligibility.englishTest = "IELTS";
        next.eligibility.ieltsOverall = Number.isNaN(score) ? 6.5 : score;
        next.fieldStatus["eligibility.englishTest"] = "confirmed";
        confirmedLabel = `雅思 ${next.eligibility.ieltsOverall}`;
      }
      break;
    }
  }

  return { nextProfile: next, confirmedLabel, signal };
}

function applyFreeTextHeuristic(
  profile: StudentProfile,
  freeText: string,
  questionKey?: string
): {
  nextProfile: StudentProfile;
  confirmedLabel: string;
} {
  const next = normalizeStudentProfile(profile);
  next.confirmed = true;
  next.fieldStatus = { ...(next.fieldStatus ?? {}) };
  next.constraints = { ...(next.constraints ?? {
    budgetWan: next.preferences.budgetMaxWan,
    budgetScope: null,
    budgetStrictness: null,
    intake: null,
    excludedRegions: [],
    durationLimit: null,
  }) };
  next.goals = { ...(next.goals ?? {
    targetDegree: null,
    primaryGoal: null,
    targetDisciplines: [],
    goalNote: null,
  }) };

  const updates: string[] = [];

  // Budget detection
  const budgetM = freeText.match(/(\d{2,3})\s*万/);
  if (budgetM) {
    const val = parseInt(budgetM[1], 10);
    if (val >= 5 && val <= 200) {
      next.constraints.budgetWan = val;
      next.preferences.budgetMaxWan = val;
      next.fieldStatus["constraints.budgetWan"] = "confirmed";
      updates.push(`预算 ${val} 万`);
    }
  }
  if (/不能超|最多|硬上限|封顶/.test(freeText)) {
    next.constraints.budgetStrictness = "hard_cap";
    updates.push("预算为硬性上限");
  } else if (/大约|左右|浮动/.test(freeText)) {
    next.constraints.budgetStrictness = "approx";
    updates.push("预算为大约参考");
  }

  // Regions
  const regs: string[] = [];
  if (/欧洲|英国|欧陆|荷兰|德国|法国/.test(freeText)) regs.push("欧洲");
  if (/香港|港三|HK/i.test(freeText)) regs.push("香港");
  if (/新加坡|NUS|NTU/i.test(freeText)) regs.push("新加坡");
  if (/澳洲|澳大利亚|悉尼|墨尔本/.test(freeText)) regs.push("澳洲");
  if (/北美|美国|加拿大/.test(freeText)) regs.push("北美");
  if (/大陆|国内/.test(freeText)) regs.push("大陆");
  if (regs.length > 0 && !/不去|排除|不要/.test(freeText)) {
    next.preferences.targetRegions = Array.from(
      new Set([...next.preferences.targetRegions, ...regs])
    );
    updates.push(`意向地区：${regs.join("、")}`);
  }

  // IELTS / TOEFL
  const ieltsM = freeText.match(/(?:雅思|IELTS)\s*([5-8](?:\.[05])?)/i);
  if (ieltsM) {
    next.eligibility.englishTest = "IELTS";
    next.eligibility.ieltsOverall = parseFloat(ieltsM[1]);
    updates.push(`雅思 ${ieltsM[1]}`);
  } else if (/还没考|未考|没考语言/.test(freeText)) {
    next.eligibility.englishTest = "未考";
    updates.push("语言尚未考试");
  }

  // Prerequisites
  const courses = ["微积分", "线代", "线性代数", "概率", "统计", "计量", "Python", "R", "Stata", "SQL"];
  const hitCourses = courses.filter((c) =>
    new RegExp(c, "i").test(freeText)
  );
  if (hitCourses.length > 0) {
    next.eligibility.prerequisites = Array.from(
      new Set([...next.eligibility.prerequisites, ...hitCourses])
    );
    updates.push(`先修课：${hitCourses.join("、")}`);
  }

  // Fallback: record goal note or pending confirmation
  if (updates.length === 0 && questionKey === "prerequisites") {
    next.eligibility.prerequisites = [freeText.slice(0, 30)];
    updates.push(`先修课补充：${freeText.slice(0, 20)}`);
  } else if (updates.length === 0) {
    next.goals.goalNote = next.goals.goalNote
      ? `${next.goals.goalNote}；${freeText.slice(0, 40)}`
      : freeText.slice(0, 60);
    updates.push(`补充说明：「${freeText.slice(0, 24)}」`);
  }

  return {
    nextProfile: next,
    confirmedLabel: updates.join("、"),
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as HomeTurnRequest;
    const baseProfile = normalizeStudentProfile(body.profile);
    const askedKeys = Array.isArray(body.askedKeys)
      ? [...body.askedKeys]
      : [];

    if (body.action === "confirm_signal" || body.action === "reject_signal") {
      const next = normalizeStudentProfile(baseProfile);
      const signals = next.negotiablePreferences?.preferenceSignals ?? [];
      next.negotiablePreferences = {
        ...(next.negotiablePreferences ?? {
          priorityFocus: null,
          preferenceSignals: [],
        }),
        preferenceSignals: signals.map((s) =>
          s.id === body.signalId
            ? {
                ...s,
                status:
                  body.action === "confirm_signal" ? "confirmed" : "rejected",
              }
            : s
        ),
      };
      if (body.action === "reject_signal") {
        // Reset priorityFocus if the rejected signal was about focus
        const rejected = signals.find((s) => s.id === body.signalId);
        if (rejected?.dimension === "核心取舍") {
          next.negotiablePreferences.priorityFocus = null;
        }
        if (rejected?.dimension === "学制取舍" && next.constraints) {
          next.constraints.durationLimit = null;
        }
      }
      const evaluation = evaluateHomeFlow(next, askedKeys);
      return NextResponse.json<HomeTurnResponse>({
        profile: next,
        evaluation,
        changeSummary:
          body.action === "confirm_signal"
            ? "已确认这条偏好理解，后续排序会继续参考。"
            : "已撤回这条暂定偏好，路线排序已恢复中立。",
        routesChanged: body.action === "reject_signal",
        preferenceConfirmationPrompt: null,
        aiStatus: "offline",
      });
    }

    let nextProfile = baseProfile;
    let confirmedLabel = "";
    let signal: PreferenceSignal | null = null;

    if (body.currentQuestion && body.selectedOption) {
      if (!askedKeys.includes(body.currentQuestion.key)) {
        askedKeys.push(body.currentQuestion.key);
      }
      const res = applyStructuredAnswer(
        baseProfile,
        body.currentQuestion.key,
        body.selectedOption.value,
        body.selectedOption.label,
        body.currentQuestion.question
      );
      nextProfile = res.nextProfile;
      confirmedLabel = res.confirmedLabel;
      signal = res.signal;
    } else if (body.freeText?.trim()) {
      if (body.currentQuestion && !askedKeys.includes(body.currentQuestion.key)) {
        askedKeys.push(body.currentQuestion.key);
      }
      const res = applyFreeTextHeuristic(
        baseProfile,
        body.freeText.trim(),
        body.currentQuestion?.key
      );
      nextProfile = res.nextProfile;
      confirmedLabel = res.confirmedLabel;
    }

    const evaluation = evaluateHomeFlow(nextProfile, askedKeys);
    const diff = summarizeEvaluationDiff(
      body.previousEvaluation,
      evaluation,
      confirmedLabel || "当前条件"
    );

    return NextResponse.json<HomeTurnResponse>({
      profile: nextProfile,
      evaluation,
      changeSummary: diff.summary,
      routesChanged: diff.routesChanged,
      preferenceConfirmationPrompt: signal
        ? {
            signalId: signal.id,
            summary: signal.summary,
            sourceQuestion: signal.sourceQuestion,
          }
        : null,
      aiStatus: process.env.DEEPSEEK_API_KEY?.trim() ? "ok" : "offline",
    });
  } catch (err) {
    console.error("[/api/home/turn]", err);
    return NextResponse.json(
      { error: "处理回答失败，你的已选信息已保留，请重试。" },
      { status: 500 }
    );
  }
}

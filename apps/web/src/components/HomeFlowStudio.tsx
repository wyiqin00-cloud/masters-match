"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { useApp } from "./AppContext";
import { normalizeStudentProfile } from "@/lib/client-profile";
import { onRevealed } from "@/lib/opening";
import { VintageGlobe } from "./VintageGlobe";
import type { AtlasSchoolItem } from "@/lib/geo";
import type {
  AcademicStage,
  BudgetScope,
  BudgetStrictness,
  GpaBand,
  PrimaryGoal,
  StudentProfile,
  TargetDegree,
} from "@/lib/types";
import type {
  FollowUpOption,
  HomeEvaluation,
  HomeTurnResponse,
  RouteOption,
} from "@/lib/home-flow/types";
import { cn } from "@/lib/utils";

interface Props {
  atlasSchools: AtlasSchoolItem[];
}

const MAJOR_PRESETS = [
  "金融学",
  "经济学",
  "数字经济",
  "会计学",
  "工商管理 / 管理学",
  "商业分析 / 数据科学",
  "国际商务 / 市场营销",
  "其他经管 / 跨专业",
];

const STAGE_OPTIONS: AcademicStage[] = [
  "大一",
  "大二",
  "大三",
  "大四",
  "已毕业/在职",
];

const GPA_BAND_OPTIONS: { value: GpaBand; label: string }[] = [
  { value: "90+", label: "90+ / 3.8+" },
  { value: "85-90", label: "85–90 / 3.5–3.8" },
  { value: "80-85", label: "80–85 / 3.2–3.5" },
  { value: "<80", label: "80 以下 / 3.2 以下" },
];

const BUDGET_PRESETS = [
  { wan: 25, label: "25 万以内" },
  { wan: 30, label: "约 30 万" },
  { wan: 45, label: "约 45 万" },
  { wan: 60, label: "约 60 万" },
  { wan: 80, label: "80 万及以上" },
];

const INTAKE_OPTIONS = ["2027 秋", "2028 秋", "毕业后一年内", "暂未确定"];

const FOLIO_VERSES = [
  { line: "长风破浪会有时，直挂云帆济沧海。", source: "李白 ·《行路难》" },
  { line: "博观而约取，厚积而薄发。", source: "苏轼 ·《稼说送张琥》" },
  { line: "欲穷千里目，更上一层楼。", source: "王之涣 ·《登鹳雀楼》" },
  { line: "路漫漫其修远兮，吾将上下而求索。", source: "屈原 ·《离骚》" },
  { line: "男儿何不带吴钩，收取关山五十州。", source: "李贺 ·《南园十三首》" },
  { line: "莫愁前路无知己，天下谁人不识君。", source: "高适 ·《别董大》" },
];

const PRIMARY_GOAL_OPTIONS: {
  id: PrimaryGoal;
  label: string;
  desc: string;
  defaultDegree: TargetDegree;
}[] = [
  {
    id: "deepen_major",
    label: "沿着现在的专业继续深入",
    desc: "巩固现有学科优势，衔接对应硕士项目",
    defaultDegree: "master",
  },
  {
    id: "pivot_direction",
    label: "转向一个新的专业或职业方向",
    desc: "看重转专业友好度与跨背景课程设置",
    defaultDegree: "master",
  },
  {
    id: "career_boost",
    label: "增加相关工作机会",
    desc: "优先考虑实践导向、实习资源与求职认可度",
    defaultDegree: "master",
  },
  {
    id: "future_phd",
    label: "为研究或未来读博做准备",
    desc: "本次先申请硕士积累研究基础（若本次直接申博可在下方切换）",
    defaultDegree: "master_then_phd",
  },
  {
    id: "explore",
    label: "还没想清楚，想先看看可能性",
    desc: "保留开放选项，先看不同方向的可行路径与代价",
    defaultDegree: "undecided",
  },
];

function shortStatusLabel(
  feasibility: RouteOption["programs"][number]["feasibility"],
  missingFromUser: string[]
): string {
  if (feasibility === "已提供的信息满足已核对要求") return "条件吻合";
  if (feasibility === "有明确需要补足的条件") return "需补标化/条件";
  if (feasibility === "项目资料不足，暂时无法判断") return "官网资料待核";
  if (feasibility === "与明确约束冲突") return "超出当前限制";
  const first = missingFromUser[0] ?? "";
  if (/语言|雅思|托福/.test(first)) return "待核语言";
  if (/先修|微积分|编程/.test(first)) return "待核先修课";
  if (/成绩|GPA/.test(first)) return "待核成绩";
  if (/预算/.test(first)) return "待核预算";
  return "待核条件";
}

function buildLivingPersona(
  transit?: "no_car" | "car_ok" | "any" | null,
  city?: "metropolis" | "college_town" | "any" | null,
  community?: "chinese_rich" | "open" | null
): {
  code: string;
  title: string;
  tagline: string;
  badges: string[];
  ready: boolean;
} {
  const tCode = transit === "no_car" ? "G" : transit === "car_ok" ? "C" : "?";
  const cCode = city === "metropolis" ? "M" : city === "college_town" ? "T" : "?";
  const zCode =
    community === "chinese_rich" ? "Z" : community === "open" ? "W" : "?";
  const code = `${cCode}-${tCode}-${zCode}`;
  const ready = Boolean(transit || city || community);

  const badges: string[] = [];
  if (transit === "no_car") badges.push("地铁公交党");
  if (transit === "car_ok") badges.push("可自驾通勤");
  if (city === "metropolis") badges.push("都市烟火气");
  if (city === "college_town") badges.push("静谧大学城");
  if (community === "chinese_rich") badges.push("亚超刚需");
  if (community === "open") badges.push("随遇而安");

  if (!ready) {
    return {
      code: "?-?-?",
      title: "城居人格 · 待解锁",
      tagline: "点几下下面的小标签，生成你的海外生活起居画像（纯属生活偏好，不影响硬门槛）。",
      badges: ["生活拓展"],
      ready: false,
    };
  }

  let title = "自在行者";
  let tagline = "不设条条框框，走到哪座城都能快速安顿下来。";

  if (city === "metropolis" && transit === "no_car" && community === "chinese_rich") {
    title = "都市地铁党 · 烟火食客";
    tagline = "出门靠地铁，下课逛亚超，把留学过成熟悉的都市日常。";
  } else if (city === "metropolis" && transit === "no_car") {
    title = "城市漫游者";
    tagline = "用公交和步数丈量街区，实习通勤一步到位。";
  } else if (city === "college_town" && transit === "no_car") {
    title = "单车书院派";
    tagline = "骑车穿行在安静校园和老街之间，专心读书也省下一大笔生活费。";
  } else if (city === "college_town" && transit === "car_ok") {
    title = "公路自驾客";
    tagline = "手握方向盘去远郊超市采买，小镇生活也能自己安排得明明白白。";
  } else if (transit === "car_ok") {
    title = "全地形通勤派";
    tagline = "地铁能坐、车也能开，选校不用被交通半径绑住。";
  } else if (community === "chinese_rich") {
    title = "中国胃守护者";
    tagline = "学术可以国际化，但周末必须能吃上一顿热腾腾的中餐。";
  } else if (city === "metropolis") {
    title = "霓虹实习控";
    tagline = "偏爱机会密集的大都市，课余就能去公司刷履历。";
  } else if (city === "college_town") {
    title = "学院静修派";
    tagline = "远离喧嚣和溢价房租，把精力留给图书馆和论文。";
  }

  return { code, title, tagline, badges, ready: true };
}

export function HomeFlowStudio({ atlasSchools }: Props) {
  const {
    profile,
    setProfile,
    resetProfile,
    homeFlow,
    setHomeFlow,
    resetHomeFlow,
    openEvidence,
    hydrated,
  } = useApp();

  const [evaluation, setEvaluation] = useState<HomeEvaluation | null>(null);
  const [loadingEval, setLoadingEval] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  // Opening curtain + interactive welcome animation state
  const [curtainRevealed, setCurtainRevealed] = useState(false);
  const [introEntered, setIntroEntered] = useState(false);
  const [manualWelcome, setManualWelcome] = useState(false);

  useEffect(() => {
    return onRevealed(() => {
      setCurtainRevealed(true);
    });
  }, []);

  useEffect(() => {
    const onShowWelcome = () => setManualWelcome(true);
    window.addEventListener("wenjin:show-welcome", onShowWelcome);
    return () => window.removeEventListener("wenjin:show-welcome", onShowWelcome);
  }, []);

  // Edit profile modal (on-demand only, never permanently beside results)
  const [editModalOpen, setEditModalOpen] = useState(false);
  // Progressive disclosure toggles inside State B expanded route
  const [routeMetaOpen, setRouteMetaOpen] = useState<Record<string, boolean>>({});
  const [expandedProgramId, setExpandedProgramId] = useState<string | null>(null);
  const [hoveredRouteId, setHoveredRouteId] = useState<string | null>(null);
  const [cityNotesOpen, setCityNotesOpen] = useState(false);
  const [verseIdx, setVerseIdx] = useState(() => new Date().getDate() % FOLIO_VERSES.length);

  // State A local inputs
  const [schoolQuery, setSchoolQuery] = useState("");
  const [majorInput, setMajorInput] = useState("");
  const [gpaInput, setGpaInput] = useState("");
  const [gpaScaleInput, setGpaScaleInput] = useState<4 | 5 | 100 | null>(null);
  const [budgetCustomInput, setBudgetCustomInput] = useState("");

  // State C dialogue state
  const [freeText, setFreeText] = useState("");
  const [turnBusy, setTurnBusy] = useState(false);
  const [turnError, setTurnError] = useState<string | null>(null);
  const [lastTurnFailedPayload, setLastTurnFailedPayload] = useState<{
    selectedOption?: FollowUpOption | null;
    freeText?: string;
  } | null>(null);
  const [prefPrompt, setPrefPrompt] = useState<
    HomeTurnResponse["preferenceConfirmationPrompt"]
  >(null);

  // Sync local input helpers when profile hydrates
  useEffect(() => {
    if (!hydrated) return;
    setSchoolQuery(profile.eligibility.undergradSchool ?? "");
    setMajorInput(profile.eligibility.major ?? "");
    setGpaInput(
      profile.competitiveness.gpa !== null
        ? String(profile.competitiveness.gpa)
        : ""
    );
    setGpaScaleInput(
      (profile.competitiveness.gpaScale as 4 | 5 | 100 | null) ?? null
    );
    const b = profile.constraints?.budgetWan ?? profile.preferences.budgetMaxWan;
    setBudgetCustomInput(b !== null ? String(b) : "");
  }, [hydrated, profile.eligibility.undergradSchool, profile.eligibility.major, profile.competitiveness.gpa, profile.competitiveness.gpaScale, profile.constraints?.budgetWan, profile.preferences.budgetMaxWan]);

  const schoolMatches = useMemo(() => {
    const q = schoolQuery.trim().toLowerCase();
    if (!q) return atlasSchools.slice(0, 8);
    return atlasSchools
      .filter(
        (s) =>
          s.nameZh.toLowerCase().includes(q) ||
          s.nameEn.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [atlasSchools, schoolQuery]);

  const runEvaluate = async (
    targetProfile: StudentProfile,
    askedKeys: string[] = homeFlow.askedKeys
  ) => {
    setLoadingEval(true);
    setEvalError(null);
    try {
      const res = await fetch("/api/home/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: targetProfile, askedKeys }),
      });
      if (!res.ok) throw new Error("服务器暂时无法计算路线");
      const data = (await res.json()) as HomeEvaluation;
      setEvaluation(data);
      setHomeFlow((prev) => ({
        ...prev,
        selectedRouteId:
          prev.selectedRouteId &&
          data.routes.some((r) => r.id === prev.selectedRouteId)
            ? prev.selectedRouteId
            : null,
      }));
    } catch (err) {
      setEvalError(
        err instanceof Error ? err.message : "评估路线失败，你的已填信息已保留。"
      );
    } finally {
      setLoadingEval(false);
    }
  };

  // On page load / reload in State B or C, re-evaluate using persisted profile
  useEffect(() => {
    if (!hydrated) return;
    if ((homeFlow.stage === "B" || homeFlow.stage === "C") && !evaluation) {
      void runEvaluate(profile, homeFlow.askedKeys);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, homeFlow.stage]);

  const updateProfileFields = (mutator: (draft: StudentProfile) => void) => {
    const next = normalizeStudentProfile(profile);
    mutator(next);
    setProfile(next);
    return next;
  };

  const finishStateA = async () => {
    const next = updateProfileFields((d) => {
      d.confirmed = true;
    });
    setHomeFlow((prev) => ({
      ...prev,
      stage: "B",
      selectedRouteId: null,
    }));
    await runEvaluate(next, homeFlow.askedKeys);
  };

  const handleTurnSubmit = async (payload: {
    selectedOption?: FollowUpOption | null;
    freeText?: string;
    asOpenChat?: boolean;
  }) => {
    if (turnBusy) return;
    const currentQ = payload.asOpenChat ? null : (evaluation?.nextQuestion ?? null);
    setTurnBusy(true);
    setTurnError(null);
    setLastTurnFailedPayload(null);

    try {
      const res = await fetch("/api/home/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile,
          previousEvaluation: evaluation,
          askedKeys: homeFlow.askedKeys,
          currentQuestion: currentQ,
          selectedOption: payload.selectedOption ?? null,
          freeText: payload.freeText ?? "",
          action: "answer",
        }),
      });
      if (!res.ok) {
        throw new Error("请求失败，你的已选信息已保留，可点击重试。");
      }
      const data = (await res.json()) as HomeTurnResponse;
      setProfile(data.profile);
      setEvaluation(data.evaluation);
      setPrefPrompt(data.preferenceConfirmationPrompt);
      setFreeText("");
      if (!payload.asOpenChat) {
        toast.success(data.changeSummary);
      }

      const userLabel =
        payload.selectedOption?.label ?? payload.freeText?.trim() ?? "";
      const nextAsked =
        currentQ && !homeFlow.askedKeys.includes(currentQ.key)
          ? [...homeFlow.askedKeys, currentQ.key]
          : homeFlow.askedKeys;
      const replyText = data.agentReply || data.changeSummary;

      setHomeFlow((prev) => ({
        ...prev,
        askedKeys: nextAsked,
        lastChangeSummary: data.changeSummary,
        dialogueLog: [
          ...prev.dialogueLog,
          ...(userLabel
            ? [
                {
                  id: `u-${Date.now()}`,
                  role: "user" as const,
                  text: userLabel,
                  createdAt: Date.now(),
                },
              ]
            : []),
          {
            id: `a-${Date.now() + 1}`,
            role: "agent" as const,
            text: replyText,
            createdAt: Date.now() + 1,
          },
        ],
      }));
    } catch (err) {
      setTurnError(
        err instanceof Error
          ? err.message
          : "网络或模型服务异常，你的输入已保留。"
      );
      setLastTurnFailedPayload(payload);
    } finally {
      setTurnBusy(false);
    }
  };

  const handleSignalConfirm = async (
    signalId: string,
    action: "confirm_signal" | "reject_signal"
  ) => {
    setTurnBusy(true);
    try {
      const res = await fetch("/api/home/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile,
          askedKeys: homeFlow.askedKeys,
          action,
          signalId,
        }),
      });
      if (!res.ok) throw new Error("操作失败");
      const data = (await res.json()) as HomeTurnResponse;
      setProfile(data.profile);
      setEvaluation(data.evaluation);
      setPrefPrompt(null);
      toast(data.changeSummary);
      setHomeFlow((prev) => ({
        ...prev,
        lastChangeSummary: data.changeSummary,
      }));
    } catch {
      setTurnError("偏好确认未成功同步，请重试。");
    } finally {
      setTurnBusy(false);
    }
  };

  const handleRestartAll = () => {
    resetProfile();
    resetHomeFlow();
    setEvaluation(null);
    setPrefPrompt(null);
    setTurnError(null);
    setEvalError(null);
    setIntroEntered(false);
    setSchoolQuery("");
    setMajorInput("");
    setGpaInput("");
    setGpaScaleInput(null);
    setBudgetCustomInput("");
  };

  const openRouteSources = (route: RouteOption) => {
    openEvidence({
      title: `${route.title} · 官方参考信源`,
      kind: "官网",
      excerpt: route.programs
        .map((p) => `${p.schoolName} — ${p.programNameZh}`)
        .join("；"),
      sourceIds: route.sourceIds,
      sources: route.programs
        .filter((p) => p.sourceUrl)
        .map((p) => ({
          id: p.sourceIds[0] ?? p.id,
          url: p.sourceUrl,
          host: (() => {
            try {
              return new URL(p.sourceUrl).host;
            } catch {
              return "official";
            }
          })(),
          title: `${p.schoolName} · ${p.programNameZh}`,
          checkedAt: "2026-12",
          evidenceClass: "official" as const,
        })),
      note: "展开右侧信源列表可逐一核对项目官网要求与当届费用。",
    });
  };

  if (!hydrated) {
    return (
      <div className="max-w-3xl mx-auto px-5 py-12">
        <div className="h-40 rounded-xl bg-paper-card border border-rule animate-pulse" />
      </div>
    );
  }

  const budgetVal =
    profile.constraints?.budgetWan ?? profile.preferences.budgetMaxWan;
  const budgetScope = profile.constraints?.budgetScope ?? "total";
  const budgetStrictness = profile.constraints?.budgetStrictness ?? "approx";

  const hasStartedFilling =
    homeFlow.stage !== "A" ||
    homeFlow.stepA > 1 ||
    Boolean(
      profile.confirmed ||
        profile.eligibility.undergradSchool ||
        profile.eligibility.major ||
        profile.eligibility.academicStage ||
        profile.competitiveness.gpa !== null ||
        profile.competitiveness.gpaBand
    );

  const showInteractiveIntro =
    manualWelcome ||
    (homeFlow.stage === "A" && !introEntered && !hasStartedFilling);

  const hasSavedRoutes = Boolean(profile.confirmed || homeFlow.stage !== "A");

  return (
    <div
      className={cn(
        "mx-auto px-5 sm:px-10 py-8 sm:py-12 pb-28 sm:pb-20 transition-all",
        homeFlow.stage === "B" && !showInteractiveIntro
          ? "max-w-6xl"
          : "max-w-5xl"
      )}
    >
      <AnimatePresence mode="wait">
        {/* ────────────────────────── INTERACTIVE WELCOME BEAT (Unfolding Postcard Over Globe) ────────────────────────── */}
        {showInteractiveIntro && curtainRevealed && (
          <motion.section
            key="interactive-intro"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="relative min-h-[620px] sm:min-h-[680px] flex items-center justify-center py-8"
          >
            {/* Full-opacity Vintage Globe centered BEHIND the unfolding postcard (top & bottom peek out) */}
            <motion.div
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-0 flex items-center justify-center pointer-events-none select-none z-0"
            >
              <VintageGlobe
                size={700}
                className="w-[500px] sm:w-[680px] h-auto shrink-0"
              />
            </motion.div>

            {/* Thick 350gsm Cotton / Kraft Postcard Sheet floating over the globe */}
            <motion.div
              initial={{ opacity: 0, scaleY: 0.92, y: 24 }}
              animate={{ opacity: 1, scaleY: 1, y: 0 }}
              exit={{ opacity: 0, scaleY: 0.94, y: -16 }}
              transition={{ duration: 0.5, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
              style={{ transformOrigin: "center top" }}
              className="relative z-10 w-full max-w-4xl mx-auto"
            >
              {/* Thick cardstock physical edge + warm ambient shadow */}
              <div className="relative bg-[#FCF8EF] border border-[#D4C7B0] border-b-[5px] border-r-[4px] border-b-[#C9B99E] border-r-[#CFC0A6] rounded-[6px] ring-1 ring-inset ring-white/90 shadow-[0_28px_64px_-12px_rgba(48,38,24,0.22),0_10px_24px_-8px_rgba(48,38,24,0.12)] px-7 py-7 sm:px-12 sm:py-10">
                {/* Subtle cotton paper grain overlay */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-[5px] opacity-[0.035]"
                  style={{
                    backgroundImage:
                      "radial-gradient(#5E503B 0.65px, transparent 0.65px)",
                    backgroundSize: "10px 10px",
                  }}
                />

                <div className="relative flex flex-col justify-between space-y-6">
                  {/* Postcard top header: left tag, center title, right stamp box */}
                  <div className="flex items-start justify-between gap-4 border-b border-[#E2D7C3] pb-5">
                    <div className="text-[10.5px] sm:text-[11px] font-mono tracking-[0.22em] text-ink-muted uppercase pt-1">
                      PRIVATE FOLIO · 问津
                    </div>

                    <div className="text-center space-y-1">
                      <h1 className="font-display text-3xl sm:text-[42px] font-bold text-vermilion tracking-[0.12em] leading-none">
                        往来东西，知所去向
                      </h1>
                      <div className="text-[10.5px] tracking-[0.26em] text-ink-muted uppercase font-mono">
                        TO THE NEXT CHAPTER · 2027
                      </div>
                    </div>

                    <div className="w-12 h-14 border border-vermilion/55 rounded-[2px] flex flex-col items-center justify-center text-vermilion font-mono text-[9px] leading-tight tracking-wider shrink-0 rotate-3 bg-vermilion-soft/35 shadow-xs">
                      <span>问津</span>
                      <span>POST</span>
                      <span>2027</span>
                    </div>
                  </div>

                  {/* Authentic Postcard 2-Column Split */}
                  <div className="grid sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#E2D7C3] gap-6 sm:gap-0 py-2">
                    {/* Left column: FROM / Index Scope */}
                    <div className="sm:pr-8 space-y-5 flex flex-col justify-between text-left">
                      <div className="space-y-2.5">
                        <div className="text-[11px] font-mono tracking-[0.2em] text-ink-muted uppercase">
                          FROM · 问津档案馆
                        </div>
                        <p className="text-[16px] sm:text-[17px] text-ink leading-relaxed">
                          填几个基本情况，帮你核对真实门槛与费用。
                        </p>
                        <div className="pt-2 space-y-2 text-[13px] text-ink-secondary">
                          <div className="border-b border-[#E7DEC9] pb-1.5 flex justify-between">
                            <span className="text-ink-muted">收录院校</span>
                            <span className="font-mono text-oxford">146 所</span>
                          </div>
                          <div className="border-b border-[#E7DEC9] pb-1.5 flex justify-between">
                            <span className="text-ink-muted">硕博路径</span>
                            <span className="font-mono text-oxford">1,051 条</span>
                          </div>
                          <div className="border-b border-[#E7DEC9] pb-1.5 flex justify-between">
                            <span className="text-ink-muted">官方信源</span>
                            <span className="font-mono text-oxford">2,518 条</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-[11.5px] text-ink-muted leading-relaxed">
                        不预设成绩或预算，不确定的项可先跳过。
                      </div>
                    </div>

                    {/* Right column: CORRESPONDENCE / Action & Epigraph */}
                    <div className="pt-6 sm:pt-0 sm:pl-8 flex flex-col justify-between space-y-6 text-left">
                      <div className="space-y-3">
                        <div className="text-[11px] font-mono tracking-[0.2em] text-ink-muted uppercase">
                          CORRESPONDENCE · 启程
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setVerseIdx((i) => (i + 1) % FOLIO_VERSES.length)
                          }
                          title="点击换一句"
                          className="w-full text-left p-3.5 rounded-[4px] bg-paper/70 border border-[#E5DAC6] hover:border-oxford/40 transition-colors space-y-1"
                        >
                          <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 border border-vermilion/50 text-vermilion text-[10px] rounded-[2px] leading-none">
                              题签
                            </span>
                            <span className="text-[11px] text-ink-muted">
                              {FOLIO_VERSES[verseIdx].source}
                            </span>
                          </div>
                          <div className="font-display text-[15px] text-oxford tracking-wide">
                            「{FOLIO_VERSES[verseIdx].line}」
                          </div>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        {hasSavedRoutes ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setManualWelcome(false);
                                setHomeFlow((prev) => ({ ...prev, stage: "B" }));
                              }}
                              className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-oxford text-paper-light text-[15.5px] font-medium hover:bg-oxford/90 active:scale-[0.99] transition-all shadow-sm"
                            >
                              继续看我的路线
                              <ArrowRight className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setManualWelcome(false);
                                setIntroEntered(true);
                                setHomeFlow((prev) => ({
                                  ...prev,
                                  stage: "A",
                                  stepA: 1,
                                }));
                              }}
                              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full border border-vermilion/45 bg-paper text-oxford text-[14.5px] font-medium hover:border-vermilion transition-all"
                            >
                              修改我的背景
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setManualWelcome(false);
                              setIntroEntered(true);
                            }}
                            className="inline-flex items-center justify-center gap-2.5 px-8 py-3 rounded-full border border-vermilion/60 bg-paper text-oxford text-[15.5px] font-medium hover:bg-oxford hover:text-paper-light hover:border-oxford active:scale-[0.99] transition-all shadow-sm"
                          >
                            开始填写
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Tactile Seal Stamp anchored at bottom-right corner */}
                <div className="hidden sm:flex absolute -bottom-4 -right-3 w-14 h-14 rounded-full overflow-hidden bg-[#FCF8EF] border-2 border-vermilion/65 shadow-md -rotate-12 items-center justify-center">
                  <img
                    src="/images/lingnan-lion.jpg"
                    alt="问津小狮印"
                    className="w-[122%] h-[122%] object-cover object-center mix-blend-multiply"
                    style={{ filter: "brightness(1.06) contrast(1.05)" }}
                  />
                </div>
              </div>
            </motion.div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* ────────────────────────── STATE A: 3-Step Minimal Profile (Floating over Globe) ────────────────────────── */}
      {homeFlow.stage === "A" && !showInteractiveIntro && (
        <motion.section
          key="state-a"
          initial={{ opacity: 0, y: 20, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          className="relative"
        >
          {/* Vintage globe peeking behind the floating paper sheet (Image 2 composition) */}
          <div
            aria-hidden="true"
            className="hidden sm:flex fixed inset-x-0 top-1/2 -translate-y-1/2 justify-center pointer-events-none select-none z-0 opacity-85"
          >
            <VintageGlobe size={660} className="w-[660px] h-[660px]" />
          </div>

          <div className="relative z-10 max-w-3xl mx-auto space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[12px] tracking-wider uppercase text-ink-muted">
                第 {homeFlow.stepA} / 3 步
              </p>
              <h1 className="font-display text-2xl sm:text-[26px] font-bold text-oxford mt-1">
                {homeFlow.stepA === 1 && "目前的学业背景"}
                {homeFlow.stepA === 2 && "现实边界"}
                {homeFlow.stepA === 3 && "主要目标"}
              </h1>
            </div>
            <div className="flex items-center gap-1.5" aria-label="进度">
              {[1, 2, 3].map((step) => (
                <span
                  key={step}
                  className={cn(
                    "h-1.5 rounded-full transition-all",
                    step === homeFlow.stepA
                      ? "w-8 bg-oxford"
                      : step < homeFlow.stepA
                        ? "w-4 bg-oxford/50"
                        : "w-4 bg-rule-strong"
                  )}
                />
              ))}
            </div>
          </div>

          <div className="bg-paper-card border border-rule rounded-2xl p-5 sm:p-7 shadow-sm space-y-6">
            {/* STEP 1: Academic Background */}
            {homeFlow.stepA === 1 && (
              <>
                <p className="text-[14px] text-ink-secondary leading-relaxed">
                  先确认你的基本学业情况。不确定的项可以直接「暂不填写」，不会强迫补充。
                </p>

                {/* School */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[13.5px] font-semibold text-oxford">
                      本科院校
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setSchoolQuery("");
                        updateProfileFields((d) => {
                          d.eligibility.undergradSchool = null;
                          d.fieldStatus!["eligibility.undergradSchool"] = "unknown";
                        });
                      }}
                      className="text-[12px] text-ink-muted hover:text-oxford underline-offset-2 hover:underline"
                    >
                      暂不填写
                    </button>
                  </div>
                  <input
                    type="text"
                    value={schoolQuery}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSchoolQuery(val);
                      updateProfileFields((d) => {
                        d.eligibility.undergradSchool = val.trim() || null;
                        d.fieldStatus!["eligibility.undergradSchool"] = val.trim()
                          ? "confirmed"
                          : "unknown";
                      });
                    }}
                    placeholder="输入学校名称搜索，或直接填写（如：中山大学）"
                    className="w-full h-11 px-3.5 rounded-xl bg-paper border border-rule text-[14px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-oxford"
                  />
                  {schoolQuery.trim().length > 0 && schoolMatches.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {schoolMatches.slice(0, 5).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            const name = s.nameZh || s.nameEn;
                            setSchoolQuery(name);
                            updateProfileFields((d) => {
                              d.eligibility.undergradSchool = name;
                              d.fieldStatus!["eligibility.undergradSchool"] =
                                "confirmed";
                            });
                          }}
                          className={cn(
                            "px-2.5 py-1 rounded-lg text-[12px] border transition-colors",
                            profile.eligibility.undergradSchool ===
                              (s.nameZh || s.nameEn)
                              ? "bg-oxford text-paper-light border-oxford"
                              : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                          )}
                        >
                          {s.nameZh || s.nameEn}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Undergrad Major */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[13.5px] font-semibold text-oxford">
                      本科专业
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMajorInput("");
                        updateProfileFields((d) => {
                          d.eligibility.major = null;
                          d.fieldStatus!["eligibility.major"] = "unknown";
                        });
                      }}
                      className="text-[12px] text-ink-muted hover:text-oxford underline-offset-2 hover:underline"
                    >
                      暂不填写
                    </button>
                  </div>
                  <input
                    type="text"
                    value={majorInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMajorInput(val);
                      updateProfileFields((d) => {
                        d.eligibility.major = val.trim() || null;
                        d.fieldStatus!["eligibility.major"] = val.trim()
                          ? "confirmed"
                          : "unknown";
                      });
                    }}
                    placeholder="填写专业名称，或点击下方常见类别"
                    className="w-full h-11 px-3.5 rounded-xl bg-paper border border-rule text-[14px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-oxford"
                  />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {MAJOR_PRESETS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setMajorInput(m);
                          updateProfileFields((d) => {
                            d.eligibility.major = m;
                            d.fieldStatus!["eligibility.major"] = "confirmed";
                          });
                        }}
                        className={cn(
                          "px-2.5 py-1.5 rounded-lg text-[12.5px] border transition-colors",
                          profile.eligibility.major === m
                            ? "bg-oxford text-paper-light border-oxford"
                            : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                        )}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Academic Stage */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[13.5px] font-semibold text-oxford">
                      当前学业阶段
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        updateProfileFields((d) => {
                          d.eligibility.academicStage = null;
                        })
                      }
                      className="text-[12px] text-ink-muted hover:text-oxford underline-offset-2 hover:underline"
                    >
                      暂不填写
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {STAGE_OPTIONS.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          updateProfileFields((d) => {
                            d.eligibility.academicStage = st;
                            d.fieldStatus!["eligibility.academicStage"] =
                              "confirmed";
                          })
                        }
                        className={cn(
                          "px-3.5 py-2 rounded-xl text-[13px] border transition-colors",
                          profile.eligibility.academicStage === st
                            ? "bg-oxford text-paper-light border-oxford font-medium"
                            : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                        )}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                {/* GPA / Band */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[13.5px] font-semibold text-oxford">
                      成绩（先选计分体系或直接选区间）
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setGpaInput("");
                        setGpaScaleInput(null);
                        updateProfileFields((d) => {
                          d.competitiveness.gpa = null;
                          d.competitiveness.gpaScale = null;
                          d.competitiveness.gpaBand = null;
                          d.fieldStatus!["competitiveness.gpa"] = "unknown";
                        });
                      }}
                      className="text-[12px] text-ink-muted hover:text-oxford underline-offset-2 hover:underline"
                    >
                      暂不填写
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {([100, 4, 5] as const).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => {
                          setGpaScaleInput(sc);
                          updateProfileFields((d) => {
                            d.competitiveness.gpaScale = sc;
                          });
                        }}
                        className={cn(
                          "px-3 py-1.5 rounded-lg text-[12.5px] border transition-colors",
                          gpaScaleInput === sc
                            ? "bg-oxford text-paper-light border-oxford"
                            : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                        )}
                      >
                        {sc === 100 ? "百分制（/100）" : `${sc}.0 制`}
                      </button>
                    ))}
                    {gpaScaleInput && (
                      <input
                        type="number"
                        step="0.01"
                        value={gpaInput}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setGpaInput(raw);
                          const num = parseFloat(raw);
                          updateProfileFields((d) => {
                            d.competitiveness.gpaScale = gpaScaleInput;
                            d.competitiveness.gpa = Number.isNaN(num)
                              ? null
                              : num;
                            d.competitiveness.gpaBand = null;
                            d.fieldStatus!["competitiveness.gpa"] =
                              Number.isNaN(num) ? "unknown" : "confirmed";
                          });
                        }}
                        placeholder={
                          gpaScaleInput === 100 ? "例如 83" : "例如 3.6"
                        }
                        className="w-32 h-9 px-3 rounded-lg bg-paper border border-rule text-[13.5px] text-ink focus:outline-none focus:border-oxford"
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <span className="text-[12px] text-ink-muted self-center mr-1">
                      或选大致区间：
                    </span>
                    {GPA_BAND_OPTIONS.map((b) => (
                      <button
                        key={b.value}
                        type="button"
                        onClick={() => {
                          setGpaInput("");
                          updateProfileFields((d) => {
                            d.competitiveness.gpa = null;
                            d.competitiveness.gpaBand = b.value;
                            d.fieldStatus!["competitiveness.gpa"] = "confirmed";
                          });
                        }}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-[12px] border transition-colors",
                          profile.competitiveness.gpaBand === b.value &&
                            profile.competitiveness.gpa === null
                            ? "bg-oxford text-paper-light border-oxford"
                            : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                        )}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* STEP 2: Realistic Constraints */}
            {homeFlow.stepA === 2 && (
              <>
                <p className="text-[14px] text-ink-secondary leading-relaxed">
                  明确你目前能承受的现实边界。预算默认按「学费 + 生活费」全程合计理解，并会区分参考值与硬上限。
                </p>

                {/* Budget */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-[13.5px] font-semibold text-oxford">
                      预算范围（人民币 / 万元）
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setBudgetCustomInput("");
                        updateProfileFields((d) => {
                          d.constraints!.budgetWan = null;
                          d.constraints!.budgetScope = null;
                          d.constraints!.budgetStrictness = null;
                          d.preferences.budgetMaxWan = null;
                        });
                      }}
                      className="text-[12px] text-ink-muted hover:text-oxford underline-offset-2 hover:underline"
                    >
                      暂不确定
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {BUDGET_PRESETS.map((p) => (
                      <button
                        key={p.wan}
                        type="button"
                        onClick={() => {
                          setBudgetCustomInput(String(p.wan));
                          updateProfileFields((d) => {
                            d.constraints!.budgetWan = p.wan;
                            d.constraints!.budgetScope =
                              d.constraints!.budgetScope ?? "total";
                            d.preferences.budgetMaxWan = p.wan;
                            d.fieldStatus!["constraints.budgetWan"] =
                              "confirmed";
                          });
                        }}
                        className={cn(
                          "px-3 py-2 rounded-xl text-[13px] border transition-colors",
                          budgetVal === p.wan
                            ? "bg-oxford text-paper-light border-oxford font-medium"
                            : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                        )}
                      >
                        {p.label}
                      </button>
                    ))}
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        value={budgetCustomInput}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setBudgetCustomInput(raw);
                          const num = parseInt(raw, 10);
                          updateProfileFields((d) => {
                            d.constraints!.budgetWan = Number.isNaN(num)
                              ? null
                              : num;
                            d.constraints!.budgetScope =
                              d.constraints!.budgetScope ?? "total";
                            d.preferences.budgetMaxWan = Number.isNaN(num)
                              ? null
                              : num;
                          });
                        }}
                        placeholder="自填万元"
                        className="w-24 h-9 px-2.5 rounded-xl bg-paper border border-rule text-[13px] text-ink focus:outline-none focus:border-oxford"
                      />
                      <span className="text-[12.5px] text-ink-muted">万</span>
                    </div>
                  </div>

                  {budgetVal !== null && (
                    <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-rule/60">
                      <div className="space-y-1.5">
                        <span className="text-[12px] text-ink-muted">
                          预算口径
                        </span>
                        <div className="flex gap-2">
                          {(
                            [
                              { id: "total", label: "学费 + 生活费全程" },
                              { id: "tuition_only", label: "仅指学费" },
                            ] as { id: BudgetScope; label: string }[]
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                updateProfileFields((d) => {
                                  d.constraints!.budgetScope = opt.id;
                                })
                              }
                              className={cn(
                                "flex-1 py-1.5 px-2.5 rounded-lg text-[12.5px] border transition-colors",
                                budgetScope === opt.id
                                  ? "bg-oxford text-paper-light border-oxford"
                                  : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-[12px] text-ink-muted">
                          约束严格程度
                        </span>
                        <div className="flex gap-2">
                          {(
                            [
                              { id: "approx", label: "约为这个预算" },
                              { id: "hard_cap", label: "不能超过这个上限" },
                            ] as { id: BudgetStrictness; label: string }[]
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                updateProfileFields((d) => {
                                  d.constraints!.budgetStrictness = opt.id;
                                })
                              }
                              className={cn(
                                "flex-1 py-1.5 px-2.5 rounded-lg text-[12.5px] border transition-colors",
                                budgetStrictness === opt.id
                                  ? "bg-vermilion text-paper-light border-vermilion"
                                  : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Intake */}
                <div className="space-y-2">
                  <label className="text-[13.5px] font-semibold text-oxford">
                    计划入学时间
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {INTAKE_OPTIONS.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() =>
                          updateProfileFields((d) => {
                            d.constraints!.intake = opt;
                          })
                        }
                        className={cn(
                          "px-3.5 py-2 rounded-xl text-[13px] border transition-colors",
                          profile.constraints?.intake === opt
                            ? "bg-oxford text-paper-light border-oxford font-medium"
                            : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                        )}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* STEP 3: Primary Goal */}
            {homeFlow.stepA === 3 && (
              <>
                <p className="text-[14px] text-ink-secondary leading-relaxed">
                  选一个最接近你当前想法的主要目标，还不确定也可以直接选最后一项。
                </p>

                <div className="space-y-2">
                  {PRIMARY_GOAL_OPTIONS.map((opt) => {
                    const active = profile.goals?.primaryGoal === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          updateProfileFields((d) => {
                            d.goals!.primaryGoal = opt.id;
                            d.goals!.targetDegree = opt.defaultDegree;
                            d.fieldStatus!["goals.primaryGoal"] = "confirmed";
                          })
                        }
                        className={cn(
                          "w-full text-left p-3.5 rounded-xl border transition-colors flex items-start justify-between gap-3",
                          active
                            ? "bg-oxford/5 border-oxford"
                            : "bg-paper border-rule hover:border-oxford/60"
                        )}
                      >
                        <div>
                          <div className="text-[14px] font-semibold text-oxford">
                            {opt.label}
                          </div>
                          <div className="text-[12.5px] text-ink-muted mt-0.5">
                            {opt.desc}
                          </div>
                        </div>
                        {active && (
                          <Check className="w-4 h-4 text-oxford shrink-0 mt-1" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Explicit degree toggle when future_phd or user wants direct_phd */}
                <div className="space-y-2 pt-2 border-t border-rule/60">
                  <label className="text-[12.5px] font-medium text-ink-secondary">
                    本次申请学位层级确认
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: "master", label: "本次申请硕士" },
                        {
                          id: "master_then_phd",
                          label: "本次先申硕士，为未来读博做准备",
                        },
                        { id: "direct_phd", label: "本次直接申请博士" },
                        { id: "undecided", label: "暂未确定" },
                      ] as { id: TargetDegree; label: string }[]
                    ).map((deg) => (
                      <button
                        key={deg.id}
                        type="button"
                        onClick={() =>
                          updateProfileFields((d) => {
                            d.goals!.targetDegree = deg.id;
                          })
                        }
                        className={cn(
                          "px-3 py-1.5 rounded-lg text-[12.5px] border transition-colors",
                          profile.goals?.targetDegree === deg.id
                            ? "bg-oxford text-paper-light border-oxford"
                            : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                        )}
                      >
                        {deg.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Optional note */}
                <div className="space-y-1.5">
                  <label className="text-[12.5px] font-medium text-ink-secondary">
                    补充说明（选填，例如：想探索数据相关工作、希望多一点实习）
                  </label>
                  <input
                    type="text"
                    value={profile.goals?.goalNote ?? ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateProfileFields((d) => {
                        d.goals!.goalNote = val || null;
                      });
                    }}
                    placeholder="可留空，不影响继续"
                    className="w-full h-10 px-3.5 rounded-xl bg-paper border border-rule text-[13.5px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-oxford"
                  />
                </div>
              </>
            )}

            {/* Step A Navigation */}
            <div className="flex items-center justify-between pt-3 border-t border-rule/70">
              {homeFlow.stepA > 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    setHomeFlow((prev) => ({
                      ...prev,
                      stepA: (prev.stepA - 1) as 1 | 2 | 3,
                    }))
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rule text-[13.5px] text-ink-secondary hover:border-oxford hover:text-oxford"
                >
                  <ArrowLeft className="w-4 h-4" />
                  上一步
                </button>
              ) : (
                <span className="text-[12px] text-ink-muted">
                  信息仅保存在本地浏览器
                </span>
              )}

              {homeFlow.stepA < 3 ? (
                <button
                  type="button"
                  onClick={() =>
                    setHomeFlow((prev) => ({
                      ...prev,
                      stepA: (prev.stepA + 1) as 1 | 2 | 3,
                    }))
                  }
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-oxford text-paper-light text-[14px] font-medium hover:bg-oxford/90"
                >
                  继续下一步
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void finishStateA()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-oxford text-paper-light text-[14px] font-medium hover:bg-oxford/90"
                >
                  看看推荐路线
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
          </div>
        </motion.section>
      )}

      {/* ────────────────────────── STATE B: Profile Summary + Route Map ────────────────────────── */}
      {homeFlow.stage === "B" && !showInteractiveIntro && (
        <section className="space-y-6">
          {/* Prominent top navigation bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setManualWelcome(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-paper-card border border-rule-strong text-[14px] font-medium text-oxford hover:border-oxford transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              返回封面
            </button>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-paper-card border border-rule-strong text-[14px] font-medium text-oxford hover:border-oxford transition-colors"
              >
                <Edit3 className="w-4 h-4" />
                修改我的情况
              </button>
              <button
                type="button"
                onClick={handleRestartAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px] text-ink-muted hover:text-vermilion transition-colors"
                title="清空重填"
              >
                <RotateCcw className="w-4 h-4" />
                重置
              </button>
            </div>
          </div>

          {/* Two-column layout on desktop: Left = Dossier + Routes + Q&A, Right = Playful 城居人格卡 */}
          <div className="grid lg:grid-cols-[1.48fr_0.92fr] gap-7 items-start">
            <div className="space-y-6 min-w-0">
          {/* 1. Archival Notebook / Dossier Sheet ("档案本 / 日记本纸") */}
          <motion.div
            initial={{ opacity: 0, y: 12, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="relative"
          >
            {/* Stacked paper backing edge */}
            <div
              aria-hidden="true"
              className="absolute inset-0 translate-x-1.5 translate-y-1.5 rounded-[6px] bg-paper-well/80 border border-rule pointer-events-none"
            />
            <div className="relative paper-cover border border-rule-strong/70 rounded-[6px] px-6 py-6 sm:px-10 sm:py-8 shadow-paper space-y-5">
              {/* Notebook folio header */}
              <div className="flex items-center justify-between border-b border-rule pb-3 text-[11px] font-mono tracking-[0.2em] text-ink-muted uppercase">
                <span>个人档案记录 · DOSSIER 2027</span>
                <span>
                  {evaluation
                    ? `已确认 ${evaluation.knownFactsCount} 项`
                    : "整理中"}
                </span>
              </div>

              {/* Ruled notebook body with vermilion margin line */}
              <div className="border-l-2 border-vermilion/35 pl-5 sm:pl-6 py-1 bg-[linear-gradient(transparent_31px,rgba(28,53,84,0.055)_32px)] bg-[length:100%_32px]">
                <div className="text-[12.5px] font-semibold tracking-wide text-ochre mb-2">
                  目前了解到的情况
                </div>

                {loadingEval && !evaluation ? (
                  <div className="h-16 rounded-xl bg-paper/60 animate-pulse" />
                ) : evalError ? (
                  <div className="p-3 rounded-xl bg-status-failBg border border-status-fail/20 text-[13.5px] text-status-fail flex items-center justify-between gap-3">
                    <span>{evalError}</span>
                    <button
                      type="button"
                      onClick={() => void runEvaluate(profile, homeFlow.askedKeys)}
                      className="px-3 py-1 rounded-lg bg-paper border border-rule text-oxford text-[13px]"
                    >
                      重试
                    </button>
                  </div>
                ) : (
                  <p className="text-[16px] sm:text-[17px] text-ink leading-[32px]">
                    {evaluation?.profileSummary}
                  </p>
                )}

                {homeFlow.lastChangeSummary && (
                  <div className="mt-3 text-[13.5px] text-oxford bg-oxford/5 border border-oxford/15 rounded-lg px-3.5 py-2">
                    {homeFlow.lastChangeSummary}
                  </div>
                )}
              </div>
            </div>
          </motion.div>

          {/* 2. Hover-to-Reveal Route Map (Max 2-3 routes, clean resting state) */}
          {evaluation && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="font-display text-[21px] font-bold text-oxford">
                  值得先看的路线
                </h2>
                <span className="text-[12.5px] text-ink-muted">
                  鼠标移上去看理由 · 点击展开代表项目
                </span>
              </div>

              {evaluation.conflictNotice && (
                <div className="bg-status-failBg border border-status-fail/25 rounded-2xl p-5 space-y-3">
                  <div className="flex items-start gap-2.5 text-status-fail">
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                    <p className="text-[14px] leading-relaxed">
                      {evaluation.conflictNotice}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditModalOpen(true)}
                    className="px-3.5 py-1.5 rounded-xl bg-paper border border-rule text-[13px] text-oxford hover:border-oxford"
                  >
                    调整预算或学制限制
                  </button>
                </div>
              )}

              <div className="space-y-3">
                {evaluation.routes.map((route, routeIdx) => {
                  const isExpanded = homeFlow.selectedRouteId === route.id;
                  const isHovered = hoveredRouteId === route.id;
                  const anotherExpanded =
                    homeFlow.selectedRouteId !== null && !isExpanded;

                  if (anotherExpanded) {
                    return (
                      <button
                        key={route.id}
                        type="button"
                        onClick={() =>
                          setHomeFlow((prev) => ({
                            ...prev,
                            selectedRouteId: route.id,
                          }))
                        }
                        className="w-full text-left px-5 py-3 rounded-xl bg-paper-card/70 border border-rule text-[14px] text-ink-secondary hover:border-oxford flex items-center justify-between transition-colors"
                      >
                        <span>
                          0{routeIdx + 1} · 切换到路线：{route.title}
                        </span>
                        <ChevronDown className="w-4 h-4 text-ink-muted" />
                      </button>
                    );
                  }

                  return (
                    <motion.div
                      key={route.id}
                      layout
                      onMouseEnter={() => setHoveredRouteId(route.id)}
                      onMouseLeave={() =>
                        setHoveredRouteId((cur) =>
                          cur === route.id ? null : cur
                        )
                      }
                      className={cn(
                        "bg-paper-card border rounded-xl transition-colors overflow-hidden",
                        isExpanded
                          ? "border-oxford shadow-paper"
                          : isHovered
                            ? "border-oxford/70 shadow-sm"
                            : "border-rule"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setHomeFlow((prev) => ({
                            ...prev,
                            selectedRouteId: isExpanded ? null : route.id,
                          }))
                        }
                        className="w-full text-left px-6 py-4 sm:py-5 flex items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <span className="font-mono text-[13px] font-semibold text-ochre bg-paper border border-rule px-2.5 py-1 rounded-md shrink-0">
                            0{routeIdx + 1}
                          </span>
                          <div className="min-w-0">
                            <h3 className="font-display text-[19px] font-bold text-oxford truncate">
                              {route.title}
                            </h3>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="hidden sm:inline-block text-[12.5px] px-2.5 py-1 rounded-md bg-paper border border-rule text-ink-muted">
                            {route.totalMatchedCount} 项 ·{" "}
                            {route.feeSummary.totalRange}
                          </span>
                          <span className="text-ink-muted">
                            {isExpanded ? (
                              <ChevronUp className="w-5 h-5" />
                            ) : (
                              <ChevronDown className="w-5 h-5" />
                            )}
                          </span>
                        </div>
                      </button>

                      {/* Hover preview (desktop) — reveals whyForUser & keyTradeoff smoothly before clicking */}
                      <AnimatePresence initial={false}>
                        {!isExpanded && isHovered && (
                          <motion.div
                            key="hover-preview"
                            initial={{ opacity: 0, height: 0, filter: "blur(4px)" }}
                            animate={{ opacity: 1, height: "auto", filter: "blur(0px)" }}
                            exit={{ opacity: 0, height: 0, filter: "blur(4px)" }}
                            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                            className="overflow-hidden"
                          >
                            <div className="px-6 pb-5 pt-1 border-t border-rule/50 space-y-1.5">
                              <p className="text-[14.5px] text-ink leading-relaxed">
                                {route.whyForUser}
                              </p>
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <p className="text-[13px] text-ochre">
                                  {route.keyTradeoffOrGap}
                                </p>
                                <span className="text-[12.5px] text-oxford font-medium">
                                  点击展开代表项目 →
                                </span>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      {isExpanded && (
                        <div className="px-5 pb-5 pt-3 border-t border-rule/70 space-y-4">
                          {/* Compact representative real programs (click to inspect details or open full page) */}
                          <div className="space-y-2">
                            {route.programs.map((item) => {
                              const progOpen = expandedProgramId === item.id;
                              return (
                                <div
                                  key={item.id}
                                  className="p-3.5 rounded-xl bg-paper border border-rule space-y-2"
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      <Link
                                        href={`/programs/${item.id}`}
                                        className="text-[14.5px] font-semibold text-oxford hover:underline inline-flex items-center gap-1"
                                      >
                                        <span className="truncate">
                                          {item.schoolName} · {item.programNameZh}
                                        </span>
                                        <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" />
                                      </Link>
                                      <div className="text-[12px] text-ink-muted mt-0.5">
                                        {item.country} · {item.durationText} ·{" "}
                                        {item.fee.tuitionDisplay}
                                        {item.fee.totalEstimateWan !== null &&
                                          `（全程约 ¥${item.fee.totalEstimateWan} 万）`}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <span
                                        className={cn(
                                          "text-[11px] px-2 py-0.5 rounded-md border",
                                          item.feasibility ===
                                            "已提供的信息满足已核对要求"
                                            ? "bg-status-passBg text-status-pass border-status-pass/25"
                                            : item.feasibility ===
                                                "有明确需要补足的条件"
                                              ? "bg-status-failBg text-status-fail border-status-fail/25"
                                              : "bg-status-pendingBg text-status-pending border-status-pending/30"
                                        )}
                                      >
                                        {shortStatusLabel(
                                          item.feasibility,
                                          item.missingFromUser
                                        )}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedProgramId(
                                            progOpen ? null : item.id
                                          )
                                        }
                                        className="text-[11.5px] text-ink-muted hover:text-oxford px-1.5 py-0.5"
                                      >
                                        {progOpen ? "收起" : "依据"}
                                      </button>
                                    </div>
                                  </div>

                                  {progOpen && (
                                    <div className="pt-2 border-t border-rule/60 text-[12.5px] space-y-1 text-ink-secondary">
                                      <p>{item.relationToUser}</p>
                                      {item.checkedRequirements.map((r, idx) => (
                                        <p key={idx}>· {r}</p>
                                      ))}
                                      {item.missingFromUser.map((m, idx) => (
                                        <p key={`u-${idx}`} className="text-ochre">
                                          · 待补充：{m}
                                        </p>
                                      ))}
                                      <div className="pt-1">
                                        <Link
                                          href={`/programs/${item.id}`}
                                          className="text-[12px] text-oxford underline underline-offset-2"
                                        >
                                          进入项目专页看全部要求 →
                                        </Link>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* Progressive disclosure for route-level requirements, fees & sources */}
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setRouteMetaOpen((prev) => ({
                                  ...prev,
                                  [route.id]: !prev[route.id],
                                }))
                              }
                              className="text-[12.5px] text-oxford hover:underline inline-flex items-center gap-1"
                            >
                              {routeMetaOpen[route.id]
                                ? "收起门槛核对与费用明细"
                                : "查看该方向门槛核对、费用口径与官方信源"}
                              {routeMetaOpen[route.id] ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {routeMetaOpen[route.id] && (
                              <div className="mt-3 grid sm:grid-cols-2 gap-3 text-[12.5px]">
                                <div className="p-3.5 rounded-xl bg-paper border border-rule space-y-1.5">
                                  <div className="font-semibold text-oxford">
                                    已核对与待补充
                                  </div>
                                  {route.checkedRequirementsSummary.map(
                                    (c, idx) => (
                                      <div
                                        key={idx}
                                        className="text-ink-secondary"
                                      >
                                        · {c}
                                      </div>
                                    )
                                  )}
                                  {route.missingStudentInfo.map((m, idx) => (
                                    <div key={`u-${idx}`} className="text-ochre">
                                      · 待补充：{m}
                                    </div>
                                  ))}
                                  {route.missingProgramInfo.map((m, idx) => (
                                    <div
                                      key={`p-${idx}`}
                                      className="text-ink-muted"
                                    >
                                      · 资料待核：{m}
                                    </div>
                                  ))}
                                </div>

                                <div className="p-3.5 rounded-xl bg-paper border border-rule space-y-1.5">
                                  <div className="font-semibold text-oxford">
                                    费用口径与信源
                                  </div>
                                  <div className="text-ink-secondary">
                                    · 学费区间：{route.feeSummary.tuitionRange}
                                  </div>
                                  <div className="text-ink-secondary">
                                    · 生活费估算：
                                    {route.feeSummary.livingEstimate}
                                  </div>
                                  <div className="text-ink-secondary">
                                    · 全程估算：{route.feeSummary.totalRange}
                                  </div>
                                  {route.feeSummary.unverifiedNote && (
                                    <div className="text-ink-muted">
                                      · {route.feeSummary.unverifiedNote}
                                    </div>
                                  )}
                                  <div className="pt-1">
                                    <button
                                      type="button"
                                      onClick={() => openRouteSources(route)}
                                      className="text-oxford underline underline-offset-2 text-[12px]"
                                    >
                                      查看官方参考信源（{route.sourceIds.length}）
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. Clean Entry to Full-Screen Advisor Chat ("还有什么想问的？") */}
          {evaluation && (
            <div className="bg-paper-card border border-rule rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-[16px] font-semibold text-oxford">
                  还有什么想问的？
                </div>
                <p className="text-[13.5px] text-ink-muted">
                  {homeFlow.dialogueLog.length > 0
                    ? `已有 ${homeFlow.dialogueLog.length} 条对话记录，点进去继续聊或随时补充条件。`
                    : evaluation.nextQuestion
                      ? `可以点进去直接和顾问长聊，或顺便确认「${evaluation.nextQuestion.slotLabel}」。`
                      : "可以点进去直接和顾问长聊，对比项目、问预算或补充新条件。"}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setHomeFlow((prev) => ({ ...prev, stage: "C" }))
                }
                className="shrink-0 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-oxford text-paper-light text-[14.5px] font-medium hover:bg-oxford/90 transition-colors"
              >
                <MessageSquare className="w-4 h-4" />
                打开顾问对话
              </button>
            </div>
          )}
            </div>

            {/* RIGHT COLUMN: Playful MBTI-style Living & Transit Persona Card ("城居人格卡") */}
            {evaluation && (
              <aside className="lg:sticky lg:top-24">
                {(() => {
                  const lp = buildLivingPersona(
                    profile.negotiablePreferences?.transitPreference,
                    profile.negotiablePreferences?.cityVibe,
                    profile.negotiablePreferences?.communityPref
                  );
                  const cityNotes = Array.from(
                    new Map(
                      evaluation.routes
                        .flatMap((r) => r.cityNotes ?? [])
                        .map((c) => [c.city, c])
                    ).values()
                  ).slice(0, 4);

                  return (
                    <motion.div
                      initial={{ opacity: 0, y: 14, filter: "blur(6px)" }}
                      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                      transition={{ duration: 0.45, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
                      className="relative"
                    >
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 translate-x-1.5 translate-y-1.5 rounded-2xl bg-vermilion/10 border border-vermilion/20 pointer-events-none"
                      />
                      <div className="relative bg-paper-card border border-rule-strong/70 rounded-2xl p-6 shadow-paper space-y-5">
                        {/* Passport / MBTI Stamp Header */}
                        <div className="flex items-start justify-between gap-3 border-b border-rule pb-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] tracking-[0.18em] px-2 py-0.5 rounded bg-vermilion/10 text-vermilion font-semibold">
                                城居手卡 · {lp.code}
                              </span>
                            </div>
                            <h3 className="font-display text-2xl font-bold text-oxford pt-1">
                              {lp.title}
                            </h3>
                          </div>
                          <div className="w-12 h-12 rounded-full overflow-hidden bg-vermilion-soft border border-vermilion/50 shrink-0 -rotate-6 shadow-sm">
                            <img
                              src="/images/lingnan-lion.jpg"
                              alt="小狮子印章"
                              className="w-[122%] h-[122%] object-cover object-center mix-blend-multiply"
                              style={{ filter: "brightness(1.06) contrast(1.05)" }}
                            />
                          </div>
                        </div>

                        <p className="text-[14px] text-ink-secondary leading-relaxed">
                          {lp.tagline}
                        </p>

                        {/* Playful tag badges */}
                        <div className="flex flex-wrap gap-1.5">
                          {lp.badges.map((b) => (
                            <span
                              key={b}
                              className="text-[12px] px-2.5 py-1 rounded-full bg-paper border border-rule text-oxford font-medium"
                            >
                              #{b}
                            </span>
                          ))}
                        </div>

                        {/* Interactive 3-group playful selectors */}
                        <div className="space-y-3.5 pt-2 border-t border-rule/70 text-[13px]">
                          <div className="space-y-1.5">
                            <div className="text-[12px] font-semibold text-ink-muted">
                              日常怎么出门？
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {(
                                [
                                  { id: "no_car", label: "🚇 地铁公交党" },
                                  { id: "car_ok", label: "🚗 开车也行" },
                                  { id: "any", label: "都行" },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={async () => {
                                    const next = updateProfileFields((d) => {
                                      d.negotiablePreferences!.transitPreference =
                                        opt.id;
                                    });
                                    await runEvaluate(next, homeFlow.askedKeys);
                                    toast.success(`城居卡已盖章：${opt.label}`);
                                  }}
                                  className={cn(
                                    "px-3 py-1.5 rounded-lg border transition-colors",
                                    profile.negotiablePreferences
                                      ?.transitPreference === opt.id
                                      ? "bg-oxford text-paper-light border-oxford"
                                      : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                                  )}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <div className="text-[12px] font-semibold text-ink-muted">
                              喜欢哪种城市？
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {(
                                [
                                  { id: "metropolis", label: "🌆 热闹大都市" },
                                  { id: "college_town", label: "🚲 安静大学城" },
                                  { id: "any", label: "都行" },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={async () => {
                                    const next = updateProfileFields((d) => {
                                      d.negotiablePreferences!.cityVibe = opt.id;
                                    });
                                    await runEvaluate(next, homeFlow.askedKeys);
                                    toast.success(`城居卡已盖章：${opt.label}`);
                                  }}
                                  className={cn(
                                    "px-3 py-1.5 rounded-lg border transition-colors",
                                    profile.negotiablePreferences?.cityVibe ===
                                      opt.id
                                      ? "bg-oxford text-paper-light border-oxford"
                                      : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                                  )}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <div className="text-[12px] font-semibold text-ink-muted">
                              吃饭和生活圈呢？
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {(
                                [
                                  { id: "chinese_rich", label: "🥟 要有中餐亚超" },
                                  { id: "open", label: "🌍 入乡随俗" },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={async () => {
                                    const next = updateProfileFields((d) => {
                                      d.negotiablePreferences!.communityPref =
                                        opt.id;
                                    });
                                    await runEvaluate(next, homeFlow.askedKeys);
                                    toast.success(`城居卡已盖章：${opt.label}`);
                                  }}
                                  className={cn(
                                    "px-3 py-1.5 rounded-lg border transition-colors",
                                    profile.negotiablePreferences
                                      ?.communityPref === opt.id
                                      ? "bg-oxford text-paper-light border-oxford"
                                      : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                                  )}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Collapsible real city reference notes */}
                        {cityNotes.length > 0 && (
                          <div className="pt-2 border-t border-rule/70">
                            <button
                              type="button"
                              onClick={() => setCityNotesOpen((v) => !v)}
                              className="w-full flex items-center justify-between text-[12.5px] font-medium text-oxford hover:underline"
                            >
                              <span>
                                看看你当前路线城市的真实交通与生活费（{cityNotes.length}）
                              </span>
                              {cityNotesOpen ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </button>

                            <AnimatePresence initial={false}>
                              {cityNotesOpen && (
                                <motion.div
                                  initial={{ opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: "auto" }}
                                  exit={{ opacity: 0, height: 0 }}
                                  transition={{ duration: 0.22 }}
                                  className="overflow-hidden"
                                >
                                  <div className="pt-3 space-y-2">
                                    {cityNotes.map((c) => (
                                      <div
                                        key={c.city}
                                        className="p-2.5 rounded-lg bg-paper border border-rule text-[12px] space-y-0.5"
                                      >
                                        <div className="font-semibold text-oxford">
                                          {c.city}（{c.country}）·{" "}
                                          <span className="font-normal text-ink-muted">
                                            {c.carNeeded}
                                          </span>
                                        </div>
                                        <div className="text-ink-secondary">
                                          {c.transit}
                                        </div>
                                        <div className="text-ink-muted">
                                          月均：{c.monthlyLivingCny}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  );
                })()}
              </aside>
            )}
          </div>
        </section>
      )}

      {/* ────────────────────────── STATE C: Full Conversational Advisor Workspace ────────────────────────── */}
      {homeFlow.stage === "C" && !showInteractiveIntro && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setHomeFlow((prev) => ({ ...prev, stage: "B" }))}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-paper-card border border-rule-strong text-[14px] font-medium text-oxford hover:border-oxford transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              返回路线图
            </button>
            <button
              type="button"
              onClick={() => setEditModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-paper-card border border-rule-strong text-[14px] font-medium text-oxford hover:border-oxford transition-colors"
            >
              <Edit3 className="w-4 h-4" />
              修改我的情况
            </button>
          </div>

          <div className="bg-paper-card border border-rule-strong/70 rounded-2xl shadow-paper flex flex-col min-h-[70vh] max-h-[82vh] overflow-hidden">
            {/* Chat header */}
            <div className="px-6 py-4 border-b border-rule flex items-center justify-between gap-3 bg-paper-light/60">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full overflow-hidden bg-vermilion-soft border border-vermilion/50 shrink-0">
                  <img
                    src="/images/lingnan-lion.jpg"
                    alt="问津顾问"
                    className="w-[122%] h-[122%] object-cover object-center mix-blend-multiply"
                    style={{ filter: "brightness(1.06) contrast(1.05)" }}
                  />
                </div>
                <div>
                  <div className="font-display text-[17px] font-bold text-oxford">
                    问津留学顾问
                  </div>
                  <div className="text-[12px] text-ink-muted">
                    基于你当前的背景与 {evaluation?.routes.length ?? 0} 条候选路线实时作答
                  </div>
                </div>
              </div>
              {evaluation?.routes && evaluation.routes.length > 0 && (
                <div className="hidden sm:flex items-center gap-1.5 text-[12px] text-ink-muted">
                  {evaluation.routes.map((r) => (
                    <span
                      key={r.id}
                      className="px-2.5 py-1 rounded-md bg-paper border border-rule"
                    >
                      {r.title}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Scrollable message stream */}
            <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-6 space-y-5">
              {/* Opening context bubble */}
              <div className="flex items-start gap-3 max-w-3xl">
                <div className="w-8 h-8 rounded-full overflow-hidden bg-vermilion-soft border border-vermilion/40 shrink-0 mt-0.5">
                  <img
                    src="/images/lingnan-lion.jpg"
                    alt="顾问"
                    className="w-[122%] h-[122%] object-cover object-center mix-blend-multiply"
                  />
                </div>
                <div className="bg-paper border border-rule rounded-2xl rounded-tl-sm px-4 py-3 text-[14.5px] text-ink leading-relaxed space-y-1.5">
                  <p>{evaluation?.profileSummary}</p>
                  <p className="text-[13px] text-ink-muted">
                    你可以直接点下面的选项确认细节，也可以把任何具体问题发给我（比如对比两条路线、问某地区的就业/费用、或假设考到某个分数会怎么变）。
                  </p>
                </div>
              </div>

              {/* Conversation history */}
              {homeFlow.dialogueLog.map((msg) =>
                msg.role === "user" ? (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[80%] bg-oxford text-paper-light rounded-2xl rounded-tr-sm px-4 py-3 text-[14.5px] leading-relaxed whitespace-pre-wrap">
                      {msg.text}
                    </div>
                  </div>
                ) : (
                  <div key={msg.id} className="flex items-start gap-3 max-w-3xl">
                    <div className="w-8 h-8 rounded-full overflow-hidden bg-vermilion-soft border border-vermilion/40 shrink-0 mt-0.5">
                      <img
                        src="/images/lingnan-lion.jpg"
                        alt="顾问"
                        className="w-[122%] h-[122%] object-cover object-center mix-blend-multiply"
                      />
                    </div>
                    <div className="bg-paper border border-rule rounded-2xl rounded-tl-sm px-4 py-3 text-[14.5px] text-ink leading-relaxed whitespace-pre-wrap">
                      {msg.text}
                    </div>
                  </div>
                )
              )}

              {/* Traceable preference confirmation banner */}
              {prefPrompt && (
                <div className="bg-oxford/5 border border-oxford/20 rounded-2xl p-4 space-y-2.5 max-w-2xl">
                  <p className="text-[14px] text-oxford leading-relaxed">
                    {prefPrompt.summary}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={turnBusy}
                      onClick={() =>
                        void handleSignalConfirm(
                          prefPrompt.signalId,
                          "confirm_signal"
                        )
                      }
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-oxford text-paper-light text-[13px]"
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                      理解得对
                    </button>
                    <button
                      type="button"
                      disabled={turnBusy}
                      onClick={() =>
                        void handleSignalConfirm(
                          prefPrompt.signalId,
                          "reject_signal"
                        )
                      }
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-paper border border-rule text-ink-secondary hover:border-vermilion hover:text-vermilion text-[13px]"
                    >
                      <ThumbsDown className="w-3.5 h-3.5" />
                      这里理解错了
                    </button>
                  </div>
                </div>
              )}

              {/* Active guided question chips inside the chat */}
              {evaluation?.nextQuestion && (
                <div className="bg-paper-light/80 border border-rule rounded-2xl p-4 sm:p-5 space-y-3 max-w-2xl">
                  <div className="space-y-1">
                    <span className="text-[11.5px] font-semibold text-ochre uppercase">
                      顺便帮你确认 · {evaluation.nextQuestion.slotLabel}
                    </span>
                    <div className="text-[15px] font-semibold text-oxford">
                      {evaluation.nextQuestion.question}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {evaluation.nextQuestion.options.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={turnBusy}
                        onClick={() =>
                          void handleTurnSubmit({ selectedOption: opt })
                        }
                        className="px-3.5 py-2 rounded-xl bg-paper border border-rule hover:border-oxford text-[13.5px] text-ink transition-colors disabled:opacity-50"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {turnError && (
                <div className="bg-status-failBg border border-status-fail/25 rounded-xl p-3.5 flex items-center justify-between gap-3 text-[13px] text-status-fail">
                  <span>{turnError}</span>
                  {lastTurnFailedPayload && (
                    <button
                      type="button"
                      onClick={() => void handleTurnSubmit(lastTurnFailedPayload)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-paper border border-rule text-oxford shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      重试
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Spacious bottom composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!freeText.trim() || turnBusy) return;
                void handleTurnSubmit({ freeText, asOpenChat: true });
              }}
              className="p-4 sm:p-5 border-t border-rule bg-paper-light/60 flex items-end gap-3"
            >
              <textarea
                rows={2}
                value={freeText}
                onChange={(e) => setFreeText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (freeText.trim() && !turnBusy) {
                      void handleTurnSubmit({ freeText, asOpenChat: true });
                    }
                  }
                }}
                placeholder="输入你想聊的任何问题…（Enter 发送，Shift + Enter 换行）"
                className="flex-1 px-4 py-3 rounded-xl bg-paper border border-rule text-[14.5px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-oxford resize-none leading-relaxed"
              />
              <button
                type="submit"
                disabled={turnBusy || !freeText.trim()}
                className="h-12 px-6 rounded-xl bg-oxford text-paper-light text-[14.5px] font-medium disabled:opacity-40 inline-flex items-center gap-2 shrink-0"
              >
                <Send className="w-4 h-4" />
                {turnBusy ? "回复中" : "发送"}
              </button>
            </form>
          </div>
        </section>
      )}

      {/* ────────────────────────── ON-DEMAND PROFILE EDITOR MODAL ────────────────────────── */}
      {editModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-paper-card border border-rule rounded-2xl max-w-lg w-full max-h-[85vh] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-rule pb-3">
              <h3 className="font-display text-lg font-bold text-oxford">
                修改当前档案与边界
              </h3>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="text-[13px] text-ink-muted hover:text-oxford"
              >
                关闭
              </button>
            </div>

            <div className="space-y-4 text-[13.5px]">
              <div className="space-y-1.5">
                <label className="font-semibold text-oxford">本科院校</label>
                <input
                  type="text"
                  value={profile.eligibility.undergradSchool ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    updateProfileFields((d) => {
                      d.eligibility.undergradSchool = v.trim() || null;
                    });
                  }}
                  placeholder="留空表示暂不确定"
                  className="w-full h-10 px-3 rounded-xl bg-paper border border-rule"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-oxford">本科专业</label>
                <input
                  type="text"
                  value={profile.eligibility.major ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    updateProfileFields((d) => {
                      d.eligibility.major = v.trim() || null;
                    });
                  }}
                  placeholder="留空表示暂不确定"
                  className="w-full h-10 px-3 rounded-xl bg-paper border border-rule"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="font-semibold text-oxford">
                    预算（万元）
                  </label>
                  <input
                    type="number"
                    value={budgetVal ?? ""}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10);
                      updateProfileFields((d) => {
                        d.constraints!.budgetWan = Number.isNaN(n) ? null : n;
                        d.preferences.budgetMaxWan = Number.isNaN(n) ? null : n;
                      });
                    }}
                    placeholder="留空为不限"
                    className="w-full h-10 px-3 rounded-xl bg-paper border border-rule"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="font-semibold text-oxford">预算约束</label>
                  <select
                    value={budgetStrictness}
                    onChange={(e) =>
                      updateProfileFields((d) => {
                        d.constraints!.budgetStrictness = e.target
                          .value as BudgetStrictness;
                      })
                    }
                    className="w-full h-10 px-2.5 rounded-xl bg-paper border border-rule"
                  >
                    <option value="approx">约为这个预算</option>
                    <option value="hard_cap">不能超过这个上限</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="font-semibold text-oxford">入学时间</label>
                  <select
                    value={profile.constraints?.intake ?? "暂未确定"}
                    onChange={(e) =>
                      updateProfileFields((d) => {
                        d.constraints!.intake = e.target.value;
                      })
                    }
                    className="w-full h-10 px-2.5 rounded-xl bg-paper border border-rule"
                  >
                    {INTAKE_OPTIONS.map((i) => (
                      <option key={i} value={i}>
                        {i}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="font-semibold text-oxford">申请学位</label>
                  <select
                    value={profile.goals?.targetDegree ?? "undecided"}
                    onChange={(e) =>
                      updateProfileFields((d) => {
                        d.goals!.targetDegree = e.target.value as TargetDegree;
                      })
                    }
                    className="w-full h-10 px-2.5 rounded-xl bg-paper border border-rule"
                  >
                    <option value="master">本次申请硕士</option>
                    <option value="master_then_phd">
                      本次申硕士（为未来读博准备）
                    </option>
                    <option value="direct_phd">本次直接申请博士</option>
                    <option value="undecided">暂未确定</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-rule">
              <button
                type="button"
                onClick={() => {
                  setEditModalOpen(false);
                  setHomeFlow((prev) => ({ ...prev, stage: "A", stepA: 1 }));
                }}
                className="text-[12.5px] text-ink-muted hover:text-oxford underline underline-offset-2"
              >
                回到三步引导重新填写
              </button>
              <button
                type="button"
                onClick={async () => {
                  setEditModalOpen(false);
                  await runEvaluate(profile, homeFlow.askedKeys);
                  toast.success("已按修改后的条件重算路线");
                  setHomeFlow((prev) => ({
                    ...prev,
                    lastChangeSummary:
                      "已按你修改后的条件重新核对路线与项目顺序。",
                  }));
                }}
                className="px-4 py-2 rounded-xl bg-oxford text-paper-light text-[13.5px] font-medium"
              >
                保存并重算路线
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  CheckSquare,
  FileText,
  Globe,
  Mail,
  Paperclip,
  RotateCcw,
  Send,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { WorldAtlas } from "./WorldAtlas";
import {
  DEFAULT_SANDBOX_STATE,
  detectTimelineConflicts,
  TIMELINE_SLOTS,
  TIMELINE_TASKS,
  type CareerGoal,
  type GpaBand,
  type LangStatus,
  type RegionFilter,
  type SandboxEvaluation,
  type SandboxProgramCard,
  type SandboxState,
} from "@/lib/agent/sandbox-shared";
import type {
  AgentProfileState,
  AgentTurnQuestion,
  AgentTurnResponse,
  ChatMessage,
  SlotKey,
} from "@/lib/agent/types";
import type { AtlasSchoolItem } from "@/lib/geo";
import { onRevealed, revealedFromCurtain } from "@/lib/opening";
import { cn } from "@/lib/utils";

type Screen = "intro" | "levers" | "chat" | "summary" | "timeline";
type DrawerTab = "map" | "tools";
type ToolKind = "timeline" | "email" | "audit" | "essay";

const EASE = [0.22, 1, 0.36, 1] as const;

const DISCIPLINES = [
  { id: "全部", label: "全部方向" },
  { id: "金融与投资", label: "金融" },
  { id: "经济学", label: "经济" },
  { id: "商业分析与量化", label: "量化 / BA" },
  { id: "管理与商业", label: "管理" },
  { id: "会计与税务", label: "会计" },
];

const RANKING_STEPS = [
  { value: 30, label: "QS 30" },
  { value: 50, label: "QS 50" },
  { value: 100, label: "QS 100" },
  { value: 999, label: "不限" },
];

const REGIONS: { value: RegionFilter; label: string }[] = [
  { value: "全球", label: "全球" },
  { value: "欧洲", label: "英国·欧陆" },
  { value: "北美", label: "北美" },
  { value: "香港", label: "香港" },
  { value: "新加坡", label: "新加坡" },
  { value: "澳洲", label: "澳洲" },
  { value: "大陆", label: "大陆" },
];

const CAREER_OPTIONS: { value: CareerGoal; label: string }[] = [
  { value: "return", label: "回国" },
  { value: "stay", label: "留当地" },
  { value: "phd", label: "读博" },
];

function LionSmall() {
  return (
    <div className="w-9 h-9 rounded-full overflow-hidden bg-paper-light border border-rule shrink-0 flex items-center justify-center">
      <img
        src="/images/lingnan-lion.jpg"
        alt="岭南红灰小狮子"
        className="w-[125%] h-[125%] object-cover object-center mix-blend-multiply"
        style={{ filter: "brightness(1.06) contrast(1.05)" }}
      />
    </div>
  );
}

function tierDotColor(tier: SandboxProgramCard["tier"]) {
  if (tier === "冲刺") return "text-vermilion";
  if (tier === "匹配") return "text-oxford";
  return "text-sage";
}

interface Props {
  initialEvaluation: SandboxEvaluation;
  atlasSchools: AtlasSchoolItem[];
}

export function SandboxStudio({ initialEvaluation, atlasSchools }: Props) {
  const [screen, setScreen] = useState<Screen>("intro");
  // 开场幕布（OpeningCurtain）掀起时才开始播放首页入场动画，形成无缝交接。
  // viaCurtain 区分两种入场：紧接幕布 → 整页落定 + 只补新元素；独立进入 → 完整入场。
  const [revealed, setRevealed] = useState(false);
  const [viaCurtain, setViaCurtain] = useState(false);
  const [state, setState] = useState<SandboxState>(DEFAULT_SANDBOX_STATE);
  const [evaluation, setEvaluation] = useState<SandboxEvaluation>(initialEvaluation);
  const [prevCount, setPrevCount] = useState<number>(initialEvaluation.totalBase);
  const [insightText, setInsightText] = useState<string>(initialEvaluation.insight);
  const [insightBusy, setInsightBusy] = useState(false);

  const [baselineOpen, setBaselineOpen] = useState(false);
  const [showCustomSchool, setShowCustomSchool] = useState(false);
  const [resumeNote, setResumeNote] = useState("");
  const [sliderDraftBudget, setSliderDraftBudget] = useState<number>(DEFAULT_SANDBOX_STATE.budgetWan);

  // Timeline puzzle
  const [activeTaskId, setActiveTaskId] = useState<string>("ielts");
  const [timelinePlacement, setTimelinePlacement] = useState<Record<string, string>>({
    ielts: "summer",
    shortlist: "now",
    essay: "autumn",
    apply: "autumn",
  });

  // Slide-over drawer (World Map + 4 DeepSeek Tools)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("map");
  const [mapFilteredOnly, setMapFilteredOnly] = useState(true);
  const [toolKind, setToolKind] = useState<ToolKind>("timeline");
  const [toolTarget, setToolTarget] = useState("");
  const [toolInput, setToolInput] = useState("");
  const [toolOutput, setToolOutput] = useState("");
  const [toolBusy, setToolBusy] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const evalReqId = useRef(0);
  const budgetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  // Integrated 1-on-1 Q&A state (carries sandbox baseline straight into Agent!)
  const [agentState, setAgentState] = useState<AgentProfileState>({
    slots: {},
    skipped: [],
    askedIds: [],
    stage: "core",
    userPath: "default",
  });
  const [turnCount, setTurnCount] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeQuestion, setActiveQuestion] = useState<AgentTurnQuestion | null>(null);
  const [otherSchoolMode, setOtherSchoolMode] = useState(false);
  const [otherSchoolText, setOtherSchoolText] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [showInlinePair, setShowInlinePair] = useState(false);
  // CTA（开始按钮）入场用状态驱动 + CSS 过渡，不用 framer 的 delay 动画：
  // delay 动画对象在幕布卸载等时点可能被重建/节流而永久卡住，状态翻转没有这个问题。
  const [ctaIn, setCtaIn] = useState(false);

  useEffect(
    () =>
      onRevealed(() => {
        setViaCurtain(revealedFromCurtain());
        setRevealed(true);
      }),
    []
  );

  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(() => setCtaIn(true), viaCurtain ? 1250 : 900);
    return () => clearTimeout(t);
  }, [revealed, viaCurtain]);

  useEffect(() => {
    if (screen === "chat") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [messages, activeQuestion, chatBusy, showInlinePair, screen]);

  useEffect(() => {
    setSliderDraftBudget(state.budgetWan);
  }, [state.budgetWan]);

  const timelineConflicts = useMemo(
    () => detectTimelineConflicts(timelinePlacement, state),
    [timelinePlacement, state]
  );

  const reEvaluate = async (
    nextState: SandboxState,
    options?: { askInsight?: string; overrideInsight?: string }
  ) => {
    const reqId = ++evalReqId.current;
    const oldMatched = evaluation.matchedCount;
    setState(nextState);
    try {
      const res = await fetch("/api/sandbox/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: nextState, prevMatchedCount: oldMatched }),
      });
      if (!res.ok) return;
      const data: SandboxEvaluation = await res.json();
      if (reqId !== evalReqId.current) return;
      setPrevCount(oldMatched);
      setEvaluation(data);
      setInsightText(options?.overrideInsight ?? data.insight);

      if (options?.askInsight) {
        setInsightBusy(true);
        fetch("/api/sandbox/insight", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            state: nextState,
            evaluation: data,
            actionSummary: options.askInsight,
          }),
        })
          .then((r) => r.json())
          .then((d) => {
            if (reqId === evalReqId.current && typeof d?.insight === "string" && d.insight.trim()) {
              setInsightText(d.insight.trim());
            }
          })
          .catch(() => {})
          .finally(() => {
            if (reqId === evalReqId.current) setInsightBusy(false);
          });
      }
    } catch {
      // keep previous evaluation silently on transient cancel
    }
  };

  const handleBudgetSlide = (val: number) => {
    setSliderDraftBudget(val);
    if (budgetTimer.current) clearTimeout(budgetTimer.current);
    budgetTimer.current = setTimeout(() => {
      reEvaluate({ ...state, budgetWan: val });
    }, 100);
  };

  // Bridge sandbox levers straight into 1-on-1 Q&A without re-asking filled info!
  const buildSlotsFromSandbox = (s: SandboxState): Partial<Record<SlotKey, string>> => {
    const slots: Partial<Record<SlotKey, string>> = {};
    if (s.school === "中山大学") slots.school = "中山大学";
    else if (s.customSchool?.trim()) slots.school = s.customSchool.trim();
    slots.gpa = s.gpaBand;
    slots.language = s.language === "未考" ? "未考" : `雅思 ${s.language}`;
    if (s.hasInternship) slots.internships = "有相关实习";
    if (s.discipline !== "全部") slots.target_major = s.discipline;
    if (s.regionFilter !== "全球") slots.regions_pref = s.regionFilter;
    if (s.rankingFloor < 999) slots.ranking_floor = `QS 前 ${s.rankingFloor}`;
    if (s.budgetWan < 999) {
      slots.budget = `${s.budgetWan} 万（${s.includeLiving ? "含参考生活费" : "仅学费"}）`;
    }
    slots.career_goal =
      s.careerGoal === "return" ? "回国就业" : s.careerGoal === "stay" ? "留当地" : "读博";
    return slots;
  };

  const callChatTurn = async (
    text: string,
    overrideState?: AgentProfileState,
    options?: { hidden?: boolean }
  ) => {
    const baseState = overrideState ?? agentState;
    // hidden: the text is context for the agent only (e.g. a card pick) — no user bubble, no turn counted
    const shown = Boolean(text.trim()) && !options?.hidden;
    if (shown) {
      setMessages((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}`,
          role: "user",
          text: text.trim(),
          createdAt: Date.now(),
        },
      ]);
    }
    setChatBusy(true);
    setActiveQuestion(null);
    setOtherSchoolMode(false);
    setOtherSchoolText("");

    try {
      const nextTurn = turnCount + (shown ? 1 : 0);
      setTurnCount(nextTurn);
      const res = await fetch("/api/agent/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          state: baseState,
          turnCount: nextTurn,
          lastAskedSlot: activeQuestion?.slot,
          lastUserMessage: text.trim(),
        }),
      });
      const data: AgentTurnResponse = await res.json();
      const nextSlots = { ...baseState.slots, ...data.updated_slots };
      const nextSkipped = Array.from(
        new Set([...baseState.skipped, ...(data.skipped_slots ?? [])])
      );
      const nextQ = data.questions?.[0] ?? null;
      const nextAsked = nextQ
        ? Array.from(new Set([...baseState.askedIds, nextQ.id]))
        : baseState.askedIds;

      setAgentState({
        ...baseState,
        slots: nextSlots,
        skipped: nextSkipped,
        askedIds: nextAsked,
        stage: data.stage,
      });
      if (Object.keys(data.updated_slots ?? {}).length > 0) {
        syncSlotsToSandbox(nextSlots);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "agent",
          text: nextQ ? `${data.ack}\n${nextQ.text}` : data.ack,
          insight: data.insight,
          createdAt: Date.now(),
        },
      ]);

      if (data.next_action === "show_results") {
        setActiveQuestion(null);
        setScreen("summary");
      } else {
        setActiveQuestion(nextQ);
        setTimeout(() => chatInputRef.current?.focus(), 80);
      }
    } finally {
      setChatBusy(false);
    }
  };

  // Sync answered Q&A slots back into sandbox levers so adjusting sliders uses REAL profile!
  const syncSlotsToSandbox = (slots: Partial<Record<SlotKey, string>>) => {
    const next: SandboxState = { ...state };
    let changed = false;
    if (slots.school) {
      if (/中山|中大|SYSU/i.test(slots.school)) next.school = "中山大学";
      else {
        next.school = "其他";
        next.customSchool = slots.school;
      }
      changed = true;
    }
    if (slots.gpa) {
      const m = slots.gpa.match(/(\d+(?:\.\d+)?)/);
      if (m) {
        const g = parseFloat(m[1]);
        const pct = g > 5 ? g : g <= 4 ? (g / 4) * 100 : (g / 5) * 100;
        next.gpaBand = pct >= 90 ? "90+" : pct >= 85 ? "85-90" : pct >= 80 ? "80-85" : "<80";
        changed = true;
      }
    }
    if (slots.language || slots.language_score) {
      const ls = `${slots.language ?? ""} ${slots.language_score ?? ""}`;
      if (/未考|没考/.test(ls)) next.language = "未考";
      else if (/7(\.\d)?|10\d/.test(ls)) next.language = "7.0+";
      else if (/6\.5|6\.0|9\d/.test(ls)) next.language = "6.5";
      changed = true;
    }
    if (slots.internships && !/没有|无|暂时/.test(slots.internships)) {
      next.hasInternship = true;
      changed = true;
    }
    if (slots.regions_pref) {
      if (/英|欧|法|德|荷/.test(slots.regions_pref)) next.regionFilter = "欧洲";
      else if (/美|加|北美/.test(slots.regions_pref)) next.regionFilter = "北美";
      else if (/港/.test(slots.regions_pref)) next.regionFilter = "香港";
      else if (/新加坡|新国立|南洋|NUS|NTU|SMU/i.test(slots.regions_pref))
        next.regionFilter = "新加坡";
      else if (/澳|悉尼|墨尔本|莫纳什|蒙纳什|昆士兰|UNSW/i.test(slots.regions_pref))
        next.regionFilter = "澳洲";
      else if (/大陆|国内/.test(slots.regions_pref)) next.regionFilter = "大陆";
      changed = true;
    }
    if (slots.budget) {
      const bm = slots.budget.match(/(\d{2,3})/);
      if (bm) {
        next.budgetWan = Math.min(100, Math.max(25, parseInt(bm[1], 10)));
        changed = true;
      }
    }
    if (changed) {
      reEvaluate(next);
    }
  };

  // Start straight from Intro into clean 1-on-1 Q&A (NO premature sliders!)
  const startFreshChat = () => {
    const empty: AgentProfileState = {
      slots: {},
      skipped: [],
      askedIds: [],
      stage: "core",
      userPath: "default",
    };
    setAgentState(empty);
    setTurnCount(0);
    setMessages([]);
    setActiveQuestion(null);
    setShowInlinePair(false);
    setScreen("chat");
    callChatTurn("", empty);
  };

  const handleChatSend = (overrideText?: string) => {
    const txt = (overrideText ?? chatInput).trim();
    if (!txt || chatBusy) return;
    setChatInput("");
    callChatTurn(txt);
  };

  const handleSkipCurrentQ = () => {
    if (!activeQuestion || chatBusy) return;
    const merged: AgentProfileState = {
      ...agentState,
      skipped: Array.from(new Set([...agentState.skipped, activeQuestion.slot])),
    };
    setAgentState(merged);
    callChatTurn("这项先跳过", merged);
  };

  const handlePickCard = (chosen: SandboxProgramCard, skipped: SandboxProgramCard, dimension: string) => {
    let summary = `${chosen.schoolName} > ${skipped.schoolName}`;
    if (
      chosen.tuitionWan !== null &&
      skipped.tuitionWan !== null &&
      chosen.tuitionWan + 8 < skipped.tuitionWan
    ) {
      summary = "省钱 > 校名";
    } else if (
      chosen.tuitionWan !== null &&
      skipped.tuitionWan !== null &&
      chosen.tuitionWan > skipped.tuitionWan + 8
    ) {
      summary = "愿为校名多花预算";
    } else if (
      (chosen.country === "中国香港" || chosen.country === "中国大陆") &&
      skipped.country !== "中国香港" &&
      skipped.country !== "中国大陆"
    ) {
      summary = "离家近 > 远洋";
    } else if ((chosen.durationMonths ?? 18) <= 14 && (skipped.durationMonths ?? 12) >= 20) {
      summary = "一年制 > 两年制";
    } else if ((chosen.durationMonths ?? 12) >= 20 && (skipped.durationMonths ?? 18) <= 14) {
      summary = "两年缓冲 > 一年制";
    }

    const nextRound = state.round + 1;
    const nextState: SandboxState = {
      ...state,
      chosenIds: Array.from(new Set([...state.chosenIds, chosen.id])),
      rejectedIds: Array.from(new Set([...state.rejectedIds, skipped.id])),
      shownPairIds: Array.from(new Set([...state.shownPairIds, chosen.id, skipped.id])),
      preferences: [
        ...state.preferences,
        {
          dimension,
          chosenLabel: `${chosen.schoolName} · ${chosen.tuitionDisplay}`,
          skippedLabel: `${skipped.schoolName} · ${skipped.tuitionDisplay}`,
          summary,
        },
      ],
      round: nextRound,
    };

    const actionSummary = `二选一（${dimension}）中，用户选了「${chosen.schoolName} ${chosen.name}（${chosen.country}，${chosen.tuitionDisplay}，${chosen.durationText}，${chosen.qsRank}）」，放弃了「${skipped.schoolName} ${skipped.name}（${skipped.country}，${skipped.tuitionDisplay}，${skipped.durationText}，${skipped.qsRank}）」。推断偏好：${summary}。`;
    setShowInlinePair(false);
    setMessages((prev) => [
      ...prev,
      {
        id: `u-pick-${Date.now()}`,
        role: "user",
        text: `这两所里我更想去「${chosen.schoolName} · ${chosen.name}」`,
        createdAt: Date.now(),
      },
    ]);
    reEvaluate(nextState, {
      askInsight: actionSummary,
      overrideInsight: `记下了：${summary}。`,
    });
    callChatTurn(
      `刚才在两张对比卡里，我选了 ${chosen.schoolName}（${chosen.tuitionDisplay}），没选 ${skipped.schoolName}（${skipped.tuitionDisplay}），推断偏向「${summary}」，帮我点拨一下并继续聊。`,
      undefined,
      { hidden: true }
    );
  };

  const handleSkipPair = () => {
    if (!evaluation.pair) return;
    const next: SandboxState = {
      ...state,
      shownPairIds: Array.from(
        new Set([...state.shownPairIds, evaluation.pair.left.id, evaluation.pair.right.id])
      ),
    };
    reEvaluate(next, { overrideInsight: "换了一组差异更鲜明的项目。" });
  };

  const handleResumeUpload = async (file: File) => {
    setResumeNote("读取中...");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/extract-profile", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "解析失败");
      const p = data.profile;
      const next: SandboxState = { ...state };
      const schoolStr: string = p.eligibility.undergradSchool || "";
      if (schoolStr) {
        if (/中山|中大|SYSU|Sun Yat-sen/i.test(schoolStr)) {
          next.school = "中山大学";
        } else {
          next.school = "其他";
          next.customSchool = schoolStr;
        }
      }
      if (p.competitiveness.gpa !== null) {
        const g = p.competitiveness.gpa;
        const pct = p.competitiveness.gpaScale === 100 ? g : g <= 4 ? (g / 4) * 100 : (g / 5) * 100;
        next.gpaBand = pct >= 90 ? "90+" : pct >= 85 ? "85-90" : pct >= 80 ? "80-85" : "<80";
      }
      if (p.eligibility.ieltsOverall) {
        next.language = p.eligibility.ieltsOverall >= 7 ? "7.0+" : "6.5";
      } else if (p.eligibility.toeflOverall) {
        next.language = p.eligibility.toeflOverall >= 98 ? "7.0+" : "6.5";
      }
      if (p.competitiveness.internships?.length) next.hasInternship = true;
      setResumeNote(`已填入 ${file.name}`);
      setBaselineOpen(false);
      setScreen("levers");
      reEvaluate(next, {
        askInsight: `用户上传了简历，自动填入学校=${next.school}、均分=${next.gpaBand}、语言=${next.language}、实习=${next.hasInternship ? "有" : "无"}。请给一句尖锐点拨。`,
      });
    } catch (err) {
      setResumeNote(err instanceof Error ? err.message : "读取失败");
    }
  };

  const openDrawer = (tab: DrawerTab) => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  const runTool = async (kind: ToolKind) => {
    setToolKind(kind);
    openDrawer("tools");
    setToolBusy(true);
    setToolOutput("");
    try {
      const profileSlots: Record<string, string> = {
        school: state.school === "其他" ? state.customSchool || "其他" : "中山大学",
        gpa: state.gpaBand,
        language: state.language,
        internships: state.hasInternship ? "有相关实习" : "暂无",
        target_major: state.discipline,
        regions_pref: state.regionFilter,
        budget: state.budgetWan === 999 ? "不限" : `${state.budgetWan} 万`,
        career_goal:
          state.careerGoal === "return"
            ? "回国就业"
            : state.careerGoal === "stay"
              ? "留当地"
              : "读博",
      };
      const res = await fetch("/api/agent/tool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          input: toolInput,
          targetProgram: toolTarget,
          profile: profileSlots,
        }),
      });
      const data = await res.json();
      setToolOutput(data.output || data.error || "暂无返回");
    } finally {
      setToolBusy(false);
    }
  };

  const resetAll = () => {
    setBaselineOpen(false);
    setResumeNote("");
    setShowCustomSchool(false);
    reEvaluate(DEFAULT_SANDBOX_STATE, {
      overrideInsight: "拖动预算或排名，看看候选池怎么动。",
    });
    setScreen("levers");
  };

  const totalTiers = Math.max(
    1,
    evaluation.tiers.reach + evaluation.tiers.match + evaluation.tiers.safety
  );
  const schoolLabel = state.school === "其他" ? state.customSchool || "其他本科" : "中山大学";
  const discLabel = DISCIPLINES.find((d) => d.id === state.discipline)?.label ?? "全部";

  return (
    <div className="relative min-h-[calc(100vh-64px)] overflow-x-hidden">
      <input
        ref={fileRef}
        type="file"
        accept=".pdf,.txt,.md"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleResumeUpload(f);
          e.target.value = "";
        }}
      />

      <AnimatePresence mode="wait">
        {/* ════════════════════════════════════════════════════════ */}
        {/* SCREEN 0 · 动效开场（幕布掀起后：小狮子走入 + 寻津 + 东西方校园插画） */}
        {/* ════════════════════════════════════════════════════════ */}
        {screen === "intro" && revealed && (
          <motion.section
            key="intro"
            // 紧接幕布：首页在纸下已是完整状态（不淡入），幕布物理地掀开它，
            // 整页只做 1.04→1 的落定；独立进入时仍用普通淡入。
            initial={viaCurtain ? { scale: 1.04 } : { opacity: 0 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, y: -18 }}
            transition={
              viaCurtain
                ? { duration: 0.75, delay: 0.15, ease: EASE }
                : { duration: 0.45, ease: EASE }
            }
            className="h-[calc(100vh-64px)] flex flex-col justify-between overflow-hidden"
          >
            <div className="relative z-10 w-full max-w-[760px] mx-auto px-6 pt-8 sm:pt-12 text-center">
              {/* Walking Plush Red-Grey Lingnan Lion Entrance */}
              <div className="flex items-end justify-center h-[138px] sm:h-[156px] mb-1">
                <motion.div
                  initial={{ x: viaCurtain ? -190 : -320, opacity: 0, rotate: -4 }}
                  animate={{
                    x: 0,
                    opacity: 1,
                    y: [0, -10, 0, -7, 0, -3, 0],
                    rotate: [0, 2, -2, 1.5, -1, 0],
                  }}
                  transition={{
                    x: { duration: 1.45, delay: viaCurtain ? 0.12 : 0, ease: EASE },
                    opacity: { duration: 0.5, delay: viaCurtain ? 0.12 : 0 },
                    y: { duration: 1.45, delay: viaCurtain ? 0.12 : 0, ease: "easeInOut" },
                    rotate: { duration: 1.45, delay: viaCurtain ? 0.12 : 0, ease: "easeInOut" },
                  }}
                  className="w-[144px] sm:w-[162px] aspect-square select-none pointer-events-none"
                >
                  <img
                    src="/images/lingnan-lion.jpg"
                    alt="岭南学院红灰小狮子"
                    className="w-full h-full object-contain"
                  />
                </motion.div>
              </div>

              <motion.div
                initial={viaCurtain ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.65, delay: viaCurtain ? 0 : 0.5, ease: EASE }}
              >
                <h1 className="font-display text-[52px] sm:text-[66px] font-bold tracking-[0.08em] text-oxford leading-none">
                  寻津
                </h1>
                <p className="mt-3 text-[16.5px] sm:text-[18px] text-ink-secondary">
                  {atlasSchools.length} 所院校 · 真实门槛匹配
                </p>
              </motion.div>

              <div
                className={cn(
                  "mt-8 flex flex-col items-center gap-4",
                  "transition-[opacity,transform] duration-[600ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
                  ctaIn ? "opacity-100 translate-y-0" : "opacity-0 translate-y-[14px]"
                )}
              >
                <button
                  onClick={startFreshChat}
                  className="h-13 px-10 py-3.5 rounded-full bg-oxford text-paper-light text-[17px] font-medium shadow-float hover:bg-oxford-hover transition-all flex items-center gap-2 group"
                >
                  <span>开始</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </button>

                <div className="flex items-center gap-4 text-[13.5px] text-ink-muted">
                  <button
                    onClick={() => fileRef.current?.click()}
                    className="hover:text-oxford underline underline-offset-4 decoration-rule-strong hover:decoration-oxford transition-colors"
                  >
                    直接传简历
                  </button>
                  <span className="text-rule-strong">·</span>
                  <Link
                    href="/atlas"
                    className="hover:text-oxford underline underline-offset-4 decoration-rule-strong hover:decoration-oxford transition-colors"
                  >
                    世界地图
                  </Link>
                  <span className="text-rule-strong">·</span>
                  <Link
                    href="/map"
                    className="hover:text-oxford underline underline-offset-4 decoration-rule-strong hover:decoration-oxford transition-colors"
                  >
                    全部项目
                  </Link>
                </div>
              </div>
            </div>

            {/* Seamless East-West University Risograph Postcard Backdrop */}
            <motion.div
              initial={viaCurtain ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.9, delay: viaCurtain ? 0 : 0.3, ease: EASE }}
              className="relative w-full max-w-[1320px] mx-auto -mt-4 sm:-mt-10 pointer-events-none select-none"
            >
              <div
                className="relative w-full aspect-[16/6.0] overflow-hidden"
                style={{
                  WebkitMaskImage:
                    "linear-gradient(to bottom, transparent 0%, black 28%, black 98%, transparent 100%), linear-gradient(to right, transparent 0%, black 6%, black 94%, transparent 100%)",
                  WebkitMaskComposite: "source-in",
                  maskImage:
                    "linear-gradient(to bottom, transparent 0%, black 28%, black 98%, transparent 100%), linear-gradient(to right, transparent 0%, black 6%, black 94%, transparent 100%)",
                  maskComposite: "intersect",
                }}
              >
                <img
                  src="/images/campus-hero.jpg"
                  alt="东西方高校建筑孔版插画"
                  className="w-full h-full object-cover object-bottom mix-blend-multiply"
                  style={{ filter: "brightness(1.07) contrast(1.06) saturate(1.05)" }}
                />
              </div>
            </motion.div>
          </motion.section>
        )}

        {/* ════════════════════════════════════════════════════════ */}
        {/* SCREEN 1 · 极简定范围（只有 3 个滑杆 + 1 个大数字）        */}
        {/* ════════════════════════════════════════════════════════ */}
        {screen === "levers" && (
          <motion.section
            key="levers"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -14 }}
            transition={{ duration: 0.4, ease: EASE }}
            className="max-w-[980px] mx-auto px-6 py-8 sm:py-14"
          >
            {/* Whisper-quiet single-line baseline summary */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-rule/80 text-[14px]">
              <button
                onClick={() => setBaselineOpen((v) => !v)}
                className="text-ink-secondary hover:text-oxford transition-colors flex flex-wrap items-center gap-x-2"
              >
                <span>{schoolLabel}</span>
                <span className="text-rule-strong">·</span>
                <span>均分 {state.gpaBand}</span>
                <span className="text-rule-strong">·</span>
                <span>雅思 {state.language}</span>
                <span className="text-rule-strong">·</span>
                <span>{discLabel}</span>
                <span className="ml-1.5 text-oxford underline underline-offset-4 decoration-oxford/40 text-[13px]">
                  {baselineOpen ? "收起" : "修改"}
                </span>
              </button>

              <div className="flex items-center gap-3 text-[13px] text-ink-muted">
                {resumeNote && <span className="text-sage font-medium">{resumeNote}</span>}
                <button
                  onClick={() => fileRef.current?.click()}
                  className="hover:text-oxford flex items-center gap-1 transition-colors"
                >
                  <Paperclip className="w-3.5 h-3.5 text-vermilion" />
                  <span>传简历</span>
                </button>
                <button
                  onClick={resetAll}
                  className="hover:text-ink"
                  title="重置"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Collapsible baseline editor (hidden by default → zero clutter!) */}
            <AnimatePresence>
              {baselineOpen && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden border-b border-rule/80"
                >
                  <div className="py-5 space-y-3.5 text-[13.5px]">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-ink-muted mr-1">学校</span>
                        {(["中山大学", "其他"] as const).map((sc) => (
                          <button
                            key={sc}
                            onClick={() => {
                              setShowCustomSchool(sc === "其他");
                              reEvaluate({ ...state, school: sc });
                            }}
                            className={cn(
                              "px-3 py-1 rounded-full transition-colors",
                              state.school === sc
                                ? "bg-oxford text-paper-light"
                                : "text-ink-secondary hover:bg-paper-well"
                            )}
                          >
                            {sc}
                          </button>
                        ))}
                        {showCustomSchool && state.school === "其他" && (
                          <input
                            value={state.customSchool ?? ""}
                            onChange={(e) =>
                              setState((s) => ({ ...s, customSchool: e.target.value }))
                            }
                            placeholder="学校名"
                            className="h-8 w-28 px-3 rounded-full bg-paper-card border border-rule-strong text-[13px] focus:outline-none focus:border-oxford"
                          />
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <span className="text-ink-muted mr-1">均分</span>
                        {(["<80", "80-85", "85-90", "90+"] as GpaBand[]).map((g) => (
                          <button
                            key={g}
                            onClick={() => reEvaluate({ ...state, gpaBand: g })}
                            className={cn(
                              "px-2.5 py-1 rounded-full tabular-nums transition-colors",
                              state.gpaBand === g
                                ? "bg-oxford text-paper-light"
                                : "text-ink-secondary hover:bg-paper-well"
                            )}
                          >
                            {g}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1">
                        <span className="text-ink-muted mr-1">雅思</span>
                        {(["未考", "6.5", "7.0+"] as LangStatus[]).map((l) => (
                          <button
                            key={l}
                            onClick={() => reEvaluate({ ...state, language: l })}
                            className={cn(
                              "px-2.5 py-1 rounded-full tabular-nums transition-colors",
                              state.language === l
                                ? "bg-oxford text-paper-light"
                                : "text-ink-secondary hover:bg-paper-well"
                            )}
                          >
                            {l}
                          </button>
                        ))}
                      </div>

                      <button
                        onClick={() =>
                          reEvaluate({ ...state, hasInternship: !state.hasInternship })
                        }
                        className={cn(
                          "px-3 py-1 rounded-full transition-colors inline-flex items-center gap-1",
                          state.hasInternship
                            ? "bg-sage-soft text-sage font-medium"
                            : "text-ink-secondary hover:bg-paper-well"
                        )}
                      >
                        {state.hasInternship && <Check className="w-3 h-3" />}
                        {state.hasInternship ? "有实习" : "无实习"}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-ink-muted mr-1">方向</span>
                        {DISCIPLINES.map((d) => (
                          <button
                            key={d.id}
                            onClick={() => reEvaluate({ ...state, discipline: d.id })}
                            className={cn(
                              "px-2.5 py-1 rounded-full transition-colors",
                              state.discipline === d.id
                                ? "bg-oxford text-paper-light"
                                : "text-ink-secondary hover:bg-paper-well"
                            )}
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-ink-muted mr-1">地区</span>
                        {REGIONS.map((r) => (
                          <button
                            key={r.value}
                            onClick={() => reEvaluate({ ...state, regionFilter: r.value })}
                            className={cn(
                              "px-2.5 py-1 rounded-full transition-colors",
                              state.regionFilter === r.value
                                ? "bg-brass text-white"
                                : "text-ink-secondary hover:bg-paper-well"
                            )}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Airy 2-Column Editorial Layout — NO nested card-boxes! */}
            <div className="grid grid-cols-1 md:grid-cols-[1.15fr_0.85fr] gap-12 md:gap-16 pt-12 sm:pt-16 items-center">
              {/* LEFT: Just 3 spacious levers directly on kraft paper */}
              <div className="space-y-10">
                {/* Lever 1 */}
                <div>
                  <div className="flex items-baseline justify-between mb-3">
                    <span className="text-[15px] text-ink-muted">排名底线</span>
                    <span className="font-display text-[24px] font-bold text-ink tabular-nums">
                      {state.rankingFloor === 999 ? "不限" : `QS ${state.rankingFloor}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {RANKING_STEPS.map((st) => (
                      <button
                        key={st.value}
                        onClick={() => reEvaluate({ ...state, rankingFloor: st.value })}
                        className={cn(
                          "flex-1 py-2.5 rounded-full text-[14.5px] font-medium transition-all",
                          state.rankingFloor === st.value
                            ? "bg-oxford text-paper-light shadow-paper"
                            : "text-ink-secondary hover:bg-paper-well/80 border border-rule"
                        )}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Lever 2 */}
                <div>
                  <div className="flex items-baseline justify-between mb-3">
                    <span className="text-[15px] text-ink-muted">预算上限</span>
                    <div className="flex items-baseline gap-3">
                      <button
                        onClick={() =>
                          reEvaluate({ ...state, includeLiving: !state.includeLiving })
                        }
                        className="text-[12.5px] text-ink-muted hover:text-oxford underline underline-offset-4 decoration-rule-strong"
                      >
                        {state.includeLiving ? "已含参考生活费" : "仅算学费"}
                      </button>
                      <span className="font-display text-[24px] font-bold text-ink tabular-nums">
                        {sliderDraftBudget >= 100 || state.budgetWan === 999
                          ? "不限"
                          : `${sliderDraftBudget} 万`}
                      </span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={100}
                    step={5}
                    value={state.budgetWan === 999 ? 100 : sliderDraftBudget}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      handleBudgetSlide(v >= 100 ? 999 : v);
                    }}
                    className="w-full accent-[#134957] cursor-pointer h-2"
                    aria-label="预算上限滑杆"
                  />
                  <div className="flex justify-between text-[12px] text-ink-faint mt-1.5 tabular-nums">
                    <span>25万</span>
                    <span>50万</span>
                    <span>75万</span>
                    <span>不限</span>
                  </div>
                </div>

                {/* Lever 3 */}
                <div>
                  <div className="flex items-baseline justify-between mb-3">
                    <span className="text-[15px] text-ink-muted">毕业去向</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {CAREER_OPTIONS.map((c) => (
                      <button
                        key={c.value}
                        onClick={() => reEvaluate({ ...state, careerGoal: c.value })}
                        className={cn(
                          "flex-1 py-2.5 rounded-full text-[15px] font-medium transition-all",
                          state.careerGoal === c.value
                            ? "bg-oxford text-paper-light shadow-paper"
                            : "text-ink-secondary hover:bg-paper-well/80 border border-rule"
                        )}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* RIGHT: Giant naked number printed directly on kraft paper */}
              <div className="md:border-l md:border-rule/80 md:pl-12 space-y-6">
                <div>
                  <div className="text-[13px] text-ink-muted mb-1">已知费用符合</div>
                  <div className="flex items-baseline gap-3">
                    <motion.div
                      key={evaluation.matchedCount}
                      initial={{ opacity: 0.4, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="font-display text-[76px] sm:text-[88px] font-bold text-oxford leading-none tabular-nums"
                    >
                      {evaluation.matchedCount}
                    </motion.div>
                    <span className="text-[16px] text-ink-muted">项</span>
                  </div>
                  <div className="text-[12.5px] text-ink-faint mt-2 tabular-nums">
                    另有 {evaluation.unknownFeeCount} 项费用待核
                  </div>
                </div>

                {/* Hairline tier bar */}
                <div className="space-y-2 max-w-[300px]">
                  <div className="h-1.5 w-full rounded-full overflow-hidden bg-paper-dark/50 flex">
                    <div
                      className="h-full bg-vermilion transition-all duration-300"
                      style={{ width: `${(evaluation.tiers.reach / totalTiers) * 100}%` }}
                    />
                    <div
                      className="h-full bg-oxford transition-all duration-300"
                      style={{ width: `${(evaluation.tiers.match / totalTiers) * 100}%` }}
                    />
                    <div
                      className="h-full bg-sage transition-all duration-300"
                      style={{ width: `${(evaluation.tiers.safety / totalTiers) * 100}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[13px] font-medium tabular-nums">
                    <span className="text-vermilion">冲 {evaluation.tiers.reach}</span>
                    <span className="text-oxford">稳 {evaluation.tiers.match}</span>
                    <span className="text-sage">保 {evaluation.tiers.safety}</span>
                  </div>
                </div>

                {/* Single crisp insight line */}
                <div className="flex items-start gap-2.5 max-w-[340px]">
                  <LionSmall />
                  <p className="pl-2.5 border-l-2 border-l-vermilion text-[14px] leading-[1.6] text-ink-secondary">
                    {insightText}
                  </p>
                </div>

                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    onClick={() => setScreen("summary")}
                    className="h-12 px-7 rounded-full bg-oxford text-paper-light text-[15.5px] font-medium shadow-float hover:bg-oxford-hover transition-all inline-flex items-center gap-2 group"
                  >
                    <span>看初筛清单</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </button>
                  <button
                    onClick={() => setScreen("chat")}
                    className="text-[14px] text-ink-muted hover:text-oxford underline underline-offset-4 decoration-rule-strong"
                  >
                    回到对话
                  </button>
                </div>
              </div>
            </div>
          </motion.section>
        )}

        {/* ════════════════════════════════════════════════════════ */}
        {/* SCREEN 2 · 居中大字号「指点迷津」对话 + 可选内嵌对比卡     */}
        {/* ════════════════════════════════════════════════════════ */}
        {screen === "chat" && (
          <motion.section
            key="chat"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.35, ease: EASE }}
            // Height follows the conversation (capped at the viewport) so the composer sits right
            // under the latest reply instead of being pinned to the bottom of an empty screen.
            className="flex flex-col max-h-[calc(100vh-64px)] w-full"
          >
            {/* Ultra-clean top bar */}
            <div className="border-b border-rule/75 bg-paper/95 backdrop-blur-sm shrink-0">
              <div className="max-w-[760px] mx-auto px-5 py-2.5 flex items-center justify-between gap-3 text-[13.5px]">
                <button
                  onClick={() => setScreen("intro")}
                  className="text-ink-muted hover:text-oxford inline-flex items-center gap-1 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>首页</span>
                </button>
                <div className="text-ink-secondary tabular-nums">
                  已聊 <strong className="text-oxford">{Object.keys(agentState.slots).length}</strong> 项
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setScreen("levers")}
                    className="text-ink-muted hover:text-oxford"
                  >
                    调条件
                  </button>
                  <button
                    onClick={() => setScreen("summary")}
                    className="h-8 px-3.5 rounded-full bg-oxford text-paper-light text-[13px] font-medium hover:bg-oxford-hover transition-colors"
                  >
                    看清单
                  </button>
                </div>
              </div>
            </div>

            {/* Spacious Centered Q&A Stream */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5">
              <div className="max-w-[740px] mx-auto py-8 space-y-7">
                {messages.map((m) => (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, ease: EASE }}
                    className={cn(
                      "flex gap-3 items-start",
                      m.role === "user" ? "justify-end" : "justify-start"
                    )}
                  >
                    {m.role === "agent" && <LionSmall />}
                    <div
                      className={cn(
                        "leading-[1.75] text-[17.5px] sm:text-[18.5px] whitespace-pre-line",
                        m.role === "user"
                          ? "max-w-[80%] px-5 py-2.5 rounded-3xl rounded-br-md bg-oxford text-paper-light"
                          : "max-w-[90%] text-ink pt-0.5 space-y-3"
                      )}
                    >
                      {m.insight && (
                        <div className="px-4 py-2.5 rounded-r-2xl bg-vermilion-soft/50 border-l-[3px] border-l-vermilion text-[15px] sm:text-[15.5px] leading-[1.65] text-ink">
                          <span className="font-bold text-vermilion mr-2">点拨</span>
                          <span>{m.insight}</span>
                        </div>
                      )}
                      <div>{m.text}</div>
                    </div>
                  </motion.div>
                ))}

                {/* Whisper-light contextual actions below active question */}
                {!chatBusy && activeQuestion && (
                  <div className="pl-12 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2.5 text-[14px]">
                      {(activeQuestion.options ?? []).map((opt) => (
                        <button
                          key={opt}
                          onClick={() => {
                            if (activeQuestion.slot === "school" && opt === "其他") {
                              setOtherSchoolMode(true);
                            } else {
                              handleChatSend(opt);
                            }
                          }}
                          className={cn(
                            "px-4 py-1.5 rounded-full border transition-colors",
                            activeQuestion.slot === "school" &&
                              opt === "其他" &&
                              otherSchoolMode
                              ? "bg-oxford text-paper-light border-oxford"
                              : "bg-paper-card border-rule text-ink-secondary hover:border-oxford hover:text-oxford"
                          )}
                        >
                          {opt}
                        </button>
                      ))}
                      <button
                        onClick={handleSkipCurrentQ}
                        className="text-[13.5px] text-ink-faint hover:text-vermilion underline underline-offset-4 decoration-rule"
                      >
                        先跳过
                      </button>
                      {evaluation.pair && (
                        <button
                          onClick={() => setShowInlinePair((v) => !v)}
                          className="text-[13.5px] text-oxford hover:underline underline-offset-4 decoration-oxford/40"
                        >
                          {showInlinePair ? "收起对比" : "对比两所"}
                        </button>
                      )}
                    </div>

                    {activeQuestion.slot === "school" && otherSchoolMode && (
                      <div className="flex items-center gap-2 max-w-[420px]">
                        <input
                          autoFocus
                          value={otherSchoolText}
                          onChange={(e) => setOtherSchoolText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && otherSchoolText.trim()) {
                              handleChatSend(otherSchoolText.trim());
                            }
                          }}
                          placeholder="填写学校和学院..."
                          className="flex-1 h-10 px-4 rounded-full bg-paper-card border border-oxford/50 text-[15px] focus:outline-none focus:border-oxford"
                        />
                        <button
                          onClick={() => {
                            if (otherSchoolText.trim()) handleChatSend(otherSchoolText.trim());
                          }}
                          disabled={!otherSchoolText.trim()}
                          className="h-10 px-4 rounded-full bg-oxford text-paper-light text-[14px] disabled:opacity-40"
                        >
                          确认
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Optional inline A/B comparison pair right inside the Q&A stream! */}
                <AnimatePresence>
                  {showInlinePair && evaluation.pair && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      className="pl-12 space-y-2.5"
                    >
                      <div className="flex items-center justify-between text-[12.5px] text-ink-muted">
                        <span>
                          <strong className="text-vermilion mr-1.5">
                            {evaluation.pair.dimension}
                          </strong>
                          {evaluation.pair.prompt}
                        </span>
                        <button
                          onClick={handleSkipPair}
                          className="hover:text-oxford inline-flex items-center gap-1"
                        >
                          <Shuffle className="w-3 h-3" />
                          换一对
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        {([
                          { card: evaluation.pair.left, other: evaluation.pair.right },
                          { card: evaluation.pair.right, other: evaluation.pair.left },
                        ] as const).map(({ card, other }) => (
                          <div
                            key={card.id}
                            className="p-4 rounded-2xl bg-paper-card border border-rule hover:border-oxford/50 transition-colors flex flex-col justify-between gap-3"
                          >
                            <div>
                              <div className="flex items-center justify-between text-[11.5px] text-ink-muted">
                                <span>
                                  {card.country.replace("中国", "")} · {card.qsRank}
                                </span>
                                <span className={cn("font-semibold", tierDotColor(card.tier))}>
                                  {card.tier}
                                </span>
                              </div>
                              <div className="font-display text-[18px] font-bold text-ink mt-0.5 leading-snug">
                                {card.schoolName}
                              </div>
                              <div className="text-[13.5px] text-oxford line-clamp-1">
                                {card.name}
                              </div>
                              <div className="text-[12.5px] text-ink-secondary mt-1.5">
                                {card.tuitionDisplay} · {card.durationText}
                              </div>
                            </div>
                            <button
                              onClick={() =>
                                handlePickCard(card, other, evaluation.pair!.dimension)
                              }
                              className="w-full h-9 rounded-full bg-oxford text-paper-light text-[13.5px] font-medium hover:bg-oxford-hover transition-colors"
                            >
                              更想去这所
                            </button>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {chatBusy && (
                  <div className="flex items-center gap-3">
                    <LionSmall />
                    <div className="text-[16px] text-ink-muted">
                      正在思考...
                    </div>
                  </div>
                )}

                <div ref={chatEndRef} className="h-4" />
              </div>
            </div>

            {/* Clean centered composer */}
            <div className="shrink-0 border-t border-rule/80 bg-paper/95 backdrop-blur-md px-5 py-3.5">
              <div className="max-w-[740px] mx-auto flex items-center gap-2 p-1.5 pl-3 rounded-full bg-paper-card border border-rule-strong shadow-paper focus-within:border-oxford transition-colors">
                <button
                  onClick={() => fileRef.current?.click()}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-ink-muted hover:text-vermilion hover:bg-paper-well shrink-0"
                  title="上传简历 PDF"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <input
                  ref={chatInputRef}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleChatSend();
                  }}
                  placeholder="直接打字回复..."
                  className="flex-1 bg-transparent text-[16px] text-ink placeholder:text-ink-faint focus:outline-none min-w-0"
                />
                <button
                  onClick={() => handleChatSend()}
                  disabled={chatBusy || !chatInput.trim()}
                  className="w-10 h-10 rounded-full bg-oxford text-paper-light flex items-center justify-center disabled:opacity-30 hover:bg-oxford-hover shrink-0"
                  aria-label="发送"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          </motion.section>
        )}

        {/* ════════════════════════════════════════════════════════ */}
        {/* SCREEN 3 · 阶段结论小报（角落小印章 + 精简冲稳保）         */}
        {/* ════════════════════════════════════════════════════════ */}
        {screen === "summary" && (
          <motion.section
            key="summary"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.4, ease: EASE }}
            className="max-w-[920px] mx-auto px-6 py-8 sm:py-12 space-y-9"
          >
            {/* Slim top bar */}
            <div className="flex items-center justify-between pb-4 border-b border-rule/80 text-[13.5px] text-ink-muted">
              <button
                onClick={() => setScreen("levers")}
                className="hover:text-oxford inline-flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>回沙盘调条件</span>
              </button>
              <button
                onClick={() => setScreen("chat")}
                className="hover:text-oxford"
              >
                继续和狮顾问聊
              </button>
            </div>

            {/* Header + DEMOTED small vermilion stamp seal */}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-[600px]">
                <h2 className="font-display text-[32px] sm:text-[36px] font-bold text-oxford leading-tight">
                  你的初筛清单
                </h2>
                <p className="text-[15.5px] text-ink-secondary mt-2 leading-relaxed">
                  {insightText}
                </p>
                {state.preferences.length > 0 && (
                  <p className="text-[13.5px] text-ink-muted mt-2">
                    刚才的取舍：{state.preferences.map((p) => p.summary).join(" · ")}
                  </p>
                )}
              </div>

              {/* Tiny demoted stamp seal */}
              <div className="shrink-0 -rotate-3 px-4 py-2 rounded-lg border-2 border-vermilion text-vermilion bg-vermilion-soft/40 text-center">
                <div className="text-[10px] tracking-[0.22em] opacity-80">倾向印章</div>
                <div className="font-display text-[18px] font-bold leading-tight">
                  {evaluation.seal.title}
                </div>
              </div>
            </div>

            {/* Top hard gaps (simple inline borderless list!) */}
            {evaluation.hardGaps.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-4 border-y border-rule/80 text-[14px]">
                <span className="text-ink-muted text-[13px]">眼下最紧：</span>
                {evaluation.hardGaps.map((g) => (
                  <span key={g.id} className="inline-flex items-center gap-1.5 text-ink">
                    <span
                      className={cn(
                        "w-1.5 h-1.5 rounded-full",
                        g.severity === "high" ? "bg-vermilion" : "bg-brass"
                      )}
                    />
                    <span className="font-medium">{g.label}</span>
                  </span>
                ))}
              </div>
            )}

            {/* Editorial hairline-separated 冲 / 稳 / 保 list */}
            <div className="space-y-6">
              {evaluation.buckets.map((b) => (
                <div key={b.label} className="space-y-2.5">
                  <div className="flex items-baseline gap-2.5">
                    <span className={cn("font-display text-[20px] font-bold", tierDotColor(b.label))}>
                      {b.label}
                    </span>
                    <span className="text-[12.5px] text-ink-faint tabular-nums">
                      共{" "}
                      {b.label === "冲刺"
                        ? evaluation.tiers.reach
                        : b.label === "匹配"
                          ? evaluation.tiers.match
                          : evaluation.tiers.safety}{" "}
                      项 · 不预测录取率
                    </span>
                  </div>
                  {b.items.length === 0 ? (
                    <div className="text-[14px] text-ink-faint">
                      当前条件暂无这一档，可回沙盘放宽一档。
                    </div>
                  ) : (
                    <div className="divide-y divide-rule/70 border-t border-rule/70">
                      {b.items.map((item) => (
                        <Link
                          key={item.id}
                          href={`/programs/${encodeURIComponent(item.id)}`}
                          className="py-3.5 flex flex-wrap items-baseline justify-between gap-3 group hover:bg-paper-well/40 px-2 -mx-2 rounded-xl transition-colors"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-[16px] text-ink group-hover:text-oxford">
                              {item.schoolName}
                            </span>
                            <span className="text-[14.5px] text-ink-secondary ml-2.5">
                              {item.name}
                            </span>
                          </div>
                          <div className="text-[13px] text-ink-muted shrink-0 tabular-nums">
                            {item.country.replace("中国", "")} · {item.tuitionDisplay} ·{" "}
                            {item.durationText}
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {evaluation.unknownFeeCount > 0 && (
              <p className="text-[13px] text-ink-faint">
                注：另有 {evaluation.unknownFeeCount} 项「费用待核验」未被预算滑杆误杀，可点开世界地图或{" "}
                <Link href="/map" className="underline hover:text-oxford">
                  全部项目表
                </Link>{" "}
                逐项核对。
              </p>
            )}

            {/* Quiet bottom action bar */}
            <div className="pt-4 border-t border-rule/80 flex flex-wrap items-center gap-3">
              <button
                onClick={() => {
                  setMapFilteredOnly(true);
                  openDrawer("map");
                }}
                className="h-11 px-6 rounded-full bg-oxford text-paper-light text-[14.5px] font-medium hover:bg-oxford-hover inline-flex items-center gap-2"
              >
                <Globe className="w-4 h-4" />
                <span>世界地图看分布</span>
              </button>
              <button
                onClick={() => setScreen("timeline")}
                className="h-11 px-5 rounded-full border border-rule-strong text-[14.5px] text-ink hover:border-oxford inline-flex items-center gap-1.5"
              >
                <CalendarClock className="w-4 h-4 text-oxford" />
                <span>时间线查冲突</span>
              </button>
              <button
                onClick={() => openDrawer("tools")}
                className="h-11 px-5 rounded-full border border-rule-strong text-[14.5px] text-ink hover:border-oxford inline-flex items-center gap-1.5"
              >
                <SlidersHorizontal className="w-4 h-4 text-vermilion" />
                <span>邮件 · 审核 · 文书</span>
              </button>
            </div>
          </motion.section>
        )}

        {/* ════════════════════════════════════════════════════════ */}
        {/* SCREEN 4 · 时间线拼图（独立一屏，不挤主页面）              */}
        {/* ════════════════════════════════════════════════════════ */}
        {screen === "timeline" && (
          <motion.section
            key="timeline"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.35, ease: EASE }}
            className="max-w-[920px] mx-auto px-6 py-8 sm:py-12 space-y-7"
          >
            <div className="flex items-center justify-between pb-4 border-b border-rule/80 text-[13.5px] text-ink-muted">
              <button
                onClick={() => setScreen("summary")}
                className="hover:text-oxford inline-flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>返回结论</span>
              </button>
              <span>点击任务，再点目标时间段</span>
            </div>

            <h2 className="font-display text-[28px] font-bold text-oxford">
              时间线冲突检查
            </h2>

            <div className="flex flex-wrap gap-2">
              {TIMELINE_TASKS.map((t) => {
                const placed = timelinePlacement[t.id];
                const active = activeTaskId === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => setActiveTaskId(t.id)}
                    className={cn(
                      "px-4 py-2 rounded-full border text-[13.5px] transition-all",
                      active
                        ? "bg-vermilion text-white border-vermilion font-medium"
                        : placed
                          ? "bg-paper-card text-ink border-rule-strong"
                          : "text-ink-secondary border-rule hover:border-oxford"
                    )}
                  >
                    {t.label}
                    {placed && (
                      <span
                        className={cn(
                          "ml-1.5 text-[11.5px]",
                          active ? "text-white/85" : "text-ink-muted"
                        )}
                      >
                        · {TIMELINE_SLOTS.find((s) => s.id === placed)?.short}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {TIMELINE_SLOTS.map((slot) => {
                const items = TIMELINE_TASKS.filter(
                  (t) => timelinePlacement[t.id] === slot.id
                );
                return (
                  <button
                    key={slot.id}
                    onClick={() =>
                      setTimelinePlacement((prev) => ({ ...prev, [activeTaskId]: slot.id }))
                    }
                    className="text-left p-4 rounded-2xl border border-dashed border-rule-strong hover:border-oxford min-h-[124px] flex flex-col gap-2.5 transition-colors bg-paper-card/60"
                  >
                    <div className="text-[13px] font-bold text-oxford">{slot.label}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {items.length === 0 ? (
                        <span className="text-[12px] text-ink-faint">点此放入</span>
                      ) : (
                        items.map((it) => (
                          <span
                            key={it.id}
                            className="px-2.5 py-0.5 rounded-full bg-paper-card border border-rule text-[12px] text-ink"
                          >
                            {it.label}
                          </span>
                        ))
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2.5 pt-2">
              {timelineConflicts.length === 0 ? (
                <div className="text-[14.5px] text-sage font-medium">
                  目前没有明显窗口撞车，可以按这个节奏推进。
                </div>
              ) : (
                timelineConflicts.map((c) => (
                  <div
                    key={c.title}
                    className="pl-3.5 border-l-[3px] border-l-vermilion py-1 text-[14.5px]"
                  >
                    <div className="font-semibold text-ink flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-vermilion" />
                      {c.title}
                    </div>
                    <p className="text-ink-secondary text-[13.5px] mt-0.5">{c.advice}</p>
                  </div>
                ))
              )}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Slide-over Drawer: World Map + 4 DeepSeek Tools */}
      <AnimatePresence>
        {drawerOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerOpen(false)}
              className="fixed inset-0 z-50 bg-ink/25 backdrop-blur-[2px]"
            />
            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 280, damping: 32 }}
              className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-[780px] bg-paper-card border-l border-rule shadow-drawer flex flex-col"
            >
              <div className="px-6 py-4 border-b border-rule bg-paper-light flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setDrawerTab("map")}
                    className={cn(
                      "px-4 py-1.5 rounded-full text-[14px] transition-colors",
                      drawerTab === "map"
                        ? "bg-oxford text-paper-light font-medium"
                        : "text-ink-secondary hover:bg-paper-well hover:text-ink"
                    )}
                  >
                    世界地图
                  </button>
                  <button
                    onClick={() => setDrawerTab("tools")}
                    className={cn(
                      "px-4 py-1.5 rounded-full text-[14px] transition-colors",
                      drawerTab === "tools"
                        ? "bg-oxford text-paper-light font-medium"
                        : "text-ink-secondary hover:bg-paper-well hover:text-ink"
                    )}
                  >
                    申请工具
                  </button>
                </div>
                <button
                  onClick={() => setDrawerOpen(false)}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-ink-muted hover:bg-paper-well hover:text-ink"
                  aria-label="关闭"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6">
                {drawerTab === "map" && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <span className="text-ink-secondary">
                        {mapFilteredOnly
                          ? `红色标出当前沙盘剩余的 ${evaluation.matchedCount} 项已知费用分布`
                          : `正在查看全部 ${atlasSchools.length} 所院校分布`}
                      </span>
                      <button
                        onClick={() => setMapFilteredOnly((v) => !v)}
                        className="px-3 py-1 rounded-full border border-rule bg-paper text-ink hover:border-oxford text-[12px]"
                      >
                        {mapFilteredOnly ? `切换为全库 ${atlasSchools.length} 校` : "只高亮沙盘剩余池"}
                      </button>
                    </div>
                    <WorldAtlas
                      schools={atlasSchools}
                      compact
                      highlightCounts={mapFilteredOnly ? evaluation.countryCounts : undefined}
                    />
                  </div>
                )}

                {drawerTab === "tools" && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { id: "timeline" as const, label: "时间线/签约", icon: CalendarClock },
                        { id: "email" as const, label: "邮件解读", icon: Mail },
                        { id: "audit" as const, label: "材料审核", icon: CheckSquare },
                        { id: "essay" as const, label: "文书指导", icon: FileText },
                      ].map((t) => {
                        const Icon = t.icon;
                        return (
                          <button
                            key={t.id}
                            onClick={() => {
                              setToolKind(t.id);
                              setToolOutput("");
                            }}
                            className={cn(
                              "px-3 py-2.5 rounded-xl border text-[13.5px] font-medium flex items-center justify-center gap-1.5 transition-colors",
                              toolKind === t.id
                                ? "bg-oxford text-paper-light border-oxford"
                                : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                            )}
                          >
                            <Icon className="w-4 h-4" />
                            <span>{t.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <input
                      value={toolTarget}
                      onChange={(e) => setToolTarget(e.target.value)}
                      placeholder="目标学校或项目（可选）"
                      className="w-full h-11 px-4 rounded-xl bg-paper border border-rule text-[14.5px] focus:outline-none focus:border-oxford"
                    />

                    <textarea
                      value={toolInput}
                      onChange={(e) => setToolInput(e.target.value)}
                      rows={5}
                      placeholder={
                        toolKind === "timeline"
                          ? "补充你在纠结的点（比如 DIY 还是签约），留空可直接按当前沙盘基准生成。"
                          : toolKind === "email"
                            ? "粘贴收到的学校邮件正文..."
                            : toolKind === "audit"
                              ? "粘贴递交前的简历、成绩单说明或文书草稿..."
                              : "粘贴你想写的实习/项目经历，或已写好的文书初稿..."
                      }
                      className="w-full p-4 rounded-xl bg-paper border border-rule text-[14.5px] leading-relaxed focus:outline-none focus:border-oxford"
                    />

                    <button
                      onClick={() => runTool(toolKind)}
                      disabled={toolBusy}
                      className="h-10 px-6 rounded-full bg-oxford text-paper-light text-[14px] font-medium hover:bg-oxford-hover disabled:opacity-45 flex items-center gap-2"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>{toolBusy ? "分析中..." : "开始分析"}</span>
                    </button>

                    {toolOutput && (
                      <div className="p-5 rounded-2xl bg-paper border border-rule text-[14.5px] leading-[1.85] text-ink space-y-2 overflow-x-auto [&_h1]:text-[19px] [&_h1]:font-bold [&_h1]:text-oxford [&_h1]:mt-2 [&_h1]:mb-2 [&_h2]:text-[16.5px] [&_h2]:font-bold [&_h2]:text-oxford [&_h2]:mt-4 [&_h2]:mb-1.5 [&_h3]:text-[15px] [&_h3]:font-bold [&_h3]:mt-3 [&_h3]:mb-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-bold [&_table]:w-full [&_table]:border-collapse [&_table]:my-3 [&_table]:text-[13px] [&_th]:border [&_th]:border-rule [&_th]:bg-paper-well [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_td]:border [&_td]:border-rule [&_td]:px-3 [&_td]:py-2">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {toolOutput}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

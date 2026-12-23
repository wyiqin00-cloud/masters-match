"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  Globe,
  Paperclip,
  RotateCcw,
  Send,
  Shuffle,
  SlidersHorizontal,
} from "lucide-react";
import { useApp } from "./AppContext";
import { SandboxDrawer } from "./sandbox/SandboxDrawer";
import { SandboxSummaryScreen } from "./sandbox/SandboxSummaryScreen";
import { SandboxTimelineScreen } from "./sandbox/SandboxTimelineScreen";
import {
  CAREER_OPTIONS,
  DISCIPLINES,
  EASE,
  LionSmall,
  RANKING_STEPS,
  REGIONS,
  SCHOOL_ORIGIN_OPTIONS,
  tierDotColor,
  type DrawerTab,
  type Screen,
  type ToolKind,
} from "./sandbox/shared";
import {
  DEFAULT_SANDBOX_STATE,
  detectTimelineConflicts,
  type GpaBand,
  type LangStatus,
  type SandboxEvaluation,
  type SandboxProgramCard,
  type SandboxState,
} from "@/lib/agent/sandbox-shared";
import {
  AGENT_CHAT_STORAGE_KEY,
  mergeAgentSlotsIntoProfile,
  mergeProfileIntoSandbox,
  mergeSandboxIntoProfile,
  SANDBOX_STORAGE_KEY,
} from "@/lib/profile-sync";
import { SLOT_LABELS } from "@/lib/agent/question-bank";
import {
  parseBudgetMaxWan,
  parseGpa,
  parseLanguage,
  parseRegions,
  pctToGpaBand,
} from "@/lib/agent/slot-parser";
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

interface Props {
  initialEvaluation: SandboxEvaluation;
  atlasSchools: AtlasSchoolItem[];
}

export function SandboxStudio({ initialEvaluation, atlasSchools }: Props) {
  const { profile, setProfile, hasSavedProfile } = useApp();
  const [screen, setScreen] = useState<Screen>("intro");
  const hydratedRef = useRef(false);
  const profileSyncedRef = useRef(false);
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
  const [toolFile, setToolFile] = useState<File | null>(null);
  const [toolOutput, setToolOutput] = useState("");
  const [toolBusy, setToolBusy] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const evalReqId = useRef(0);
  const insightAbortRef = useRef<AbortController | null>(null);
  const stateRef = useRef<SandboxState>(DEFAULT_SANDBOX_STATE);
  const profileRef = useRef(profile);
  const evalCountRef = useRef(initialEvaluation.matchedCount);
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
  const [resultsReady, setResultsReady] = useState(false);
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [otherSchoolMode, setOtherSchoolMode] = useState(false);
  const [otherSchoolText, setOtherSchoolText] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatFallbackNote, setChatFallbackNote] = useState<string | null>(null);
  const [showInlinePair, setShowInlinePair] = useState(false);
  const [ctaIn, setCtaIn] = useState(false);

  // Keep refs fresh so async handlers never read stale closures
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);
  useEffect(() => {
    evalCountRef.current = evaluation.matchedCount;
  }, [evaluation.matchedCount]);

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

  // Restore saved sandbox baseline, timeline, and chat history from localStorage on mount
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    try {
      const raw = localStorage.getItem(SANDBOX_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as {
          state?: SandboxState;
          timelinePlacement?: Record<string, string>;
        };
        if (saved.timelinePlacement && typeof saved.timelinePlacement === "object") {
          setTimelinePlacement(saved.timelinePlacement);
        }
        if (saved.state && typeof saved.state === "object") {
          const merged: SandboxState = { ...DEFAULT_SANDBOX_STATE, ...saved.state };
          stateRef.current = merged;
          setState(merged);
          if (merged.school === "其他" && merged.customSchool) {
            setShowCustomSchool(true);
          }
          reEvaluate(merged);
        }
      }
      const rawChat = localStorage.getItem(AGENT_CHAT_STORAGE_KEY);
      if (rawChat) {
        const savedChat = JSON.parse(rawChat) as {
          agentState?: AgentProfileState;
          turnCount?: number;
          messages?: ChatMessage[];
          activeQuestion?: AgentTurnQuestion | null;
          resultsReady?: boolean;
        };
        if (savedChat.agentState) setAgentState(savedChat.agentState);
        if (typeof savedChat.turnCount === "number") setTurnCount(savedChat.turnCount);
        if (Array.isArray(savedChat.messages)) setMessages(savedChat.messages);
        if (savedChat.activeQuestion) setActiveQuestion(savedChat.activeQuestion);
        if (savedChat.resultsReady) setResultsReady(true);
      }
    } catch {
      // ignore corrupted storage
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reverse bridge: if user edited/uploaded profile on /profile and no sandbox override exists, hydrate once
  useEffect(() => {
    if (profileSyncedRef.current || !hasSavedProfile) return;
    profileSyncedRef.current = true;
    try {
      if (localStorage.getItem(SANDBOX_STORAGE_KEY)) return;
    } catch {
      // ignore
    }
    const hydrated = mergeProfileIntoSandbox(stateRef.current, profile);
    stateRef.current = hydrated;
    setState(hydrated);
    reEvaluate(hydrated);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSavedProfile, profile]);

  // Persist sandbox state & timeline changes
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      localStorage.setItem(
        SANDBOX_STORAGE_KEY,
        JSON.stringify({ state, timelinePlacement })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [state, timelinePlacement]);

  // Persist chat session so refreshing never loses conversation progress
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      if (messages.length === 0 && Object.keys(agentState.slots).length === 0) {
        localStorage.removeItem(AGENT_CHAT_STORAGE_KEY);
      } else {
        localStorage.setItem(
          AGENT_CHAT_STORAGE_KEY,
          JSON.stringify({
            agentState,
            turnCount,
            messages: messages.slice(-40),
            activeQuestion,
            resultsReady,
          })
        );
      }
    } catch {
      // ignore storage quota errors
    }
  }, [agentState, turnCount, messages, activeQuestion, resultsReady]);

  // Close drawer with Escape key
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const timelineConflicts = useMemo(
    () => detectTimelineConflicts(timelinePlacement, state),
    [timelinePlacement, state]
  );

  const reEvaluate = async (
    nextState: SandboxState,
    options?: { askInsight?: string; overrideInsight?: string }
  ) => {
    const reqId = ++evalReqId.current;
    insightAbortRef.current?.abort();
    insightAbortRef.current = null;
    const oldMatched = evalCountRef.current;
    stateRef.current = nextState;
    setState(nextState);
    setProfile(mergeSandboxIntoProfile(profileRef.current, nextState));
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
      evalCountRef.current = data.matchedCount;
      setEvaluation(data);
      setInsightText(options?.overrideInsight ?? data.insight);

      if (options?.askInsight) {
        const ctrl = new AbortController();
        insightAbortRef.current = ctrl;
        setInsightBusy(true);
        fetch("/api/sandbox/insight", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            state: nextState,
            evaluation: data,
            actionSummary: options.askInsight,
          }),
          signal: ctrl.signal,
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (reqId === evalReqId.current && typeof d?.insight === "string" && d.insight.trim()) {
              setInsightText(d.insight.trim());
            }
          })
          .catch(() => {
            // aborted or transient network error — keep deterministic insight
          })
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
      reEvaluate({ ...stateRef.current, budgetWan: val });
    }, 100);
  };

  // Bridge sandbox levers straight into 1-on-1 Q&A without re-asking filled info!
  const buildSlotsFromSandbox = (s: SandboxState): Partial<Record<SlotKey, string>> => {
    const slots: Partial<Record<SlotKey, string>> = {};
    if (s.school === "中山大学") slots.school = "中山大学";
    else if (s.customSchool?.trim()) slots.school = s.customSchool.trim();
    else slots.school = s.school === "其他" ? "其他本科" : `${s.school}高校`;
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

  // Build compact history window (last 6 real turns) for LLM context & follow-ups
  const buildRecentHistory = (msgs: ChatMessage[]) =>
    msgs
      .filter((m) => m.kind !== "error" && m.text.trim().length > 0)
      .slice(-6)
      .map((m) => ({
        role: m.role,
        text: m.text.slice(0, 500),
      }));

  const callChatTurn = async (
    text: string,
    overrideState?: AgentProfileState,
    options?: { hidden?: boolean; action?: "skip_slot" | "ask_lifestyle"; askedSlot?: SlotKey }
  ) => {
    const baseState = overrideState ?? agentState;
    const prevQuestion = activeQuestion;
    const slotBeingAnswered = options?.askedSlot ?? activeQuestion?.slot;
    const isSkip = options?.action === "skip_slot";
    const shown = Boolean(text.trim()) && !options?.hidden && !isSkip;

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
          lastAskedSlot: slotBeingAnswered,
          lastUserMessage: text.trim(),
          action: options?.action,
          history: buildRecentHistory(messages),
          sandboxSummary: `沙盘当前：方向=${stateRef.current.discipline}，地区=${stateRef.current.regionFilter}，预算=${stateRef.current.budgetWan === 999 ? "不限" : `${stateRef.current.budgetWan}万`}，候选池=${evalCountRef.current}项`,
        }),
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload?.error || `请求失败（HTTP ${res.status}）`);
      }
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

      if (data.fallback_reason === "no_key") {
        setChatFallbackNote("未配置 DeepSeek Key，当前使用本地规则问答模式。");
      } else if (data.fallback_reason === "llm_error") {
        setChatFallbackNote("大模型响应超时，本轮已自动切到本地规则模式。");
      } else if (data.provider === "deepseek") {
        setChatFallbackNote(null);
      }

      if (Object.keys(data.updated_slots ?? {}).length > 0) {
        syncSlotsToSandbox(nextSlots);
        setProfile(mergeAgentSlotsIntoProfile(profileRef.current, nextSlots));
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "agent",
          text: nextQ ? `${data.ack}\n${nextQ.text}` : data.ack,
          insight: data.insight,
          citedPrograms: data.cited_programs,
          createdAt: Date.now(),
        },
      ]);

      if (data.next_action === "show_results") {
        setActiveQuestion(null);
        setResultsReady(true);
        // Never abruptly jump away — let the user read the final ack & insight first!
        setMessages((prev) => [
          ...prev,
          {
            id: `banner-${Date.now()}`,
            role: "agent",
            kind: "results_banner",
            text: "关键信息已收齐，可以随时打开初筛清单核对冲稳保与来源。",
            createdAt: Date.now(),
          },
        ]);
      } else {
        setActiveQuestion(nextQ);
        setTimeout(() => chatInputRef.current?.focus(), 80);
      }
    } catch (err) {
      // Restore activeQuestion so the user is NEVER permanently stuck!
      setActiveQuestion(prevQuestion);
      const errMsg = err instanceof Error ? err.message : "网络或服务异常，请重试";
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "agent",
          kind: "error",
          text: `刚才这一步没发成功：${errMsg}`,
          retryText: !isSkip && text.trim() ? text.trim() : undefined,
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setChatBusy(false);
    }
  };

  // Sync answered Q&A slots back into sandbox levers using unified parsers + fresh stateRef!
  const syncSlotsToSandbox = (slots: Partial<Record<SlotKey, string>>) => {
    const next: SandboxState = { ...stateRef.current };
    let changed = false;
    if (slots.school) {
      if (/中山|中大|SYSU|Sun Yat-sen/i.test(slots.school)) {
        next.school = "中山大学";
        next.customSchool = "";
      } else if (/^985/.test(slots.school)) {
        next.school = "985";
        next.customSchool = "";
      } else if (/^211/.test(slots.school)) {
        next.school = "211";
        next.customSchool = "";
      } else if (/双非/.test(slots.school)) {
        next.school = "双非";
        next.customSchool = "";
      } else if (/海本/.test(slots.school)) {
        next.school = "海本";
        next.customSchool = "";
      } else {
        next.school = "其他";
        next.customSchool = slots.school;
      }
      changed = true;
    }
    if (slots.gpa) {
      const parsedGpa = parseGpa(slots.gpa, slots.gpa_scale ?? "");
      if (parsedGpa) {
        next.gpaBand = pctToGpaBand(parsedGpa.pct);
        changed = true;
      }
    }
    if (slots.language || slots.language_score) {
      const parsedLang = parseLanguage(`${slots.language ?? ""} ${slots.language_score ?? ""}`);
      if (parsedLang.band) {
        next.language = parsedLang.band;
        changed = true;
      }
    }
    if (slots.internships && !/^(暂时)?(没有|无|暂无|跳过)/.test(slots.internships.trim())) {
      next.hasInternship = true;
      changed = true;
    }
    if (slots.regions_pref) {
      const regs = parseRegions(slots.regions_pref);
      if (regs.length === 1) {
        next.regionFilter = regs[0];
        changed = true;
      } else if (regs.length > 1) {
        next.regionFilter = "全球";
        changed = true;
      }
    }
    if (slots.budget) {
      const maxWan = parseBudgetMaxWan(slots.budget);
      if (maxWan !== null) {
        next.budgetWan = maxWan === 999 ? 999 : Math.min(95, Math.max(25, maxWan));
        changed = true;
      }
    }
    if (changed) {
      reEvaluate(next);
    }
  };

  // Start fresh 1-on-1 Q&A — bridges saved profile/customized sandbox if present!
  const startFreshChat = (carryBaseline = false) => {
    const initialSlots = carryBaseline ? buildSlotsFromSandbox(stateRef.current) : {};
    const fresh: AgentProfileState = {
      slots: initialSlots,
      skipped: [],
      askedIds: [],
      stage: "core",
      userPath: "default",
    };
    setAgentState(fresh);
    setTurnCount(0);
    setMessages([]);
    setActiveQuestion(null);
    setResultsReady(false);
    setSlotsOpen(false);
    setChatFallbackNote(null);
    setShowInlinePair(false);
    setScreen("chat");
    callChatTurn("", fresh);
  };

  const handleChatSend = (overrideText?: string) => {
    const txt = (overrideText ?? chatInput).trim();
    if (!txt || chatBusy) return;
    setChatInput("");
    callChatTurn(txt);
  };

  // Local instant skip — no noisy user bubble and zero LLM cost!
  const handleSkipCurrentQ = () => {
    if (!activeQuestion || chatBusy) return;
    const slotToSkip = activeQuestion.slot;
    const merged: AgentProfileState = {
      ...agentState,
      skipped: Array.from(new Set([...agentState.skipped, slotToSkip])),
    };
    setAgentState(merged);
    callChatTurn("", merged, { action: "skip_slot", askedSlot: slotToSkip });
  };

  const handleEditLastUserMessage = (msgId: string) => {
    if (chatBusy) return;
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx === -1) return;
    const target = messages[idx];
    if (target.role !== "user") return;
    setChatInput(target.text);
    setMessages((prev) => prev.slice(0, idx));
    setResultsReady(false);
    setTimeout(() => chatInputRef.current?.focus(), 60);
  };

  const handleDeleteSlot = (key: SlotKey) => {
    const nextSlots = { ...agentState.slots };
    delete nextSlots[key];
    const nextState: AgentProfileState = {
      ...agentState,
      slots: nextSlots,
      skipped: agentState.skipped.filter((s) => s !== key),
    };
    setAgentState(nextState);
    setResultsReady(false);
    setProfile(mergeAgentSlotsIntoProfile(profileRef.current, nextSlots));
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

    const base = stateRef.current;
    const nextRound = base.round + 1;
    const nextState: SandboxState = {
      ...base,
      chosenIds: Array.from(new Set([...base.chosenIds, chosen.id])),
      rejectedIds: Array.from(new Set([...base.rejectedIds, skipped.id])),
      shownPairIds: Array.from(new Set([...base.shownPairIds, chosen.id, skipped.id])),
      preferences: [
        ...base.preferences,
        {
          dimension,
          chosenLabel: `${chosen.schoolName} · ${chosen.tuitionDisplay}`,
          skippedLabel: `${skipped.schoolName} · ${skipped.tuitionDisplay}`,
          summary,
        },
      ],
      round: nextRound,
    };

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
    // Update pool deterministically WITHOUT firing a redundant second /api/sandbox/insight LLM call!
    reEvaluate(nextState, {
      overrideInsight: `记下了：${summary}。`,
    });
    callChatTurn(
      `刚才在两张对比卡里（${dimension}），我选了 ${chosen.schoolName} ${chosen.name}（${chosen.tuitionDisplay}，${chosen.durationText}），没选 ${skipped.schoolName} ${skipped.name}（${skipped.tuitionDisplay}，${skipped.durationText}），推断偏向「${summary}」，帮我点拨一下并继续聊。`,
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
        school:
          state.school === "中山大学"
            ? "中山大学"
            : state.customSchool?.trim() || `${state.school}高校`,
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

      let res: Response;
      if (toolFile) {
        const fd = new FormData();
        fd.append("kind", kind);
        fd.append("input", toolInput);
        fd.append("targetProgram", toolTarget);
        fd.append("profile", JSON.stringify(profileSlots));
        fd.append("stream", "1");
        fd.append("file", toolFile);
        res = await fetch("/api/agent/tool", { method: "POST", body: fd });
      } else {
        res = await fetch("/api/agent/tool", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind,
            input: toolInput,
            targetProgram: toolTarget,
            profile: profileSlots,
            stream: true,
          }),
        });
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || `工具调用失败（HTTP ${res.status}）`);
      }

      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("text/plain") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let acc = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          acc += decoder.decode(value, { stream: true });
          setToolOutput(acc);
        }
        if (!acc.trim()) setToolOutput("暂无返回");
      } else {
        const data = await res.json().catch(() => ({}));
        setToolOutput(data.output || data.error || "暂无返回");
      }
    } catch (err) {
      setToolOutput(
        `调用失败：${err instanceof Error ? err.message : "网络或服务异常，请稍后重试"}`
      );
    } finally {
      setToolBusy(false);
    }
  };

  const resetAll = () => {
    setBaselineOpen(false);
    setResumeNote("");
    setShowCustomSchool(false);
    try {
      localStorage.removeItem(SANDBOX_STORAGE_KEY);
      localStorage.removeItem(AGENT_CHAT_STORAGE_KEY);
    } catch {
      // ignore
    }
    setAgentState({
      slots: {},
      skipped: [],
      askedIds: [],
      stage: "core",
      userPath: "default",
    });
    setMessages([]);
    setTurnCount(0);
    setActiveQuestion(null);
    setResultsReady(false);
    setChatFallbackNote(null);
    reEvaluate(DEFAULT_SANDBOX_STATE, {
      overrideInsight: "拖动预算或排名，看看候选池怎么动。",
    });
    setScreen("levers");
  };

  const totalTiers = Math.max(
    1,
    evaluation.tiers.reach + evaluation.tiers.match + evaluation.tiers.safety
  );
  const schoolLabel =
    state.customSchool?.trim() ||
    (state.school === "中山大学"
      ? "中山大学"
      : state.school === "其他"
        ? "其他本科"
        : `${state.school}高校`);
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
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {messages.length > 0 ? (
                    <>
                      <button
                        onClick={() => setScreen("chat")}
                        className="h-12 px-9 rounded-full bg-oxford text-paper-light text-[17px] font-medium shadow-float hover:bg-oxford-hover transition-all flex items-center gap-2 group"
                      >
                        <span>继续上次对话</span>
                        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                      </button>
                      <button
                        onClick={() => startFreshChat(hasSavedProfile)}
                        className="h-12 px-6 rounded-full border border-rule-strong bg-paper-card text-[15px] text-ink-secondary hover:border-oxford hover:text-oxford transition-colors"
                      >
                        重新开始
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => startFreshChat(hasSavedProfile)}
                      className="h-12 px-10 rounded-full bg-oxford text-paper-light text-[17px] font-medium shadow-float hover:bg-oxford-hover transition-all flex items-center gap-2 group"
                    >
                      <span>开始</span>
                      <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                    </button>
                  )}
                </div>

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
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-ink-muted mr-1">学校</span>
                        {SCHOOL_ORIGIN_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            onClick={() => {
                              setShowCustomSchool(opt.value === "其他");
                              reEvaluate({
                                ...state,
                                school: opt.value,
                                customSchool: opt.value === "其他" ? state.customSchool : "",
                              });
                            }}
                            className={cn(
                              "px-3 py-1 rounded-full transition-colors",
                              state.school === opt.value ||
                                (opt.value === "985" && state.school === "中山大学")
                                ? "bg-oxford text-paper-light"
                                : "text-ink-secondary hover:bg-paper-well"
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                        {(showCustomSchool || state.school === "其他" || Boolean(state.customSchool)) && (
                          <input
                            value={state.customSchool ?? ""}
                            onChange={(e) => {
                              const v = e.target.value;
                              setState((s) => ({ ...s, customSchool: v }));
                            }}
                            onBlur={() => reEvaluate(state)}
                            placeholder="具体校名（可选）"
                            className="h-8 w-32 px-3 rounded-full bg-paper-card border border-rule-strong text-[13px] focus:outline-none focus:border-oxford"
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
                    className="w-full braun-slider cursor-pointer"
                    aria-label="预算上限滑杆"
                    aria-valuetext={
                      sliderDraftBudget >= 100 || state.budgetWan === 999
                        ? "不限"
                        : `${sliderDraftBudget} 万元`
                    }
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
                  <div className="flex items-baseline gap-3" aria-live="polite">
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
                  <p
                    className={cn(
                      "pl-2.5 border-l-2 border-l-vermilion text-[14px] leading-[1.6] text-ink-secondary transition-opacity",
                      insightBusy && "opacity-65"
                    )}
                  >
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
            // Height follows the conversation (capped at dynamic viewport height for mobile keyboards)
            className="flex flex-col max-h-[calc(100dvh-64px)] w-full"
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
                <button
                  onClick={() => setSlotsOpen((v) => !v)}
                  className="text-ink-secondary hover:text-oxford tabular-nums inline-flex items-center gap-1.5 underline-offset-4 hover:underline"
                  aria-expanded={slotsOpen}
                  title="查看或删除已记录的条件"
                >
                  <span>
                    已记 <strong className="text-oxford">{Object.keys(agentState.slots).length}</strong> 项
                  </span>
                  <span className="text-[11.5px] text-ink-faint">
                    {slotsOpen ? "收起" : "查看"}
                  </span>
                </button>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setScreen("levers")}
                    className="text-ink-muted hover:text-oxford"
                  >
                    调条件
                  </button>
                  <button
                    onClick={() => setScreen("summary")}
                    className={cn(
                      "h-8 px-3.5 rounded-full text-[13px] font-medium transition-colors",
                      resultsReady
                        ? "bg-vermilion text-white hover:bg-vermilion/90"
                        : "bg-oxford text-paper-light hover:bg-oxford-hover"
                    )}
                  >
                    看清单
                  </button>
                </div>
              </div>

              {/* Transparent editable memory strip */}
              <AnimatePresence>
                {slotsOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden border-t border-rule/60 bg-paper-light/70"
                  >
                    <div className="max-w-[760px] mx-auto px-5 py-3 space-y-2">
                      {Object.keys(agentState.slots).length === 0 ? (
                        <div className="text-[12.5px] text-ink-faint">
                          还没有记录任何条件，回答后会自动显示在这里，识别有误可点 × 删除。
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {(Object.entries(agentState.slots) as [SlotKey, string][]).map(([k, v]) => (
                            <span
                              key={k}
                              className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-paper-card border border-rule text-[12px]"
                            >
                              <span className="text-ink-muted">{SLOT_LABELS[k] ?? k}:</span>
                              <span className="text-ink font-medium max-w-[160px] truncate">{v}</span>
                              <button
                                onClick={() => handleDeleteSlot(k)}
                                className="w-4 h-4 rounded-full text-ink-faint hover:text-vermilion hover:bg-vermilion-soft flex items-center justify-center"
                                aria-label={`删除 ${SLOT_LABELS[k] ?? k}`}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      {agentState.skipped.length > 0 && (
                        <div className="text-[11.5px] text-ink-faint">
                          已跳过：{agentState.skipped.map((s) => SLOT_LABELS[s] ?? s).join("、")}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {chatFallbackNote && (
                <div className="border-t border-brass-border/60 bg-brass-soft/60 px-5 py-1.5 text-center text-[12px] text-brass">
                  {chatFallbackNote}
                </div>
              )}
            </div>

            {/* Spacious Centered Q&A Stream */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5" aria-live="polite">
              <div className="max-w-[740px] mx-auto py-8 space-y-7">
                {messages.map((m, msgIdx) => {
                  const isLastUserMsg =
                    m.role === "user" &&
                    !messages.slice(msgIdx + 1).some((later) => later.role === "user");
                  return (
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
                    {m.kind === "results_banner" ? (
                      <div className="max-w-[90%] px-4 py-3.5 rounded-2xl bg-oxford-soft/70 border border-oxford-border flex flex-wrap items-center justify-between gap-3 text-[15px] text-ink">
                        <span>{m.text}</span>
                        <button
                          onClick={() => setScreen("summary")}
                          className="h-9 px-4 rounded-full bg-oxford text-paper-light text-[13.5px] font-medium hover:bg-oxford-hover inline-flex items-center gap-1.5 shrink-0"
                        >
                          <span>查看初筛清单</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : m.kind === "error" ? (
                      <div className="max-w-[90%] px-4 py-3 rounded-2xl bg-vermilion-soft/70 border border-vermilion-border flex flex-wrap items-center justify-between gap-3 text-[14.5px] text-ink">
                        <span className="inline-flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-vermilion shrink-0" />
                          <span>{m.text}</span>
                        </span>
                        {m.retryText && (
                          <button
                            onClick={() => handleChatSend(m.retryText)}
                            disabled={chatBusy}
                            className="h-8 px-3.5 rounded-full bg-vermilion text-white text-[12.5px] font-medium hover:bg-vermilion/90 disabled:opacity-50"
                          >
                            重试
                          </button>
                        )}
                      </div>
                    ) : (
                      <div
                        className={cn(
                          "leading-[1.75] text-[17.5px] sm:text-[18.5px] whitespace-pre-line",
                          m.role === "user"
                            ? "max-w-[80%] flex flex-col items-end gap-1"
                            : "max-w-[90%] text-ink pt-0.5 space-y-3"
                        )}
                      >
                        {m.insight && (
                          <div className="px-4 py-2.5 rounded-r-2xl bg-vermilion-soft/50 border-l-[3px] border-l-vermilion text-[15px] sm:text-[15.5px] leading-[1.65] text-ink space-y-2">
                            <div>
                              <span className="font-bold text-vermilion mr-2">点拨</span>
                              <span>{m.insight}</span>
                            </div>
                            {m.citedPrograms && m.citedPrograms.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11.5px] text-ink-muted">
                                <span>参考：</span>
                                {m.citedPrograms.map((cp) => (
                                  <Link
                                    key={cp.id}
                                    href={`/programs/${encodeURIComponent(cp.id)}`}
                                    className="px-2 py-0.5 rounded-full bg-paper-card/90 border border-rule hover:border-oxford hover:text-oxford transition-colors inline-flex items-center gap-1"
                                  >
                                    <span
                                      className={cn(
                                        "w-1.5 h-1.5 rounded-full",
                                        cp.verificationStatus === "已核验" ? "bg-sage" : "bg-brass"
                                      )}
                                    />
                                    <span>{cp.schoolName}</span>
                                    <span className="opacity-70">{cp.tuitionDisplay}</span>
                                  </Link>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                        {m.role === "user" ? (
                          <>
                            <div className="px-5 py-2.5 rounded-3xl rounded-br-md bg-oxford text-paper-light">
                              {m.text}
                            </div>
                            {isLastUserMsg && !chatBusy && (
                              <button
                                type="button"
                                onClick={() => handleEditLastUserMessage(m.id)}
                                className="text-[11.5px] text-ink-faint hover:text-oxford px-1 transition-colors"
                              >
                                重新编辑
                              </button>
                            )}
                          </>
                        ) : (
                          <div>{m.text}</div>
                        )}
                      </div>
                    )}
                  </motion.div>
                  );
                })}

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

        {screen === "summary" && (
          <SandboxSummaryScreen
            evaluation={evaluation}
            insightText={insightText}
            state={state}
            setScreen={setScreen}
            setMapFilteredOnly={setMapFilteredOnly}
            openDrawer={openDrawer}
          />
        )}

        {screen === "timeline" && (
          <SandboxTimelineScreen
            activeTaskId={activeTaskId}
            setActiveTaskId={setActiveTaskId}
            timelinePlacement={timelinePlacement}
            setTimelinePlacement={setTimelinePlacement}
            timelineConflicts={timelineConflicts}
            recommendedPrograms={evaluation.buckets.flatMap((b) => b.items)}
            setScreen={setScreen}
          />
        )}
      </AnimatePresence>

      <SandboxDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        drawerTab={drawerTab}
        setDrawerTab={setDrawerTab}
        mapFilteredOnly={mapFilteredOnly}
        setMapFilteredOnly={setMapFilteredOnly}
        evaluation={evaluation}
        atlasSchools={atlasSchools}
        toolKind={toolKind}
        setToolKind={setToolKind}
        toolTarget={toolTarget}
        setToolTarget={setToolTarget}
        toolInput={toolInput}
        setToolInput={setToolInput}
        toolFile={toolFile}
        setToolFile={setToolFile}
        toolOutput={toolOutput}
        setToolOutput={setToolOutput}
        toolBusy={toolBusy}
        runTool={runTool}
      />
    </div>
  );
}

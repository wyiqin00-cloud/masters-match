"use client";

import { regionLabel, selectedRegions, toggleRegion } from "@/lib/agent/sandbox-shared";
import { EvaluationDraft, changedFiltersFor } from "@/lib/agent/evaluation-draft";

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
  X,
} from "lucide-react";
import { useApp } from "./AppContext";
import { DiaryProfileModal } from "./sandbox/DiaryProfileModal";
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
  competitivenessColor,
  eligibilityBadgeClass,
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
  diaryFormToAgentState,
  summarizeDiarySlots,
  type DiaryProfileForm,
} from "@/lib/agent/diary-profile";
import {
  profileAnswers,
  internshipAnswers,
  resumeSlots,
  mergeExtractedProfile,
  mergeAgentSlotsIntoProfile,
  mergeSandboxChanges,
  restoreSandboxProfile,
  SANDBOX_STORAGE_KEY,
} from "@/lib/profile-sync";
import {
  aiBlockedMessage,
  isAIBlockedRequest,
  buildAIRequestBase,
  useModelSettings,
} from "@/lib/model-settings";
import {
  applyAgentSlotsToSandbox,
} from "@/lib/agent/sandbox-sync";
import { DEFAULT_PROFILE_STORAGE_KEY } from "@/lib/config";
import { selectCandidateQuestions } from "@/lib/agent/state-machine";
import { streamAgentTool } from "@/lib/agent/stream-tool";
import {
  AgentTurnError, agentTurnErrorMessage,
  requestAgentTurn,
  toAgentHistory,
} from "@/lib/agent/turn-client";
import { useResumeReview } from "@/lib/resume-review";
import { ResumeReviewPanel } from "./ResumeReviewPanel";
import type {
  AgentProfileState,
  AgentTurnQuestion,
  ChatMessage,
  SlotKey,
} from "@/lib/agent/types";
import type { StudentProfile } from "@/lib/types";
import type { AtlasSchoolItem } from "@/lib/geo";
import { onRevealed, revealedFromCurtain } from "@/lib/opening";
import { cn } from "@/lib/utils";

interface Props {
  initialEvaluation: SandboxEvaluation;
  atlasSchools: AtlasSchoolItem[];
  toolsAvailable: boolean;
  aiDisplayName?: string | null;
}

export function SandboxStudio({ initialEvaluation, atlasSchools, toolsAvailable, aiDisplayName }: Props) {
  const {
    profile,
    setProfile,
    resetProfile, hasSavedProfile,
    account,
    compareIds,
    setCompareOpen,
  } = useApp();
  const { settings: modelSettings } = useModelSettings();
  // The user's model choice (#63) decides whether model-backed tools can run:
  // rules mode never calls a model; personal mode is ready whenever its config
  // is complete (a missing key surfaces guidance inside the tool instead).
  const effectiveToolsAvailable =
    modelSettings.mode === "rules"
      ? false
      : toolsAvailable || modelSettings.mode === "personal";
  const toolsUnavailableNote =
    modelSettings.mode === "rules"
      ? "已在「设置 → AI 模型」选择「仅使用规则匹配」，依赖模型的申请工具不发起调用。可到设置页更换模式。"
      : undefined;
  const [screen, setScreen] = useState<Screen>("intro");
  const hydratedRef = useRef(false);
  // 开场幕布（OpeningCurtain）掀起时才开始播放首页入场动画，形成无缝交接。
  // viaCurtain 区分两种入场：紧接幕布 → 整页落定 + 只补新元素；独立进入 → 完整入场。
  const [revealed, setRevealed] = useState(false);
  const [viaCurtain, setViaCurtain] = useState(false);
  const [state, setState] = useState<SandboxState>(DEFAULT_SANDBOX_STATE);
  // Latest sandbox state for async callbacks: a closure captured before a re-render goes stale.
  const stateRef = useRef(state);
  stateRef.current = state;
  const [evaluation, setEvaluation] = useState<SandboxEvaluation>(initialEvaluation);
  const [evaluationError, setEvaluationError] = useState<{ retry: () => void } | null>(null);
  const [changedFilters, setChangedFilters] = useState<string[]>([]);
  const [prevCount, setPrevCount] = useState<number>(initialEvaluation.matchedCount);
  const [insightText, setInsightText] = useState<string>(initialEvaluation.insight);
  const [insightBusy, setInsightBusy] = useState(false);

  const [baselineOpen, setBaselineOpen] = useState(false);
  const [showCustomSchool, setShowCustomSchool] = useState(false);
  const [resumeNote, setResumeNote] = useState("");
  const resumeReview = useResumeReview();
  // Levers filled from a resume, awaiting the user's explicit re-run (#72).
  const [pendingResumeState, setPendingResumeState] = useState<SandboxState | null>(null);
  const [sliderDraftBudget, setSliderDraftBudget] = useState<number>(DEFAULT_SANDBOX_STATE.budgetWan);
  // Welcome-back strip (#156): shown once per visit for returning users,
  // dismissible, and reappears on the next visit — never persisted.
  const [welcomeHidden, setWelcomeHidden] = useState(false);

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
  const [toolDrafts, setToolDrafts] = useState<Record<ToolKind, string>>({
    timeline: "",
    email: "",
    audit: "",
    essay: "",
  });
  const [toolOutput, setToolOutput] = useState("");
  const [toolError, setToolError] = useState("");
  const [toolBusy, setToolBusy] = useState(false);
  const toolInput = toolDrafts[toolKind];
  const setToolInput = (input: string) => {
    setToolDrafts((prev) => ({ ...prev, [toolKind]: input }));
  };

  const fileRef = useRef<HTMLInputElement>(null);
  const insightAbortRef = useRef<AbortController | null>(null);
  // Latest values for async handlers: a closure captured before a re-render goes stale.
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const evalCountRef = useRef(initialEvaluation.matchedCount);
  const draft = useRef(new EvaluationDraft(DEFAULT_SANDBOX_STATE));
  const [customInput, setCustomInput] = useState<string | null>(null);
  const toolKindRef = useRef<ToolKind>("timeline");
  const toolReqId = useRef(0);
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
  // Why the last chat turn did not go through; cleared on the next attempt.
  const [chatError, setChatError] = useState<string | null>(null);
  // Re-runs the turn / diagnosis that just failed, without duplicating the user's bubble.
  const [chatRetry, setChatRetry] = useState<{ run: () => void } | null>(null);
  const [showInlinePair, setShowInlinePair] = useState(false);
  const [diaryOpen, setDiaryOpen] = useState(false);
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

  // Restore saved sandbox baseline & timeline from localStorage on mount
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    if (account) return;
    try {
      const returning = location.hash.startsWith("#shortlist-");
      if (returning) setScreen("summary");
      const raw = (returning && sessionStorage.getItem(location.hash)) || localStorage.getItem(SANDBOX_STORAGE_KEY);
      const archive = localStorage.getItem(DEFAULT_PROFILE_STORAGE_KEY);
      if (!raw && !archive) return;
      const saved = JSON.parse(raw ?? "{}") as {
        state?: SandboxState;
        timelinePlacement?: Record<string, string>;
      };
      if (returning && !saved.timelinePlacement) {
        try {
          saved.timelinePlacement = JSON.parse(localStorage.getItem(SANDBOX_STORAGE_KEY) ?? "{}").timelinePlacement;
        } catch { /* A damaged timeline should not discard the shortlist. */ }
      }
      if (saved.timelinePlacement && typeof saved.timelinePlacement === "object") {
        setTimelinePlacement(saved.timelinePlacement);
      }
      if (saved.state || archive) {
        const cached = { ...DEFAULT_SANDBOX_STATE, ...saved.state };
        const merged = archive ? restoreSandboxProfile(cached, JSON.parse(archive)) : cached;
        setState(merged);
        if (merged.school === "其他" && merged.customSchool) {
          setShowCustomSchool(true);
        }
        reEvaluate(merged, { resetPrevCount: true, viewOnly: true });
      }
    } catch {
      // ignore corrupted storage
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist sandbox state & timeline changes
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      if (!account) localStorage.setItem(
        SANDBOX_STORAGE_KEY,
        JSON.stringify({ state, timelinePlacement })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [state, timelinePlacement]);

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
    options?: {
      askInsight?: string;
      overrideInsight?: string;
      resetPrevCount?: boolean;
      restoring?: boolean;
      profileSlots?: Partial<Record<SlotKey, string>>;
      viewOnly?: boolean;
    }
  ) => {
    const request = draft.current.begin(nextState);
    insightAbortRef.current?.abort();
    insightAbortRef.current = null;
    const oldMatched = evalCountRef.current;
    setEvaluationError(null);
    setInsightBusy(false);
    try {
      const res = await fetch("/api/sandbox/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: nextState, prevMatchedCount: oldMatched }),
      });
      if (!res.ok) throw new Error("evaluation");
      const data: SandboxEvaluation = await res.json();
      if (!request.current()) return;
      if (!Array.isArray(data.buckets) || !Number.isFinite(data.matchedCount)) throw new Error("evaluation");
      const previous = draft.current.committed;
      if (!request.commit()) return;
      evalCountRef.current = data.matchedCount;
      setState(nextState);
      if (!options?.restoring && !options?.viewOnly) {
        const baseProfile = mergeSandboxChanges(profileRef.current, previous, nextState);
        setProfile(
          options?.profileSlots
            ? mergeAgentSlotsIntoProfile(baseProfile, options.profileSlots)
            : baseProfile
        );
      }
      setChangedFilters(options?.resetPrevCount ? [] : changedFiltersFor(previous, nextState));
      setPrevCount(options?.resetPrevCount ? data.matchedCount : oldMatched);
      setEvaluation(data);
      setInsightText(options?.overrideInsight ?? data.insight);

      if (options?.askInsight) {
        const controller = new AbortController();
        insightAbortRef.current = controller;
        setInsightBusy(true);
        fetch("/api/sandbox/insight", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            state: nextState,
            evaluation: data,
            actionSummary: options.askInsight,
            ...buildAIRequestBase(),
          }),
          signal: controller.signal,
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (request.current() && typeof d?.insight === "string" && d.insight.trim()) {
              setInsightText(d.insight.trim());
            }
          })
          .catch(() => {
            // aborted on purpose, or a transient network error: keep the deterministic insight
          })
          .finally(() => {
            if (request.current()) setInsightBusy(false);
          });
      }
    } catch {
      if (!request.rollback()) return;
      setCustomInput(null);
      setSliderDraftBudget(draft.current.committed.budgetWan);
      setEvaluationError({ retry: () => void reEvaluate(nextState, options) });
    }
  };

  const handleBudgetSlide = (val: number) => {
    setSliderDraftBudget(val);
    if (budgetTimer.current) clearTimeout(budgetTimer.current);
    budgetTimer.current = setTimeout(() => {
      reEvaluate({ ...draft.current.pending, budgetWan: val });
    }, 100);
  };

  const languageLabel = (s: SandboxState) => {
    if (s.languageScore) {
      const { exam, overall } = s.languageScore;
      return exam === "TOEFL" ? `托福 ${overall}` : `雅思 ${overall.toFixed(1)}`;
    }
    if (s.language === "未知") return "语言待填";
    if (s.language === "中文项目") return "中文授课";
    return s.language === "未考" ? "未考" : `雅思 ${s.language}`;
  };

  // Bridge sandbox levers straight into 1-on-1 Q&A without re-asking filled info!
  const buildSlotsFromSandbox = (s: SandboxState): Partial<Record<SlotKey, string>> => {
    const slots: Partial<Record<SlotKey, string>> = {};
    if (s.school === "中山大学") slots.school = "中山大学";
    else if (s.customSchool?.trim()) slots.school = s.customSchool.trim();
    else if (s.school !== "未知") slots.school = s.school === "其他" ? "其他本科" : `${s.school}高校`;
    if (s.gpaBand !== "未知") slots.gpa = s.gpaBand;
    if (s.language !== "未知") slots.language =
      languageLabel(s);
    Object.assign(slots, internshipAnswers(s.hasInternship));
    if (s.discipline !== "全部") slots.target_major = s.discipline;
    if (s.regionFilter !== "全球") slots.regions_pref = regionLabel(s);
    if (s.rankingFloor < 999) slots.ranking_floor = `QS 前 ${s.rankingFloor}`;
    if (s.budgetWan < 999) {
      slots.budget = `${s.budgetWan} 万（${s.includeLiving ? "含参考生活费" : "仅学费"}）`;
    }
    if (s.careerGoal !== "unknown") slots.career_goal =
      s.careerGoal === "return" ? "回国就业" : s.careerGoal === "stay" ? "留当地" : "读博";
    return slots;
  };

  const [editableTurn, setEditableTurn] = useState<{
    id: string; state: SandboxState; profile: StudentProfile; saved: boolean;
    agent: AgentProfileState; question: AgentTurnQuestion | null; count: number;
  } | null>(null);
  const editTurn = (message: ChatMessage) => {
    const old = editableTurn;
    if (!old || old.id !== message.id || chatBusy) return;
    if (budgetTimer.current) clearTimeout(budgetTimer.current);
    setAgentState(old.agent);
    setActiveQuestion(old.question);
    setTurnCount(old.count);
    setChatRetry(null);
    setChatError(null);
    setMessages(prev => prev.slice(0, prev.findIndex(m => m.id === message.id)));
    setChatInput(message.text);
    if (old.saved) setProfile(old.profile);
    else resetProfile();
    void reEvaluate(old.state, { viewOnly: true, resetPrevCount: true });
    setEditableTurn(null);
    chatInputRef.current?.focus();
  };

  const callChatTurn = async (
    text: string,
    overrideState?: AgentProfileState,
    options?: { hidden?: boolean; skip?: boolean }
  ) => {
    const current = overrideState ?? agentState;
    const baseState = { ...current, slots: { ...internshipAnswers(state.hasInternship), ...current.slots } };
    // hidden: the text is context for the agent only (e.g. a card pick) — no user bubble, no turn counted
    const shown = Boolean(text.trim()) && !options?.hidden;
    const pendingQuestion = activeQuestion;
    const prevTurnCount = turnCount;
    const before = stateRef.current;
    const userMsgId = `u-${Date.now()}`;
    setChatError(null);
    setChatRetry(null);
    if (shown) {
      setMessages((prev) => [
        ...prev,
        {
          id: userMsgId,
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
      const aiParams = buildAIRequestBase();
      if (isAIBlockedRequest(aiParams)) throw new AgentTurnError(400, aiBlockedMessage(aiParams.blocked));
      const data = await requestAgentTurn({ ...aiParams,
        state: baseState,
        turnCount: nextTurn,
        lastAskedSlot: pendingQuestion?.slot,
        action: options?.skip ? "skip_slot" : undefined,
        lastUserMessage: text.trim(),
        history: toAgentHistory(messages),
      });
      setEditableTurn(shown ? {
        id: userMsgId, state: before, profile, saved: hasSavedProfile,
        agent: agentState, question: pendingQuestion, count: prevTurnCount,
      } : null);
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
        const changes = { ...data.updated_slots };
        if (changes.gpa_scale && !changes.gpa) changes.gpa = nextSlots.gpa;
        if (changes.language_score && !changes.language) changes.language = nextSlots.language;
        syncSlotsToSandbox(changes);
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
        setScreen("summary");
      } else {
        setActiveQuestion(nextQ);
        setTimeout(() => chatInputRef.current?.focus(), 80);
      }
    } catch (err) {
      // The turn never happened: drop the unsent bubble, keep stage/slots/levers untouched,
      // and bring the pending question back so the user can simply retry.
      setTurnCount(prevTurnCount);
      const unsent = shown ? text.trim() : "";
      if (shown) {
        setMessages((prev) => prev.filter((m) => m.id !== userMsgId));
        setChatInput(unsent);
      }
      setActiveQuestion(pendingQuestion);
      setChatError(agentTurnErrorMessage(err));
      setChatRetry({
        // Retrying sends the same turn once: the composer text it restores is cleared again.
        run: () => {
          setChatInput((current) => (current.trim() === unsent ? "" : current));
          callChatTurnRef.current(text, overrideState, options);
        },
      });
    } finally {
      setChatBusy(false);
    }
  };
  // The retry button outlives re-renders, so it must reach the latest turn handler.
  const callChatTurnRef = useRef(callChatTurn);
  callChatTurnRef.current = callChatTurn;

  // Sync answered Q&A slots back into sandbox levers so adjusting sliders uses REAL profile!
  const syncSlotsToSandbox = (slots: Partial<Record<SlotKey, string>>) => {
    // Diary and chat answers update an unconfirmed draft. A confirmed archive
    // is read-only here, including its preferences; manual filters opt in separately.
    if (!profileRef.current.confirmed) setProfile(mergeAgentSlotsIntoProfile(profileRef.current, slots));
    const { state: next, changed, unrecognized } = applyAgentSlotsToSandbox(draft.current.pending, slots);
    if (changed || unrecognized.length > 0) {
      reEvaluate(
        next,
        unrecognized.length > 0
          ? {
              overrideInsight: `以下内容未能对应到现有筛选项，请手动确认：${unrecognized.join("、")}。`,
              viewOnly: true,
            }
          : { viewOnly: true }
      );
    }
  };

  const handleDiarySubmit = (
    form: DiaryProfileForm,
    options: { deferUnfilled?: boolean } = {}
  ) => {
    const nextState = diaryFormToAgentState(form, options);
    setDiaryOpen(false);
    setAgentState(nextState);
    setTurnCount(0);
    setChatError(null);
    setChatRetry(null);
    setActiveQuestion(null);
    setOtherSchoolMode(false);
    setOtherSchoolText("");
    setChatInput("");
    setShowInlinePair(false);
    const summary = summarizeDiarySlots(nextState.slots);
    setMessages([
      {
        id: `diary-${Date.now()}`,
        role: "agent",
        text: summary
          ? `档案收好啦：${summary}。
这些基础信息我不会再重复问你。接下来想先聊哪一块：申请竞争力、院校取舍，还是地区与专业比较？也可以直接说说你的顾虑。`
          : "档案先空着也可以。接下来想先从申请竞争力、选校取舍，还是地区与专业比较聊起？",
        insight: "基础信息已记入手账，接下来只聊真正影响选择的分析与建议。",
        createdAt: Date.now(),
      },
    ]);
    setScreen("chat");
    if (Object.keys(nextState.slots).length > 0) {
      syncSlotsToSandbox(nextState.slots);
    }
  };

  const handleChatSend = (overrideText?: string) => {
    const txt = (overrideText ?? chatInput).trim();
    if (!txt || chatBusy) return;
    setChatInput("");
    callChatTurn(txt);
  };

  const handleSkipCurrentQ = () => {
    if (!activeQuestion || chatBusy) return;
    // Commit the skip only after a successful response.
    callChatTurn("这项先跳过", agentState, { skip: true });
  };

  const handlePickCard = (chosen: SandboxProgramCard, skipped: SandboxProgramCard, dimension: string) => {
    const summary = `本次更偏向 ${chosen.schoolName} 的 ${chosen.name}`;

    const nextRound = state.round + 1;
    const nextState: SandboxState = {
      ...draft.current.pending,
      chosenIds: Array.from(new Set([...state.chosenIds, chosen.id])),
      shownPairIds: Array.from(new Set([...state.shownPairIds, chosen.id, skipped.id])),
      preferences: [
        ...state.preferences,
        {
          dimension,
          chosenLabel: `${chosen.schoolName} · ${chosen.name} · ${chosen.tuitionDisplay}`,
          skippedLabel: `${skipped.schoolName} · ${skipped.name} · ${skipped.tuitionDisplay}`,
          summary,
          chosenId: chosen.id,
          skippedId: skipped.id,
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
    reEvaluate(nextState, { overrideInsight: summary });
  };

  const removePick = (index: number) => {
    const removed = state.preferences[index];
    if (!removed) return;
    const preferences = state.preferences.filter((_, i) => i !== index);
    const chosenIds = state.chosenIds.filter((id) =>
      id !== removed.chosenId || preferences.some((pick) => pick.chosenId === id)
    );
    reEvaluate({ ...draft.current.pending, preferences, chosenIds, round: preferences.length }, {
      overrideInsight: "已撤回这次选择，其他筛选条件已保留。",
    });
  };
  const handleUndoLastPick = () => removePick(state.preferences.length - 1);

  const handleSkipPair = () => {
    if (!evaluation.pair) return;
    const next: SandboxState = {
      ...draft.current.pending,
      shownPairIds: Array.from(
        new Set([...state.shownPairIds, evaluation.pair.left.id, evaluation.pair.right.id])
      ),
    };
    reEvaluate(next, { overrideInsight: "换了一组差异更鲜明的项目。" });
  };

  // #72 (评审补充)：选文件只做浏览器本地读取，正文进入可编辑预览；
  // 用户确认后才按当前模式发送，取消则零请求。
  const handleResumeUpload = async (file: File) => {
    setResumeNote("");
    await resumeReview.session.selectFile(file);
    const st = resumeReview.session.getState();
    if (st.status === "idle" && st.error) setResumeNote(st.error);
  };

  /** Map a reviewed-and-extracted profile onto sandbox levers. Runs only
   * after the user confirms the reviewed text (#72). */
  const applyExtractedLevers = (p: import("@/lib/types").StudentProfile, fileName: string) => {
      const imported = mergeExtractedProfile(profileRef.current, p);
      const next = restoreSandboxProfile(stateRef.current, imported);
      if (!imported.eligibility.undergradSchool) {
        next.school = "未知";
        next.customSchool = "";
      }
      setShowCustomSchool(next.school === "其他");
      setEditableTurn(null);
      setProfile(imported);
      const recognized = profileAnswers(p);
      const slots = resumeSlots({ ...profileAnswers(imported), ...agentState.slots }, recognized);
      const resumeState: AgentProfileState = {
        ...agentState, slots, stage: "core", askedIds: [],
        skipped: agentState.skipped.filter(key => !slots[key] && !(recognized.gpa && key === "gpa_scale")),
      };
      const pick = selectCandidateQuestions(resumeState, "", 1);
      const question = pick.questions[0] ?? null;
      const facts = [
        recognized.school, recognized.major, recognized.gpa && `GPA ${recognized.gpa}`,
        recognized.language_score ?? recognized.language, recognized.gmat_gre, recognized.internships,
      ].filter(Boolean);
      const pending = [
        !slots.school && "院校", !slots.major && "本科专业", !slots.gpa && "GPA", slots.gpa && !slots.gpa_scale && "满分制",
        !slots.language && "语言成绩", !slots.internships && "实习经历",
      ].filter(Boolean);
      const recap = [
        facts.length ? `简历中读到 ${facts.join("、")}。请核对原值。` : "暂未识别到可用的学业信息。",
        pending.length ? `待补充或确认的有${pending.join("、")}。` : "",
        question?.text ?? "可以查看初筛清单了。",
      ].filter(Boolean).join("\n");
      setAgentState({ ...resumeState, stage: pick.stage, askedIds: question ? [question.id] : [] });
      setActiveQuestion(question);
      setShowInlinePair(false);
      setChatError(null);
      setChatRetry(null);
      setMessages(prev => [...prev, { id: `resume-${Date.now()}`, role: "agent", text: recap, createdAt: Date.now() }]);
    // Import stops here — the extracted levers stay in this tab and the
    // shortlist is NOT re-evaluated automatically. The user triggers the
    // re-run so nothing derived from the resume leaves silently (#72).
    setPendingResumeState(next);
    setResumeNote(`已填入 ${fileName}，清单未变。`);
    setBaselineOpen(false);
    setScreen("levers");
  };

  const confirmResumeReview = async () => {
    const fileName = resumeReview.state.fileName ?? "简历";
    const profile = await resumeReview.session.confirm();
    if (profile) applyExtractedLevers(profile, fileName);
  };

  const openDrawer = (tab: DrawerTab) => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  const changeToolKind = (kind: ToolKind) => {
    toolKindRef.current = kind;
    toolReqId.current += 1;
    setToolKind(kind);
    setToolOutput("");
    setToolError("");
    setToolBusy(false);
  };

  const runTool = async (kind: ToolKind) => {
    if (!effectiveToolsAvailable) return;
    const reqId = toolReqId.current + 1;
    toolReqId.current = reqId;
    toolKindRef.current = kind;
    setToolKind(kind);
    openDrawer("tools");
    setToolBusy(true);
    setToolOutput("");
    setToolError("");
    try {
      const profileSlots = { ...buildSlotsFromSandbox(state), ...agentState.slots };
      await streamAgentTool(
        {
          kind,
          input: toolDrafts[kind],
          targetProgram: toolTarget,
          profile: profileSlots,
        },
        (text) => {
          if (reqId === toolReqId.current && toolKindRef.current === kind) setToolOutput(text);
        }
      );
    } finally {
      if (reqId === toolReqId.current) setToolBusy(false);
    }
  };

  const resetAll = () => {
    setEditableTurn(null);
    setBaselineOpen(false);
    setResumeNote("");
    setShowCustomSchool(false);
    try {
      if (!account) localStorage.removeItem(SANDBOX_STORAGE_KEY);
    } catch {
      // ignore
    }
    reEvaluate(DEFAULT_SANDBOX_STATE, {
      viewOnly: true,
      overrideInsight: "拖动预算或排名，看看候选池怎么动。",
      resetPrevCount: true,
    });
    setScreen("levers");
  };

  const totalTiers = Math.max(
    1,
    evaluation.tiers.reach + evaluation.tiers.match + evaluation.tiers.safety
  );
  const schoolLabel =
    state.customSchool?.trim() ||
    (state.school === "未知" ? "学校待填" : state.school === "中山大学"
      ? "中山大学"
      : state.school === "其他"
        ? "其他本科"
        : `${state.school}高校`);
  const discLabel = DISCIPLINES.find((d) => d.id === state.discipline)?.label ?? "全部";

  return (
    <div className="relative min-h-[calc(100vh-64px)] overflow-x-hidden">
      {/* Pre-send resume review (#72): nothing is sent before 确认. */}
      {resumeReview.state.status !== "idle" && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] w-[min(92vw,768px)]">
          <ResumeReviewPanel
            state={resumeReview.state}
            onTextChange={resumeReview.session.setText.bind(resumeReview.session)}
            onConfirm={() => void confirmResumeReview()}
            onCancel={() => resumeReview.session.cancel()}
            confirmLabel="确认发送并填入沙盘"
          />
        </div>
      )}
      {evaluationError && (
        <div role="alert" className="fixed top-20 inset-x-4 z-50 mx-auto max-w-lg bg-paper-card border border-rule p-4 rounded-xl shadow-paper">
          本次筛选未完成，仍显示上次成功的条件和项目。
          <button className="ml-3 underline" onClick={evaluationError.retry}>重新筛选</button>
        </div>
      )}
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

      {resumeNote && screen !== "levers" && (
        <div role="status" className="fixed top-20 inset-x-4 z-50 mx-auto max-w-xl rounded-xl border border-rule bg-paper-card p-4 text-sm shadow-paper">
          {resumeNote} <Link href="/profile" className="underline">个人档案</Link>
          <button className="ml-3 underline" onClick={() => setResumeNote("")}>关闭</button>
        </div>
      )}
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
                    src="/images/lingnan-lion-cutout.png"
                    alt="岭南学院红灰小狮子"
                    className="w-full h-full object-contain scale-[0.83]"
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
                  onClick={() => setDiaryOpen(true)}
                  aria-haspopup="dialog"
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
                    prefetch={false}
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

                <Link
                  href="/plan"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-oxford/25 bg-paper-card/85 text-[13px] text-oxford hover:border-oxford transition-colors"
                >
                  <span>四步申请流程：填背景 → 推荐 → 对比 → 行动清单</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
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
            {/* Welcome-back strip for returning users (#156) */}
            {hasSavedProfile && profile.confirmed && !welcomeHidden && (
              <div
                role="status"
                className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-xl border border-brass-border bg-brass-soft/50 px-4 py-3"
              >
                <span className="text-[13.5px] text-ink-secondary leading-relaxed">
                  <strong className="font-serif text-[15px] text-ink">
                    {profile.nickname ? `${profile.nickname}，` : ""}欢迎回来！
                  </strong>{" "}
                  {compareIds.length > 0
                    ? `上次你选了 ${compareIds.length} 个项目做对比。`
                    : "可以从上次保存的档案继续选校。"}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {compareIds.length > 0 ? (
                    <button
                      onClick={() => setCompareOpen(true)}
                      className="h-8 px-3.5 rounded-full bg-oxford text-paper-light text-[12.5px] font-medium hover:bg-oxford-hover transition-colors"
                    >
                      继续对比
                    </button>
                  ) : (
                    <button
                      onClick={() => setScreen("summary")}
                      className="h-8 px-3.5 rounded-full bg-oxford text-paper-light text-[12.5px] font-medium hover:bg-oxford-hover transition-colors"
                    >
                      继续选校
                    </button>
                  )}
                  <Link
                    href="/profile"
                    className="h-8 leading-8 px-3.5 rounded-full border border-rule bg-paper-card text-[12.5px] text-ink hover:border-oxford transition-colors"
                  >
                    编辑档案
                  </Link>
                  <button
                    onClick={() => setWelcomeHidden(true)}
                    aria-label="关闭欢迎提示"
                    title="本次访问不再显示，下次访问仍会出现"
                    className="text-ink-faint hover:text-ink transition-colors px-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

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
                <span>{languageLabel(state)}</span>
                <span className="text-rule-strong">·</span>
                <span>{discLabel}</span>
                <span className="ml-1.5 text-oxford underline underline-offset-4 decoration-oxford/40 text-[13px]">
                  {baselineOpen ? "收起" : "修改"}
                </span>
              </button>

              <div className="flex items-center gap-3 text-[13px] text-ink-muted">
                {resumeNote && <span className="text-sage font-medium">{resumeNote}</span>}
                {pendingResumeState && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = pendingResumeState;
                      setPendingResumeState(null);
                      setResumeNote("");
                      reEvaluate(next, { viewOnly: true,
                        askInsight: `用户确认按简历新资料重算：学校=${next.school}、均分=${next.gpaBand}、语言=${languageLabel(next)}、实习=${next.hasInternship == null ? "待填" : next.hasInternship ? "有" : "无"}。请给一句尖锐点拨。`,
                      });
                    }}
                    className="text-oxford underline underline-offset-4 decoration-oxford/40 hover:decoration-oxford whitespace-nowrap"
                  >
                    按新资料重算清单
                  </button>
                )}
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
                    <p className="text-ink-secondary">学校和成绩档位仅供试算。要修改已保存的成绩，请到<a className="underline" href="/profile">个人档案</a>核对原值。</p>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-ink-muted mr-1">学校</span>
                        {SCHOOL_ORIGIN_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            onClick={() => {
                              setCustomInput(null);
                              setShowCustomSchool(opt.value === "其他");
                              reEvaluate({
                                ...draft.current.pending,
                                school: opt.value,
                                customSchool: opt.value === "其他" ? draft.current.pending.customSchool : "",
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
                            value={customInput ?? state.customSchool ?? ""}
                            onChange={(e) => {
                              const v = e.target.value;
                              setCustomInput(v);
                            }}
                            onBlur={() => {
                              if (customInput !== null) reEvaluate({ ...draft.current.pending, customSchool: customInput });
                              setCustomInput(null);
                              const school = (customInput ?? state.customSchool)?.trim();
                              const saved = profileRef.current;
                              if (school && !saved.confirmed && !saved.eligibility.undergradSchool) {
                                setProfile({ ...saved, eligibility: { ...saved.eligibility, undergradSchool: school } });
                                setAgentState(prev => ({ ...prev, slots: { ...prev.slots, school } }));
                              }

                            }}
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
                            onClick={() => reEvaluate({ ...draft.current.pending, gpaBand: g })}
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
                        <span className="text-ink-muted mr-1">语言</span>
                        {(["未考", "6.5", "7.0+", "中文项目"] as LangStatus[]).map((l) => (
                          <button
                            key={l}
                            onClick={() => reEvaluate({ ...draft.current.pending, language: l, languageScore: undefined })}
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
                          {
                            const hasInternship = !state.hasInternship;
                            setAgentState(prev => ({ ...prev, slots: { ...prev.slots, ...internshipAnswers(hasInternship) } }));
                            reEvaluate({ ...state, hasInternship });
                          }
                        }
                        className={cn(
                          "px-3 py-1 rounded-full transition-colors inline-flex items-center gap-1",
                          state.hasInternship
                            ? "bg-sage-soft text-sage font-medium"
                            : "text-ink-secondary hover:bg-paper-well"
                        )}
                      >
                        {state.hasInternship && <Check className="w-3 h-3" />}
                        {state.hasInternship == null ? "实习待填" : state.hasInternship ? "有实习" : "无实习"}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-ink-muted mr-1">方向</span>
                        {DISCIPLINES.map((d) => (
                          <button
                            key={d.id}
                            onClick={() => reEvaluate({ ...draft.current.pending, discipline: d.id })}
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
                        <span className="text-ink-muted mr-1">地区（可多选）</span>
                        {REGIONS.map((r) => (
                          <button
                            key={r.value}
                            aria-pressed={r.value === "全球" ? !selectedRegions(state).length : selectedRegions(state).includes(r.value)}
                            onClick={() => reEvaluate(toggleRegion(draft.current.pending, r.value))}
                            className={cn(
                              "px-2.5 py-1 rounded-full transition-colors",
                              (r.value === "全球" ? !selectedRegions(state).length : selectedRegions(state).includes(r.value))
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
                        onClick={() => reEvaluate({ ...draft.current.pending, rankingFloor: st.value })}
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
                          reEvaluate({ ...draft.current.pending, includeLiving: !draft.current.pending.includeLiving })
                        }
                        className="text-[12.5px] text-ink-muted hover:text-oxford underline underline-offset-4 decoration-rule-strong"
                      >
                        {state.includeLiving ? "已含参考生活费" : "仅算学费"}
                      </button>
                      <span className="font-display text-[24px] font-bold text-ink tabular-nums">
                        {sliderDraftBudget === 999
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
                    value={sliderDraftBudget === 999 ? 100 : Math.min(95, sliderDraftBudget)}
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
                        onClick={() => reEvaluate({ ...draft.current.pending, careerGoal: c.value })}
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
                    {evaluation.closedCount > 0 && ` · ${evaluation.closedCount} 项已截止未计入`}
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
                  {state.preferences.length > 0 && (
                    <button
                      onClick={handleUndoLastPick}
                      className="text-ink-muted hover:text-oxford"
                    >
                      撤回选择
                    </button>
                  )}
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
                      {editableTurn?.id === m.id && !chatBusy && (
                        <button type="button" className="underline text-sm" onClick={() => editTurn(m)}>重新编辑</button>
                      )}
                      {m.citedPrograms?.map(item => (
                        <Link key={item.id} href={"/programs/" + encodeURIComponent(item.id)} className="block underline text-sm">
                          {item.schoolName} · {item.name} · {item.verificationStatus}
                        </Link>
                      ))}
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
                                <span className="flex items-center gap-1.5">
                                  <span
                                    className={cn(
                                      "px-1.5 py-0.5 rounded-full border font-mono text-[10px]",
                                      eligibilityBadgeClass(card.eligibility.status)
                                    )}
                                  >
                                    资格 {card.eligibility.status}
                                  </span>
                                  <span
                                    className={cn(
                                      "font-semibold",
                                      competitivenessColor(card.competitiveness)
                                    )}
                                  >
                                    竞争力 {card.competitiveness}
                                  </span>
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
                                {card.languageNote && <span className="block mt-1 text-status-fail">{card.languageNote}</span>}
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
              {chatError && (
                <p
                  role="alert"
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 max-w-[740px] mx-auto mb-2 text-[13.5px] leading-relaxed text-vermilion"
                >
                  <span>{chatError}</span>
                  {chatRetry && (
                    <button
                      type="button"
                      onClick={chatRetry.run}
                      disabled={chatBusy}
                      className="underline underline-offset-4 decoration-vermilion/50 hover:decoration-vermilion disabled:opacity-50"
                    >
                      重试
                    </button>
                  )}
                </p>
              )}
              <div className="max-w-[740px] mx-auto flex items-center gap-2 p-1.5 pl-3 rounded-full bg-paper-card border border-rule-strong shadow-paper focus-within:border-oxford transition-colors">
                <button
                  onClick={() => fileRef.current?.click()}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-ink-muted hover:text-vermilion hover:bg-paper-well shrink-0"
                  title="选择简历文件（浏览器本地读取，不上传）"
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
            removePick={removePick}
            changedFilters={changedFilters}
            previousMatchedCount={prevCount}
          />
        )}

        {screen === "timeline" && (
          <SandboxTimelineScreen
            activeTaskId={activeTaskId}
            setActiveTaskId={setActiveTaskId}
            timelinePlacement={timelinePlacement}
            setTimelinePlacement={setTimelinePlacement}
            recommendedPrograms={evaluation.buckets.flatMap(b => b.items.slice(0, 3))}
            timelineConflicts={timelineConflicts}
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
        setToolKind={changeToolKind}
        toolTarget={toolTarget}
        setToolTarget={setToolTarget}
        toolInput={toolInput}
        setToolInput={setToolInput}
        toolOutput={toolOutput}
        setToolOutput={setToolOutput}
        toolError={toolError}
        setToolError={setToolError}
        toolsAvailable={effectiveToolsAvailable}
        aiDisplayName={
          modelSettings.mode === "personal"
            ? `个人模型 ${modelSettings.model}`
            : aiDisplayName
        }
        toolsUnavailableNote={toolsUnavailableNote}
        toolBusy={toolBusy}
        runTool={runTool}
      />
      <DiaryProfileModal
        open={diaryOpen}
        onClose={() => setDiaryOpen(false)}
        onSubmit={handleDiarySubmit}
      />
    </div>
  );
}

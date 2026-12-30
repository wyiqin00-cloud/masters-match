"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  Send,
  Paperclip,
  X,
  RotateCcw,
  Sparkles,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useApp } from "./AppContext";
import {
  AgentDrawer,
  type AgentDrawerTab as DrawerTab,
  type AgentToolKind as ToolKind,
} from "./agent/AgentDrawer";
import { PersonaCard } from "./PersonaCard";
import { coreCompleteness } from "@/lib/agent/state-machine";
import {
  aiBlockedMessage,
  isAIBlockedRequest,
  buildAIRequestBase,
} from "@/lib/model-settings";
import { useResumeReview } from "@/lib/resume-review";
import { ResumeReviewPanel } from "./ResumeReviewPanel";
import {
  AGENT_STORAGE_KEY,
  mergeAgentSlotsIntoProfile,
} from "@/lib/profile-sync";
import { streamAgentTool } from "@/lib/agent/stream-tool";
import {
  AgentTurnError, agentTurnErrorMessage,
  requestAgentTurn,
  toAgentHistory,
} from "@/lib/agent/turn-client";
import type {
  AgentDiagnosisPayload,
  AgentProfileState,
  AgentTurnQuestion,
  ChatMessage,
  PersonaSnapshot,
  SlotKey,
} from "@/lib/agent/types";
import type { AtlasSchoolItem } from "@/lib/geo";
import type { DatasetStats } from "@/lib/types";
import { cn } from "@/lib/utils";

const INITIAL_STATE: AgentProfileState = {
  slots: {},
  skipped: [],
  askedIds: [],
  stage: "intro",
  userPath: "default",
};

const EASE = [0.22, 1, 0.36, 1] as const;

interface Props {
  stats: DatasetStats;
  atlasSchools: AtlasSchoolItem[];
}

function LionAvatar({ size = "sm" }: { size?: "sm" | "md" }) {
  return (
    <div
      className={cn(
        "shrink-0 rounded-full overflow-hidden bg-paper-light border border-rule shadow-sm flex items-center justify-center",
        size === "sm" ? "w-10 h-10" : "w-14 h-14"
      )}
    >
      <img
        src="/images/lingnan-lion.jpg"
        alt="岭南红灰小狮子"
        className="w-[125%] h-[125%] object-cover object-center mix-blend-multiply"
        style={{ filter: "brightness(1.06) contrast(1.05)" }}
      />
    </div>
  );
}

export function AgentStudio({ stats, atlasSchools }: Props) {
  const { profile, setProfile, account } = useApp();
  const [started, setStarted] = useState(false);
  const [agentState, setAgentState] = useState<AgentProfileState>(INITIAL_STATE);
  const hydratedRef = useRef(false);
  const [turnCount, setTurnCount] = useState(0);
  const [soundOn, setSoundOn] = useState(false);
  const [persona, setPersona] = useState<PersonaSnapshot>({
    code: "?-?-?-?",
    title: "待解锁",
    roast: "聊一句，看看你的申研原型。",
    tags: [],
    axes: { strategy: null, focus: null, city: null, pace: null },
    poolCount: 1051,
    totalPool: 1051,
    topCities: [],
    stamped: false,
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeQuestion, setActiveQuestion] = useState<AgentTurnQuestion | null>(null);
  const [otherSchoolMode, setOtherSchoolMode] = useState(false);
  const [otherSchoolText, setOtherSchoolText] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  // Why the last turn (or diagnosis) did not go through; cleared on the next attempt.
  const [turnError, setTurnError] = useState<string | null>(null);
  // Re-runs the turn / diagnosis that just failed, without duplicating the user's bubble.
  const [turnRetry, setTurnRetry] = useState<{ run: () => void } | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("profile");
  const [diagnosis, setDiagnosis] = useState<AgentDiagnosisPayload | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);

  // Tools
  const [toolKind, setToolKind] = useState<ToolKind>("timeline");
  const [toolDrafts, setToolDrafts] = useState<Record<ToolKind, string>>({
    timeline: "",
    email: "",
    audit: "",
    essay: "",
  });
  const [toolTarget, setToolTarget] = useState("");
  const [toolOutput, setToolOutput] = useState("");
  const [toolBusy, setToolBusy] = useState(false);
  const toolInput = toolDrafts[toolKind];
  const setToolInput = (input: string) => {
    setToolDrafts((prev) => ({ ...prev, [toolKind]: input }));
  };

  const fileRef = useRef<HTMLInputElement>(null);
  const resumeReview = useResumeReview();
  const inputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const toolKindRef = useRef<ToolKind>("timeline");
  const toolReqId = useRef(0);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, activeQuestion, busy]);

  // Restore saved conversation state from localStorage
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    try {
      if (account) return;
      const raw = localStorage.getItem(AGENT_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        agentState?: AgentProfileState;
        messages?: ChatMessage[];
        turnCount?: number;
        started?: boolean;
      };
      if (saved.agentState) setAgentState(saved.agentState);
      if (Array.isArray(saved.messages)) setMessages(saved.messages);
      if (typeof saved.turnCount === "number") setTurnCount(saved.turnCount);
      if (saved.started && Array.isArray(saved.messages) && saved.messages.length > 0) {
        setStarted(true);
      }
    } catch {
      // ignore corrupted storage
    }
  }, []);

  // Persist agent state in localStorage
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      if (!account) localStorage.setItem(
        AGENT_STORAGE_KEY,
        JSON.stringify({ agentState, messages, turnCount, started })
      );
    } catch {
      // ignore quota errors
    }
  }, [agentState, messages, turnCount, started]);

  // Sync slots back into shared AppContext StudentProfile only when slots change
  const profileRef = useRef(profile);
  profileRef.current = profile;
  useEffect(() => {
    if (!hydratedRef.current) return;
    if (Object.keys(agentState.slots).length > 0) {
      setProfile(mergeAgentSlotsIntoProfile(profileRef.current, agentState.slots));
    }
  }, [agentState.slots, setProfile]);

  // Close drawer with Escape key
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const progress = coreCompleteness(agentState);
  const filledEntries = Object.entries(agentState.slots).filter(([, v]) => Boolean(v));

  const openDrawer = (tab: DrawerTab) => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  const runDiagnose = async (slots: Partial<Record<SlotKey, string>>) => {
    const aiParams = buildAIRequestBase();
    setDiagLoading(true);
    openDrawer("results");
    if (isAIBlockedRequest(aiParams)) {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}-blocked`,
          role: "agent",
          text: aiBlockedMessage(aiParams.blocked),
          createdAt: Date.now(),
        },
      ]);
      setDiagLoading(false);
      return;
    }
    try {
      const res = await fetch("/api/agent/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slots, ...aiParams }),
      });
      if (!res.ok) throw new Error(`diagnose HTTP ${res.status}`);
      const d: AgentDiagnosisPayload = await res.json();
      setDiagnosis(d);
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}-diag`,
          role: "agent",
          text: `结果整理好了。眼下最优先抓的是「${d.threeMonthPriority.first}」。点右上角「诊断结果」可以看冲稳保和避坑，或者接着跟我聊生活、文书和邮件。`,
          createdAt: Date.now(),
          kind: "results_banner",
        },
      ]);
    } catch {
      setTurnError("诊断没生成成功，请稍后再点一次「出结果」。");
      setTurnRetry({ run: () => runDiagnoseRef.current(slots) });
    } finally {
      setDiagLoading(false);
    }
  };
  // The retry button outlives re-renders, so it must reach the latest handlers.
  const runDiagnoseRef = useRef(runDiagnose);
  runDiagnoseRef.current = runDiagnose;

  const callTurn = async (
    text: string,
    overrideState?: AgentProfileState,
    action?: "ask_lifestyle"
  ) => {
    const baseState = overrideState ?? agentState;
    const pendingQuestion = activeQuestion;
    const prevTurnCount = turnCount;
    const shownText = text.trim();
    const userMsgId = `u-${Date.now()}`;
    setStarted(true);
    setTurnError(null);
    setTurnRetry(null);
    if (shownText) {
      setMessages((prev) => [
        ...prev,
        {
          id: userMsgId,
          role: "user",
          text: shownText,
          createdAt: Date.now(),
        },
      ]);
    }
    setBusy(true);
    setActiveQuestion(null);
    setOtherSchoolMode(false);
    setOtherSchoolText("");

    try {
      const nextTurn = action ? turnCount : turnCount + (shownText ? 1 : 0);
      setTurnCount(nextTurn);
      const aiParams = buildAIRequestBase();
      if (isAIBlockedRequest(aiParams)) throw new AgentTurnError(400, aiBlockedMessage(aiParams.blocked));
      const data = await requestAgentTurn({ ...aiParams,
        state: baseState,
        turnCount: nextTurn,
        lastAskedSlot: pendingQuestion?.slot,
        lastUserMessage: shownText,
        history: toAgentHistory(messages),
        action,
      });
      const nextSlots = { ...baseState.slots, ...data.updated_slots };
      const filledNow = Object.keys(nextSlots).length;
      const shouldRefreshCard =
        data.next_action === "show_results" ||
        data.persona?.stamped ||
        filledNow >= 3 && (nextTurn % 3 === 0 || persona.title === "待解锁");
      if (data.persona && shouldRefreshCard) {
        setPersona(data.persona);
      }
      const nextSkipped = Array.from(
        new Set([...baseState.skipped, ...(data.skipped_slots ?? [])])
      );
      const nextQ = data.questions?.[0] ?? null;
      const nextAsked = nextQ
        ? Array.from(new Set([...baseState.askedIds, nextQ.id]))
        : baseState.askedIds;

      const nextState: AgentProfileState = {
        ...baseState,
        slots: nextSlots,
        skipped: nextSkipped,
        askedIds: nextAsked,
        stage: data.stage,
      };
      setAgentState(nextState);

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
        await runDiagnose(nextSlots);
      } else {
        setActiveQuestion(nextQ);
        setTimeout(() => inputRef.current?.focus(), 80);
      }
    } catch (err) {
      // The turn never happened: drop the unsent bubble, leave stage/slots untouched,
      // and bring the pending question back so the user can simply retry.
      setTurnCount(prevTurnCount);
      if (shownText) {
        setMessages((prev) => prev.filter((m) => m.id !== userMsgId));
        setInput(shownText);
      }
      setActiveQuestion(pendingQuestion);
      setTurnError(agentTurnErrorMessage(err));
      setTurnRetry({
        // Retrying sends the same turn once: the composer text it restores is cleared again.
        run: () => {
          setInput((current) => (current.trim() === shownText ? "" : current));
          callTurnRef.current(text, overrideState, action);
        },
      });
    } finally {
      setBusy(false);
    }
  };
  const callTurnRef = useRef(callTurn);
  callTurnRef.current = callTurn;

  const handleSend = (overrideText?: string) => {
    const txt = (overrideText ?? input).trim();
    if (!txt || busy) return;
    setInput("");
    callTurn(txt);
  };

  const handleSkipCurrent = () => {
    if (!activeQuestion || busy) return;
    const merged: AgentProfileState = {
      ...agentState,
      skipped: Array.from(new Set([...agentState.skipped, activeQuestion.slot])),
    };
    setAgentState(merged);
    callTurn(`这项先跳过`, merged);
  };

  // #72 (评审补充)：选文件只做浏览器本地读取，正文进入可编辑预览；
  // 用户确认后才按当前模式发送，取消则零请求。
  const handleResumeUpload = async (file: File) => {
    setStarted(true);
    setMessages((prev) => [
      ...prev,
      {
        id: `u-file-${Date.now()}`,
        role: "user",
        text: `已选择简历文件：${file.name}`,
        createdAt: Date.now(),
      },
    ]);
    await resumeReview.session.selectFile(file);
    const st = resumeReview.session.getState();
    if (st.status === "idle" && st.error) {
      // Read failed locally — nothing was sent; tell the user in-chat.
      setMessages((prev) => [
        ...prev,
        {
          id: `a-err-${Date.now()}`,
          role: "agent",
          text: st.error ?? "简历没读取成功，直接打字说说也行。",
          createdAt: Date.now(),
        },
      ]);
    }
  };

  /** Slot extraction from an already-parsed profile (runs only after the
   * user confirms the reviewed text — never automatically on file select). */
  const applyExtractedProfile = (p: import("@/lib/types").StudentProfile) => {
    const extracted: Partial<Record<SlotKey, string>> = {};
    if (p.eligibility.undergradSchool) extracted.school = p.eligibility.undergradSchool;
    if (p.eligibility.major) extracted.major = p.eligibility.major;
    if (p.eligibility.baoyanStatus) extracted.path = p.eligibility.baoyanStatus;
    if (p.eligibility.rankPercent) extracted.rank = `前 ${p.eligibility.rankPercent}%`;
    if (p.eligibility.prerequisites?.length)
      extracted.courses = p.eligibility.prerequisites.join("、");
    if (p.eligibility.ieltsOverall) {
      extracted.language = "雅思已出分";
      extracted.language_score = `IELTS ${p.eligibility.ieltsOverall}`;
    } else if (p.eligibility.toeflOverall) {
      extracted.language = "托福已出分";
      extracted.language_score = `TOEFL ${p.eligibility.toeflOverall}`;
    }
    if (p.eligibility.gmatScore) extracted.gmat_gre = `GMAT ${p.eligibility.gmatScore}`;
    else if (p.eligibility.greScore) extracted.gmat_gre = `GRE ${p.eligibility.greScore}`;
    if (p.competitiveness.gpa !== null) {
      extracted.gpa = String(p.competitiveness.gpa);
      extracted.gpa_scale = `${p.competitiveness.gpaScale ?? 4} 制`;
    }
    if (p.competitiveness.internships?.length) {
      extracted.internships = p.competitiveness.internships
        .map((i) => `${i.org} ${i.role}`)
        .join("；");
    }
    if (p.competitiveness.research?.length)
      extracted.research = p.competitiveness.research.join("；");
    if (p.competitiveness.competitions?.length)
      extracted.awards = p.competitiveness.competitions.join("；");
    if (p.competitiveness.overseasExperience)
      extracted.overseas = p.competitiveness.overseasExperience;
    if (p.preferences.targetRegions?.length)
      extracted.regions_pref = p.preferences.targetRegions.join("、");
    if (p.preferences.budgetMaxWan)
      extracted.budget = `${p.preferences.budgetMaxWan} 万`;

    const nextState: AgentProfileState = {
      ...agentState,
      slots: { ...agentState.slots, ...extracted },
      stage: "goals",
    };
    setAgentState(nextState);
    // #72: the follow-up turn is user-triggered, not automatic — the
    // extracted fields stay in this tab until the user sends them onward.
    setMessages((prev) => [
      ...prev,
      {
        id: `a-resume-${Date.now()}`,
        role: "agent",
        text: `读完了，已提取 ${Object.keys(extracted).length} 项信息（右上角「档案」里可改）。需要我基于档案继续问缺的信息吗？`,
        kind: "resume_followup",
        createdAt: Date.now(),
      },
    ]);
  };

  const confirmResumeReview = async () => {
    const profile = await resumeReview.session.confirm();
    if (profile) applyExtractedProfile(profile);
  };

  const changeToolKind = (kind: ToolKind) => {
    toolKindRef.current = kind;
    toolReqId.current += 1;
    setToolKind(kind);
    setToolOutput("");
    setToolBusy(false);
  };

  const runTool = async (kind: ToolKind, promptOverride?: string) => {
    const reqId = toolReqId.current + 1;
    toolReqId.current = reqId;
    toolKindRef.current = kind;
    setToolKind(kind);
    openDrawer("tools");
    const aiParams = buildAIRequestBase();
    if (isAIBlockedRequest(aiParams)) {
      setToolOutput(aiBlockedMessage(aiParams.blocked));
      return;
    }
    setToolBusy(true);
    setToolOutput("");
    try {
      await streamAgentTool(
        { ...aiParams,
          kind,
          input: promptOverride ?? toolDrafts[kind],
          targetProgram: toolTarget,
          profile: agentState.slots,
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
    setStarted(false);
    setDrawerOpen(false);
    setAgentState(INITIAL_STATE);
    try {
      if (!account) localStorage.removeItem(AGENT_STORAGE_KEY);
    } catch {
      // ignore
    }
    setTurnCount(0);
    setPersona({
      code: "?-?-?-?",
      title: "待解锁",
      roast: "聊一句，看看你的申研原型。",
      tags: [],
      axes: { strategy: null, focus: null, city: null, pace: null },
      poolCount: 1051,
      totalPool: 1051,
      topCities: [],
      stamped: false,
    });
    setMessages([]);
    setActiveQuestion(null);
    setTurnError(null);
    setTurnRetry(null);
    setDiagnosis(null);
    setToolOutput("");
    setInput("");
  };

  return (
    <div className="relative min-h-[calc(100vh-64px)]">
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
        {/* SCREEN 1 · 红灰小狮子从左向右走入 + 介绍「寻津」+ 居中对话 */}
        {/* ════════════════════════════════════════════════════════ */}
        {!started ? (
          <motion.section
            key="opening"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, y: -14 }}
            transition={{ duration: 0.45, ease: EASE }}
            className="relative h-[calc(100vh-64px)] flex flex-col justify-between overflow-hidden"
          >
            <div className="relative z-10 w-full max-w-[820px] mx-auto px-6 pt-6 sm:pt-9 text-center">
              {/* Walking Red-Grey Lingnan Lion Entrance */}
              <div className="relative flex items-end justify-center h-[132px] sm:h-[150px] mb-1 overflow-visible">
                <motion.div
                  initial={{ x: -340, opacity: 0, rotate: -4 }}
                  animate={{
                    x: 0,
                    opacity: 1,
                    y: [0, -10, 0, -8, 0, -4, 0],
                    rotate: [0, 2, -2, 1.5, -1, 0],
                  }}
                  transition={{
                    x: { duration: 1.55, ease: [0.22, 1, 0.36, 1] },
                    opacity: { duration: 0.45 },
                    y: { duration: 1.55, ease: "easeInOut" },
                    rotate: { duration: 1.55, ease: "easeInOut" },
                  }}
                  className="relative w-[138px] sm:w-[158px] aspect-square select-none pointer-events-none"
                  style={{
                    WebkitMaskImage:
                      "radial-gradient(circle at center, black 50%, transparent 78%)",
                    maskImage:
                      "radial-gradient(circle at center, black 50%, transparent 78%)",
                  }}
                >
                  <img
                    src="/images/lingnan-lion.jpg"
                    alt="岭南学院红灰小狮子"
                    className="w-full h-full object-contain mix-blend-multiply"
                    style={{ filter: "brightness(1.07) contrast(1.06) saturate(1.06)" }}
                  />
                </motion.div>
              </div>

              {/* Brand Name + Crisp One-Line Value Proposition */}
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.65, delay: 0.55, ease: EASE }}
              >
                <div className="font-display text-[48px] sm:text-[60px] font-bold tracking-[0.08em] text-oxford leading-none">
                  寻津
                </div>
                <p className="mt-2.5 text-[16px] sm:text-[17.5px] text-ink-secondary leading-relaxed max-w-[680px] mx-auto">
                  核对全球 {stats.schoolCount} 所院校真实门槛，匹配硕博方向与下一步规划
                </p>
              </motion.div>

              {/* First Personal Question + Big Centered Input */}
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.65, delay: 0.95, ease: EASE }}
                className="mt-8 max-w-[660px] mx-auto"
              >
                <h1 className="font-display text-[24px] sm:text-[28px] font-medium text-ink mb-4">
                  跟我说说你的情况？比如年级、学校、专业或想去哪
                </h1>

                <div className="flex items-center gap-2.5 p-2 pl-3 rounded-full bg-paper-card border-2 border-rule-strong shadow-float focus-within:border-oxford transition-colors">
                  <button
                    onClick={() => fileRef.current?.click()}
                    className="w-11 h-11 rounded-full flex items-center justify-center text-ink-muted hover:text-vermilion hover:bg-paper-well transition-colors shrink-0"
                    title="选择简历文件（浏览器本地读取，不上传）"
                  >
                    <Paperclip className="w-5 h-5" />
                  </button>
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSend();
                    }}
                    placeholder="像聊天一样直接说，也可以点左边传简历..."
                    className="flex-1 bg-transparent text-[16.5px] sm:text-[17.5px] text-ink placeholder:text-ink-faint focus:outline-none min-w-0"
                  />
                  <button
                    onClick={() => handleSend()}
                    disabled={!input.trim()}
                    className="w-11 h-11 rounded-full bg-oxford text-paper-light flex items-center justify-center disabled:opacity-30 hover:bg-oxford-hover transition-colors shrink-0"
                    aria-label="发送"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>

                {/* Whisper-quiet optional starter link, NOT a wall of options */}
                <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[14px] text-ink-muted">
                  <button
                    onClick={() => callTurn("我还不太确定从哪说起，你先问我吧")}
                    className="hover:text-oxford underline underline-offset-4 decoration-rule-strong hover:decoration-oxford transition-colors"
                  >
                    不知道怎么说，你问我
                  </button>
                  <span className="text-rule-strong">·</span>
                  <button
                    onClick={() => fileRef.current?.click()}
                    className="hover:text-oxford underline underline-offset-4 decoration-rule-strong hover:decoration-oxford transition-colors"
                  >
                    直接传简历
                  </button>
                  <span className="text-rule-strong">·</span>
                  <Link
                    href="/map"
                    className="hover:text-oxford underline underline-offset-4 decoration-rule-strong hover:decoration-oxford transition-colors"
                  >
                    直接翻全部项目
                  </Link>
                </div>
              </motion.div>
            </div>

            {/* Seamless Risograph East-West Campus Backdrop */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.9, delay: 0.3, ease: EASE }}
              className="relative w-full max-w-[1320px] mx-auto -mt-6 sm:-mt-12 px-0 sm:px-6 pointer-events-none select-none"
            >
              <div
                className="relative w-full aspect-[16/6.2] overflow-hidden"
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
        ) : (
          /* ════════════════════════════════════════════════════════ */
          /* SCREEN 2 · 正居中、大字号、丝滑 1 对 1 私人对话          */
          /* ════════════════════════════════════════════════════════ */
          <motion.section
            key="chat"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: EASE }}
            className="flex flex-col h-[calc(100vh-64px)] w-full"
          >
            {/* Slim centered top bar */}
            <div className="border-b border-rule/70 bg-paper/92 backdrop-blur-sm">
              <div className="max-w-[840px] mx-auto px-5 py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-[14.5px] text-ink-secondary tabular-nums whitespace-nowrap">
                    已了解 {progress.filled}/{progress.total} 项核心
                  </span>
                  <div className="w-24 h-1.5 bg-paper-dark rounded-full overflow-hidden hidden sm:block">
                    <div
                      className="h-full bg-oxford transition-all duration-300"
                      style={{ width: `${progress.pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => openDrawer("profile")}
                    className="h-9 px-3.5 rounded-full bg-paper-card border border-rule text-[14px] text-ink-secondary hover:border-oxford hover:text-oxford transition-colors"
                  >
                    档案 ({filledEntries.length})
                  </button>
                  <button
                    onClick={() => {
                      if (diagnosis) openDrawer("results");
                      else runDiagnose(agentState.slots);
                    }}
                    disabled={diagLoading || filledEntries.length === 0}
                    className="h-9 px-4 rounded-full bg-oxford text-paper-light text-[14px] font-medium disabled:opacity-40 hover:bg-oxford-hover transition-colors"
                  >
                    {diagnosis ? "看诊断结果" : "出结果"}
                  </button>
                  <button
                    onClick={() => openDrawer("tools")}
                    className="h-9 px-3 rounded-full bg-paper-card border border-rule text-[14px] text-ink-secondary hover:border-oxford hidden sm:inline-flex items-center gap-1"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>工具</span>
                  </button>
                  <button
                    onClick={() => setSoundOn((v) => !v)}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-ink-muted hover:text-oxford hover:bg-paper-well"
                    title={soundOn ? "关闭提示音" : "开启卡片进化提示音"}
                  >
                    {soundOn ? <Volume2 className="w-4 h-4 text-oxford" /> : <VolumeX className="w-4 h-4" />}
                  </button>
                  <button
                    onClick={resetAll}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper-well"
                    title="重新开始"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Spacious Centered Chat + Slim Live Persona Card on Right */}
            <div className="flex-1 overflow-hidden">
              <div className="max-w-[1160px] mx-auto h-full px-5 flex gap-7 items-stretch">
                <div className="flex-1 overflow-y-auto pr-1">
                  <div className="max-w-[740px] mx-auto py-8 space-y-7">
                {messages.map((m) => (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, ease: EASE }}
                    className={cn(
                      "flex gap-3.5 items-start",
                      m.role === "user" ? "justify-end" : "justify-start"
                    )}
                  >
                    {m.role === "agent" && <LionAvatar size="sm" />}
                    <div
                      className={cn(
                        "leading-[1.75] text-[18px] sm:text-[19.5px] whitespace-pre-line",
                        m.role === "user"
                          ? "max-w-[80%] px-5 py-3 rounded-3xl rounded-br-md bg-oxford text-paper-light"
                          : "max-w-[88%] text-ink pt-0.5 space-y-3"
                      )}
                    >
                      {m.insight && (
                        <div className="px-4 py-3 rounded-r-2xl bg-vermilion-soft/55 border-l-[3px] border-l-vermilion text-[15.5px] sm:text-[16.5px] leading-[1.7] text-ink">
                          <span className="font-bold text-vermilion mr-2">点拨</span>
                          <span>{m.insight}</span>
                        </div>
                      )}
                      <div>{m.text}</div>
                      {m.kind === "resume_followup" && (
                        <div className="pt-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              callTurn("根据简历继续问我还缺的最关键一项")
                            }
                            className="px-4 py-2 rounded-full bg-oxford text-paper-light text-[14px] hover:bg-oxford-hover disabled:opacity-50 transition-colors"
                          >
                            基于档案继续提问
                          </button>
                        </div>
                      )}
                    </div>
                  </motion.div>
                ))}

                {/* Whisper-light contextual actions (NOT mandatory chip walls!) */}
                {!busy && activeQuestion && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="pl-[54px] space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[14.5px] text-ink-muted">
                      {(activeQuestion.options ?? []).map((opt) => (
                        <button
                          key={opt}
                          onClick={() => {
                            if (activeQuestion.slot === "school" && opt === "其他") {
                              setOtherSchoolMode(true);
                            } else {
                              handleSend(opt);
                            }
                          }}
                          className={cn(
                            "px-4 py-1.5 rounded-full border transition-colors",
                            activeQuestion.slot === "school" &&
                              opt === "其他" &&
                              otherSchoolMode
                              ? "bg-oxford text-paper-light border-oxford"
                              : "bg-paper-card/80 border-rule text-ink-secondary hover:border-oxford hover:text-oxford"
                          )}
                        >
                          {opt}
                        </button>
                      ))}
                      <button
                        onClick={handleSkipCurrent}
                        className="text-[14px] text-ink-faint hover:text-vermilion underline underline-offset-4 decoration-rule transition-colors"
                      >
                        这项先跳过
                      </button>
                    </div>

                    {activeQuestion.slot === "school" && otherSchoolMode && (
                      <div className="flex items-center gap-2 max-w-[460px]">
                        <input
                          autoFocus
                          value={otherSchoolText}
                          onChange={(e) => setOtherSchoolText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && otherSchoolText.trim()) {
                              handleSend(otherSchoolText.trim());
                            }
                          }}
                          placeholder="填写你的学校和学院，如：复旦大学 经济学院"
                          className="flex-1 h-10 px-4 rounded-full bg-paper-card border border-oxford/50 text-[15px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-oxford"
                        />
                        <button
                          onClick={() => {
                            if (otherSchoolText.trim()) handleSend(otherSchoolText.trim());
                          }}
                          disabled={!otherSchoolText.trim()}
                          className="h-10 px-4 rounded-full bg-oxford text-paper-light text-[14px] font-medium disabled:opacity-40 hover:bg-oxford-hover shrink-0"
                        >
                          确认
                        </button>
                      </div>
                    )}
                  </motion.div>
                )}

                {busy && (
                  <div className="flex items-center gap-3.5">
                    <LionAvatar size="sm" />
                    <div className="text-[17px] text-ink-muted">正在思考...</div>
                  </div>
                )}

                {/* Calm follow-up links after diagnosis */}
                {!busy && diagnosis && !activeQuestion && (
                  <div className="pl-[54px] flex flex-wrap gap-2.5 pt-1">
                    <button
                      onClick={() => openDrawer("results")}
                      className="px-5 py-2.5 rounded-full bg-oxford text-paper-light text-[15px] font-medium hover:bg-oxford-hover"
                    >
                      查看完整诊断与冲稳保
                    </button>
                    <button
                      onClick={() => callTurn("", agentState, "ask_lifestyle")}
                      className="px-4 py-2.5 rounded-full bg-paper-card border border-rule-strong text-[15px] text-ink hover:border-oxford"
                    >
                      聊聊交通与生活
                    </button>
                    <button
                      onClick={() => runTool("timeline")}
                      className="px-4 py-2.5 rounded-full bg-paper-card border border-rule-strong text-[15px] text-ink hover:border-oxford"
                    >
                      时间线与签约
                    </button>
                    <button
                      onClick={() => runTool("email")}
                      className="px-4 py-2.5 rounded-full bg-paper-card border border-rule-strong text-[15px] text-ink hover:border-oxford"
                    >
                      解读邮件
                    </button>
                    <button
                      onClick={() => runTool("audit")}
                      className="px-4 py-2.5 rounded-full bg-paper-card border border-rule-strong text-[15px] text-ink hover:border-oxford"
                    >
                      材料审核
                    </button>
                    <button
                      onClick={() => runTool("essay")}
                      className="px-4 py-2.5 rounded-full bg-paper-card border border-rule-strong text-[15px] text-ink hover:border-oxford"
                    >
                      文书指导
                    </button>
                  </div>
                )}

                <div ref={endRef} className="h-6" />
                  </div>
                </div>

                {/* Slim Live Evolving MBTI-Style Persona Card (lg+ only) */}
                <aside className="hidden lg:flex w-[320px] shrink-0 flex-col justify-center py-6">
                  <PersonaCard
                    persona={persona}
                    hasResults={Boolean(diagnosis)}
                    soundOn={soundOn}
                    onOpenResults={() => {
                      if (diagnosis) openDrawer("results");
                      else runDiagnose(agentState.slots);
                    }}
                  />
                </aside>
              </div>
            </div>

            {/* Pre-send resume review (#72): nothing is sent before 确认. */}
            {resumeReview.state.status !== "idle" && (
              <div className="px-5 pb-2">
                <ResumeReviewPanel
                  state={resumeReview.state}
                  onTextChange={resumeReview.session.setText.bind(resumeReview.session)}
                  onConfirm={() => void confirmResumeReview()}
                  onCancel={() => resumeReview.session.cancel()}
                />
              </div>
            )}

            {/* Big Comfortable Centered Composer */}
            <div className="border-t border-rule/80 bg-paper/95 backdrop-blur-md px-5 py-4">
              {turnError && (
                <p
                  role="alert"
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 max-w-[780px] mx-auto mb-2.5 text-[14px] leading-relaxed text-vermilion"
                >
                  <span>{turnError}</span>
                  {turnRetry && (
                    <button
                      type="button"
                      onClick={turnRetry.run}
                      disabled={busy}
                      className="underline underline-offset-4 decoration-vermilion/50 hover:decoration-vermilion disabled:opacity-50"
                    >
                      重试
                    </button>
                  )}
                </p>
              )}
              <div className="max-w-[780px] mx-auto flex items-center gap-2.5 p-2 pl-3 rounded-full bg-paper-card border-2 border-rule-strong shadow-paper focus-within:border-oxford transition-colors">
                <button
                  onClick={() => fileRef.current?.click()}
                  className="w-10 h-10 rounded-full flex items-center justify-center text-ink-muted hover:text-vermilion hover:bg-paper-well shrink-0"
                  title="选择简历文件（浏览器本地读取，不上传）"
                >
                  <Paperclip className="w-5 h-5" />
                </button>
                <input
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSend();
                  }}
                  placeholder="直接回答，或者顺便补充你担心的点..."
                  className="flex-1 bg-transparent text-[17px] text-ink placeholder:text-ink-faint focus:outline-none min-w-0"
                />
                <button
                  onClick={() => handleSend()}
                  disabled={busy || !input.trim()}
                  className="w-11 h-11 rounded-full bg-oxford text-paper-light flex items-center justify-center disabled:opacity-30 hover:bg-oxford-hover shrink-0"
                  aria-label="发送"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Slide-over Drawer (Profile / Results / Map / Tools) */}
      <AgentDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        drawerTab={drawerTab}
        setDrawerTab={setDrawerTab}
        filledEntries={filledEntries}
        agentState={agentState}
        setAgentState={setAgentState}
        persona={persona}
        soundOn={soundOn}
        diagnosis={diagnosis}
        diagLoading={diagLoading}
        runDiagnose={runDiagnose}
        callTurn={callTurn}
        atlasSchools={atlasSchools}
        toolKind={toolKind}
        setToolKind={changeToolKind}
        toolTarget={toolTarget}
        setToolTarget={setToolTarget}
        toolInput={toolInput}
        setToolInput={setToolInput}
        toolOutput={toolOutput}
        setToolOutput={setToolOutput}
        toolBusy={toolBusy}
        runTool={runTool}
      />
    </div>
  );
}

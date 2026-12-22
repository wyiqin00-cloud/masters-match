"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Send,
  Paperclip,
  X,
  RotateCcw,
  Sparkles,
  FileText,
  Mail,
  CheckSquare,
  CalendarClock,
  AlertTriangle,
  MapPin,
  SlidersHorizontal,
} from "lucide-react";
import { WorldAtlas } from "./WorldAtlas";
import { PersonaCard } from "./PersonaCard";
import { SLOT_LABELS } from "@/lib/agent/question-bank";
import { coreCompleteness } from "@/lib/agent/state-machine";
import type {
  AgentDiagnosisPayload,
  AgentProfileState,
  AgentTurnQuestion,
  AgentTurnResponse,
  ChatMessage,
  PersonaSnapshot,
  SlotKey,
} from "@/lib/agent/types";
import { Volume2, VolumeX } from "lucide-react";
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

type DrawerTab = "profile" | "results" | "map" | "tools";
type ToolKind = "timeline" | "email" | "audit" | "essay";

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
  const [started, setStarted] = useState(false);
  const [agentState, setAgentState] = useState<AgentProfileState>(INITIAL_STATE);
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

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("profile");
  const [diagnosis, setDiagnosis] = useState<AgentDiagnosisPayload | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);

  // Tools
  const [toolKind, setToolKind] = useState<ToolKind>("timeline");
  const [toolInput, setToolInput] = useState("");
  const [toolTarget, setToolTarget] = useState("");
  const [toolOutput, setToolOutput] = useState("");
  const [toolBusy, setToolBusy] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, activeQuestion, busy]);

  const progress = coreCompleteness(agentState);
  const filledEntries = Object.entries(agentState.slots).filter(([, v]) => Boolean(v));

  const openDrawer = (tab: DrawerTab) => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  const runDiagnose = async (slots: Partial<Record<SlotKey, string>>) => {
    setDiagLoading(true);
    openDrawer("results");
    try {
      const res = await fetch("/api/agent/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slots }),
      });
      if (res.ok) {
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
      }
    } finally {
      setDiagLoading(false);
    }
  };

  const callTurn = async (
    text: string,
    overrideState?: AgentProfileState,
    action?: "ask_lifestyle"
  ) => {
    const baseState = overrideState ?? agentState;
    setStarted(true);
    if (text.trim()) {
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
    setBusy(true);
    setActiveQuestion(null);
    setOtherSchoolMode(false);
    setOtherSchoolText("");

    try {
      const nextTurn = action ? turnCount : turnCount + (text.trim() ? 1 : 0);
      setTurnCount(nextTurn);
      const res = await fetch("/api/agent/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          state: baseState,
          turnCount: nextTurn,
          lastAskedSlot: activeQuestion?.slot,
          lastUserMessage: text.trim(),
          action,
        }),
      });
      const data: AgentTurnResponse = await res.json();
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
    } finally {
      setBusy(false);
    }
  };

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

  const handleResumeUpload = async (file: File) => {
    setStarted(true);
    setBusy(true);
    setMessages((prev) => [
      ...prev,
      {
        id: `u-file-${Date.now()}`,
        role: "user",
        text: `已上传简历：${file.name}`,
        createdAt: Date.now(),
      },
    ]);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/extract-profile", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "解析失败");
      const p = data.profile;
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
          .map((i: { org: string; role: string }) => `${i.org} ${i.role}`)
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
      setMessages((prev) => [
        ...prev,
        {
          id: `a-resume-${Date.now()}`,
          role: "agent",
          text: `读完了，已提取 ${Object.keys(extracted).length} 项信息（右上角「档案」里可改）。`,
          createdAt: Date.now(),
        },
      ]);
      await callTurn("根据简历继续问我还缺的最关键一项", nextState);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-err-${Date.now()}`,
          role: "agent",
          text: err instanceof Error ? err.message : "简历没读取成功，直接打字说说也行。",
          createdAt: Date.now(),
        },
      ]);
      setBusy(false);
    }
  };

  const runTool = async (kind: ToolKind, promptOverride?: string) => {
    setToolKind(kind);
    openDrawer("tools");
    setToolBusy(true);
    setToolOutput("");
    try {
      const res = await fetch("/api/agent/tool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          input: promptOverride ?? toolInput,
          targetProgram: toolTarget,
          profile: agentState.slots,
        }),
      });
      const data = await res.json();
      setToolOutput(data.output || data.error || "暂无返回");
    } finally {
      setToolBusy(false);
    }
  };

  const resetAll = () => {
    setStarted(false);
    setDrawerOpen(false);
    setAgentState(INITIAL_STATE);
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
                    title="上传简历 PDF"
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

            {/* Big Comfortable Centered Composer */}
            <div className="border-t border-rule/80 bg-paper/95 backdrop-blur-md px-5 py-4">
              <div className="max-w-[780px] mx-auto flex items-center gap-2.5 p-2 pl-3 rounded-full bg-paper-card border-2 border-rule-strong shadow-paper focus-within:border-oxford transition-colors">
                <button
                  onClick={() => fileRef.current?.click()}
                  className="w-10 h-10 rounded-full flex items-center justify-center text-ink-muted hover:text-vermilion hover:bg-paper-well shrink-0"
                  title="上传简历 PDF"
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
              className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-[760px] bg-paper-card border-l border-rule shadow-drawer flex flex-col"
            >
              <div className="px-6 py-4 border-b border-rule bg-paper-light flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  {[
                    { id: "profile" as const, label: `档案 (${filledEntries.length})` },
                    { id: "results" as const, label: "诊断结果" },
                    { id: "map" as const, label: "世界地图" },
                    { id: "tools" as const, label: "申请工具" },
                  ].map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setDrawerTab(t.id)}
                      className={cn(
                        "px-3.5 py-1.5 rounded-full text-[14.5px] whitespace-nowrap transition-colors",
                        drawerTab === t.id
                          ? "bg-oxford text-paper-light font-medium"
                          : "text-ink-secondary hover:bg-paper-well hover:text-ink"
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setDrawerOpen(false)}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-ink-muted hover:bg-paper-well hover:text-ink shrink-0"
                  aria-label="关闭"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6">
                {drawerTab === "profile" && (
                  <div>
                    <div className="lg:hidden mb-6">
                      <PersonaCard
                        persona={persona}
                        hasResults={Boolean(diagnosis)}
                        soundOn={soundOn}
                        onOpenResults={() => {
                          if (diagnosis) setDrawerTab("results");
                          else runDiagnose(agentState.slots);
                        }}
                      />
                    </div>
                    <div className="flex items-baseline justify-between mb-5">
                      <h2 className="font-display text-[24px] font-bold text-oxford">
                        已记录信息
                      </h2>
                      <span className="text-[13.5px] text-ink-muted">
                        未提及留空，不算短板
                      </span>
                    </div>
                    {filledEntries.length === 0 ? (
                      <div className="py-16 text-center text-[15.5px] text-ink-muted">
                        先在对话里聊聊你的情况或上传简历。
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {filledEntries.map(([k, v]) => (
                          <div
                            key={k}
                            className="p-4 rounded-2xl bg-paper border border-rule flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-[13px] text-ink-muted">
                                {SLOT_LABELS[k as SlotKey] ?? k}
                              </div>
                              <div className="text-[16px] text-ink font-medium mt-0.5 break-words">
                                {v}
                              </div>
                            </div>
                            <button
                              onClick={() => {
                                const next = { ...agentState.slots };
                                delete next[k as SlotKey];
                                setAgentState({ ...agentState, slots: next });
                              }}
                              className="text-ink-faint hover:text-vermilion text-[18px] leading-none"
                              title="清除"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    {agentState.skipped.length > 0 && (
                      <div className="mt-6 pt-4 border-t border-rule text-[14px] text-ink-muted">
                        已跳过：{agentState.skipped.map((s) => SLOT_LABELS[s]).join("、")}
                      </div>
                    )}
                  </div>
                )}

                {drawerTab === "results" && (
                  <div className="space-y-7">
                    {diagLoading ? (
                      <div className="py-20 text-center text-[16px] text-ink-muted">
                        正在对照 1,051 条项目与规则生成诊断...
                      </div>
                    ) : !diagnosis ? (
                      <div className="py-16 text-center text-[16px] text-ink-muted">
                        先聊几句基础信息，再点右上角「出结果」。
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="p-5 rounded-2xl bg-vermilion-soft border border-vermilion-border">
                            <div className="text-[13px] font-medium text-vermilion mb-1">
                              最大短板
                            </div>
                            <div className="text-[19px] font-bold text-ink leading-snug">
                              {diagnosis.biggestGap}
                            </div>
                            <p className="text-[14.5px] text-ink-secondary mt-2 leading-relaxed">
                              {diagnosis.gapAction}
                            </p>
                          </div>
                          <div className="p-5 rounded-2xl bg-oxford-soft border border-oxford-border">
                            <div className="text-[13px] font-medium text-oxford mb-1">
                              只剩 3 个月先抓哪一项
                            </div>
                            <div className="text-[19px] font-bold text-ink leading-snug">
                              {diagnosis.threeMonthPriority.first}
                            </div>
                            <p className="text-[14.5px] text-ink-secondary mt-2 leading-relaxed">
                              {diagnosis.threeMonthPriority.reason}
                            </p>
                          </div>
                        </div>

                        <div className="space-y-6">
                          {diagnosis.buckets.map((b) => (
                            <div key={b.label}>
                              <div className="flex items-center gap-2.5 mb-3">
                                <span
                                  className={cn(
                                    "px-3 py-1 rounded-full text-[13.5px] font-semibold",
                                    b.label === "冲刺"
                                      ? "bg-vermilion-soft text-vermilion"
                                      : b.label === "匹配"
                                        ? "bg-oxford-soft text-oxford"
                                        : "bg-sage-soft text-sage"
                                  )}
                                >
                                  {b.label}
                                </span>
                                <span className="text-[13px] text-ink-muted">
                                  不预测录取率 · 基于官方门槛与院校层级
                                </span>
                              </div>
                              <div className="space-y-2.5">
                                {b.items.map((item) => (
                                  <div
                                    key={item.id}
                                    className="p-4 rounded-2xl bg-paper border border-rule hover:border-oxford/40 transition-colors"
                                  >
                                    <div className="flex items-start justify-between gap-3">
                                      <div className="min-w-0">
                                        <Link
                                          href={`/programs/${encodeURIComponent(item.id)}`}
                                          className="text-[17px] font-bold text-ink hover:text-oxford transition-colors"
                                        >
                                          {item.schoolName} · {item.name}
                                        </Link>
                                        <div className="text-[13.5px] text-ink-muted mt-1">
                                          {item.country} · {item.tuitionDisplay} · {item.durationText}
                                        </div>
                                      </div>
                                      <span className="shrink-0 px-2.5 py-1 rounded-full text-[12.5px] bg-paper-card border border-rule text-ink-secondary">
                                        {item.advice}
                                      </span>
                                    </div>
                                    <p className="text-[14.5px] text-ink-secondary mt-2 leading-relaxed">
                                      {item.whyTier}
                                    </p>
                                    {item.cityInfo && (
                                      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-muted pt-2.5 border-t border-rule/70">
                                        <span className="inline-flex items-center gap-1 text-oxford font-medium">
                                          <MapPin className="w-3.5 h-3.5" />
                                          {item.cityInfo.city}（参考）
                                        </span>
                                        <span>{item.cityInfo.carNeeded}</span>
                                        <span>{item.cityInfo.monthlyLivingCny}</span>
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>

                        {diagnosis.avoidList.length > 0 && (
                          <div>
                            <h3 className="text-[16.5px] font-bold text-ink mb-2.5 flex items-center gap-1.5">
                              <AlertTriangle className="w-4 h-4 text-vermilion" />
                              排名不错但不适合你的项目
                            </h3>
                            <div className="space-y-2">
                              {diagnosis.avoidList.map((a) => (
                                <div
                                  key={a.id}
                                  className="p-3.5 rounded-2xl bg-paper-well/60 border border-rule text-[14.5px]"
                                >
                                  <span className="font-semibold text-ink">
                                    {a.schoolName} · {a.name}
                                  </span>
                                  <span className="text-ink-secondary ml-2">{a.reason}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div>
                          <h3 className="text-[16.5px] font-bold text-ink mb-2.5">
                            目标和背景冲突时，三条出路
                          </h3>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            {diagnosis.conflictOptions.map((opt) => (
                              <button
                                key={opt.title}
                                onClick={() => {
                                  setDrawerOpen(false);
                                  callTurn(opt.nextPrompt);
                                }}
                                className="text-left p-4 rounded-2xl bg-paper border border-rule hover:border-oxford transition-colors"
                              >
                                <div className="text-[15px] font-bold text-oxford">
                                  {opt.title}
                                </div>
                                <p className="text-[13.5px] text-ink-secondary mt-1.5 leading-relaxed">
                                  {opt.desc}
                                </p>
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <h3 className="text-[16.5px] font-bold text-ink mb-1.5">
                            相似背景参考案例
                          </h3>
                          <p className="text-[13.5px] text-ink-muted mb-2.5">
                            {diagnosis.caseNote}
                          </p>
                          <div className="space-y-2">
                            {diagnosis.comparableCases.map((c) => (
                              <div
                                key={c.id}
                                className="p-3.5 rounded-2xl bg-sage-soft/50 border border-sage/20 text-[14px]"
                              >
                                <div className="font-semibold text-ink">
                                  {c.school} · {c.program}（{c.background}）
                                </div>
                                <p className="text-ink-secondary mt-1 line-clamp-2">
                                  {c.summary}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="p-4 rounded-2xl border border-dashed border-rule-strong bg-paper text-[14px] text-ink-secondary space-y-1.5 leading-relaxed">
                          <div className="font-semibold text-ink">
                            这个网站解决不了的风险
                          </div>
                          {diagnosis.unresolvedRisks.map((r) => (
                            <div key={r}>· {r}</div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {drawerTab === "map" && (
                  <WorldAtlas schools={atlasSchools} compact />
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
                              "px-3 py-2.5 rounded-xl border text-[14px] font-medium flex items-center justify-center gap-1.5 transition-colors",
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
                      className="w-full h-11 px-4 rounded-xl bg-paper border border-rule text-[15px] focus:outline-none focus:border-oxford"
                    />

                    <textarea
                      value={toolInput}
                      onChange={(e) => setToolInput(e.target.value)}
                      rows={5}
                      placeholder={
                        toolKind === "timeline"
                          ? "补充你在纠结的点（比如 DIY 还是签约），留空可直接按当前档案生成。"
                          : toolKind === "email"
                            ? "粘贴收到的学校邮件正文..."
                            : toolKind === "audit"
                              ? "粘贴递交前的简历、成绩单说明或文书草稿..."
                              : "粘贴你想写的实习/项目经历，或已写好的文书初稿..."
                      }
                      className="w-full p-4 rounded-xl bg-paper border border-rule text-[15px] leading-relaxed focus:outline-none focus:border-oxford"
                    />

                    <button
                      onClick={() => runTool(toolKind)}
                      disabled={toolBusy}
                      className="h-11 px-6 rounded-full bg-oxford text-paper-light text-[15px] font-medium hover:bg-oxford-hover disabled:opacity-45 flex items-center gap-2"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>{toolBusy ? "分析中..." : "开始分析"}</span>
                    </button>

                    {toolOutput && (
                      <div className="p-5 rounded-2xl bg-paper border border-rule text-[15px] leading-[1.85] text-ink space-y-2 overflow-x-auto [&_h1]:text-[20px] [&_h1]:font-bold [&_h1]:text-oxford [&_h1]:mt-2 [&_h1]:mb-2 [&_h2]:text-[17.5px] [&_h2]:font-bold [&_h2]:text-oxford [&_h2]:mt-4 [&_h2]:mb-1.5 [&_h3]:text-[15.5px] [&_h3]:font-bold [&_h3]:mt-3 [&_h3]:mb-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-bold [&_table]:w-full [&_table]:border-collapse [&_table]:my-3 [&_table]:text-[13.5px] [&_th]:border [&_th]:border-rule [&_th]:bg-paper-well [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_td]:border [&_td]:border-rule [&_td]:px-3 [&_td]:py-2">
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

"use client";

import React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  CalendarClock,
  CheckSquare,
  FileText,
  Mail,
  MapPin,
  Sparkles,
  X,
} from "lucide-react";
import { WorldAtlas } from "@/components/WorldAtlas";
import { PersonaCard } from "@/components/PersonaCard";
import { FeeStatusBadge } from "@/components/FeeStatusBadge";
import { SLOT_LABELS } from "@/lib/agent/question-bank";
import type { AtlasSchoolItem } from "@/lib/geo";
import type {
  AgentDiagnosisPayload,
  AgentProfileState,
  PersonaSnapshot,
  SlotKey,
} from "@/lib/agent/types";
import { cn } from "@/lib/utils";

export type AgentDrawerTab = "profile" | "results" | "map" | "tools";
export type AgentToolKind = "timeline" | "email" | "audit" | "essay";

interface AgentDrawerProps {
  open: boolean;
  onClose: () => void;
  drawerTab: AgentDrawerTab;
  setDrawerTab: (tab: AgentDrawerTab) => void;
  filledEntries: [string, string | undefined][];
  agentState: AgentProfileState;
  setAgentState: (next: AgentProfileState) => void;
  persona: PersonaSnapshot;
  soundOn: boolean;
  diagnosis: AgentDiagnosisPayload | null;
  diagLoading: boolean;
  runDiagnose: (slots: Partial<Record<SlotKey, string>>) => void;
  callTurn: (text: string) => void;
  atlasSchools: AtlasSchoolItem[];
  toolKind: AgentToolKind;
  setToolKind: (kind: AgentToolKind) => void;
  toolTarget: string;
  setToolTarget: (target: string) => void;
  toolInput: string;
  setToolInput: (input: string) => void;
  toolOutput: string;
  setToolOutput: (output: string) => void;
  toolBusy: boolean;
  runTool: (kind: AgentToolKind) => void;
}

export function AgentDrawer({
  open,
  onClose,
  drawerTab,
  setDrawerTab,
  filledEntries,
  agentState,
  setAgentState,
  persona,
  soundOn,
  diagnosis,
  diagLoading,
  runDiagnose,
  callTurn,
  atlasSchools,
  toolKind,
  setToolKind,
  toolTarget,
  setToolTarget,
  toolInput,
  setToolInput,
  toolOutput,
  setToolOutput,
  toolBusy,
  runTool,
}: AgentDrawerProps) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-ink/25 backdrop-blur-[2px]"
          />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="寻津工作台抽屉"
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
                onClick={onClose}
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
                                      <div className="text-[13.5px] text-ink-muted mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                        <span>{item.country}</span>
                                        <span>·</span>
                                        {item.feeStatus && item.feeStatus !== "known" ? (
                                          <FeeStatusBadge
                                            kind={item.feeStatus}
                                            label={item.feeBadgeLabel ?? item.tuitionDisplay}
                                          />
                                        ) : (
                                          <span>{item.tuitionDisplay}</span>
                                        )}
                                        <span>·</span>
                                        <span>{item.durationText}</span>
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
                                onClose();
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
  );
}

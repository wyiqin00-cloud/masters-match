"use client";

import React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  ExternalLink,
  Globe,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { FeeStatusBadge } from "@/components/FeeStatusBadge";
import { useApp } from "@/components/AppContext";
import type {
  SandboxEvaluation,
  SandboxProgramCard,
  SandboxState,
} from "@/lib/agent/sandbox-shared";
import { cn } from "@/lib/utils";
import { EASE, tierDotColor, type DrawerTab, type Screen } from "./shared";

interface SandboxSummaryScreenProps {
  evaluation: SandboxEvaluation;
  insightText: string;
  state: SandboxState;
  setScreen: (screen: Screen) => void;
  setMapFilteredOnly: (v: boolean) => void;
  openDrawer: (tab: DrawerTab) => void;
}

export function SandboxSummaryScreen({
  evaluation,
  insightText,
  state,
  setScreen,
  setMapFilteredOnly,
  openDrawer,
}: SandboxSummaryScreenProps) {
  const { compareIds, toggleCompare, openEvidence } = useApp();

  const handleOpenEvidence = (item: SandboxProgramCard) => {
    const host = item.sourceUrl
      ? (() => {
          try {
            return new URL(item.sourceUrl).host;
          } catch {
            return "官方来源";
          }
        })()
      : "项目记录";
    openEvidence({
      title: `${item.schoolName} · ${item.name}`,
      kind: item.verificationStatus === "已核验" ? "官网" : "待核",
      excerpt: [
        item.whyTier ? `分档依据：${item.whyTier}` : null,
        `估算费用：${item.tuitionDisplay}`,
        `学制：${item.durationText}`,
        item.deadlineStatus ? `截止状态：${item.deadlineStatus}` : null,
      ]
        .filter(Boolean)
        .join("\n"),
      sourceIds: item.sourceIds ?? [],
      sources: item.sourceUrl
        ? [
            {
              id: item.sourceIds?.[0] ?? item.id,
              url: item.sourceUrl,
              host,
              title: `${item.schoolName} · ${item.name}`,
              checkedAt: "",
              evidenceClass:
                item.verificationStatus === "已核验" ? "official" : "third_party",
            },
          ]
        : [],
      note:
        item.verificationStatus === "已核验"
          ? "该条目来自已核验官方或权威来源；递交前仍请点击原页确认最新轮次与费用。"
          : "该条目仍处于待核验状态，暂不作为硬排除依据，建议前往原页或项目详情核实。",
    });
  };

  return (
    <motion.section
      key="summary"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.4, ease: EASE }}
      className="max-w-[960px] mx-auto px-5 sm:px-6 py-8 sm:py-12 space-y-9"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-rule/80 text-[13.5px] text-ink-muted">
        <button
          onClick={() => setScreen("levers")}
          className="hover:text-oxford inline-flex items-center gap-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>回沙盘调条件</span>
        </button>
        <div className="flex items-center gap-4">
          <Link href="/discover" className="hover:text-oxford inline-flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-brass" />
            <span>规则逐条核对</span>
          </Link>
          <button
            onClick={() => setScreen("chat")}
            className="hover:text-oxford"
          >
            继续和狮顾问聊
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-[620px]">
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

        <div className="shrink-0 -rotate-3 px-4 py-2 rounded-lg border-2 border-vermilion text-vermilion bg-vermilion-soft/40 text-center">
          <div className="text-[10px] tracking-[0.22em] opacity-80">倾向印章</div>
          <div className="font-display text-[18px] font-bold leading-tight">
            {evaluation.seal.title}
          </div>
        </div>
      </div>

      {evaluation.hardGaps.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 py-4 border-y border-rule/80">
          {evaluation.hardGaps.map((g) => (
            <div
              key={g.id}
              className="p-3.5 rounded-xl bg-paper-card border border-rule space-y-1"
            >
              <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
                <span
                  className={cn(
                    "w-2 h-2 rounded-full shrink-0",
                    g.severity === "high" ? "bg-vermilion" : "bg-brass"
                  )}
                />
                <span>{g.label}</span>
              </div>
              <p className="text-[12.5px] text-ink-secondary leading-relaxed">
                {g.detail}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-7">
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
                {b.items.map((item) => {
                  const inCompare = compareIds.includes(item.id);
                  const verified = item.verificationStatus === "已核验";
                  return (
                    <div
                      key={item.id}
                      className="py-4 px-2 -mx-2 rounded-xl hover:bg-paper-well/35 transition-colors space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/programs/${encodeURIComponent(item.id)}`}
                              className="font-semibold text-[16px] text-ink hover:text-oxford transition-colors"
                            >
                              {item.schoolName}
                              <span className="font-normal text-[14.5px] text-ink-secondary ml-2">
                                {item.name}
                              </span>
                            </Link>
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-full text-[11px] font-medium border",
                                verified
                                  ? "bg-sage-soft text-sage border-sage/25"
                                  : "bg-brass-soft text-brass border-brass-border"
                              )}
                            >
                              {item.verificationStatus}
                            </span>
                          </div>

                          <div className="text-[13px] text-ink-muted mt-1 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span>{item.country.replace("中国", "")}</span>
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
                            {item.deadlineStatus && (
                              <>
                                <span>·</span>
                                <span>{item.deadlineStatus}</span>
                              </>
                            )}
                          </div>

                          {item.whyTier && (
                            <p className="text-[13px] text-ink-secondary mt-1.5 leading-relaxed">
                              {item.whyTier}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenEvidence(item)}
                            className="h-8 px-2.5 rounded-full border border-rule bg-paper-card text-[12px] text-ink-secondary hover:border-oxford hover:text-oxford inline-flex items-center gap-1 transition-colors"
                            title="查看该条分档依据与来源"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-oxford" />
                            <span>依据</span>
                          </button>

                          {item.sourceUrl && (
                            <a
                              href={item.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-8 px-2.5 rounded-full border border-rule bg-paper-card text-[12px] text-ink-secondary hover:border-oxford hover:text-oxford inline-flex items-center gap-1 transition-colors"
                              title="打开官方来源网页"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">官网</span>
                            </a>
                          )}

                          <button
                            type="button"
                            onClick={() => toggleCompare(item.id)}
                            className={cn(
                              "h-8 px-2.5 rounded-full border text-[12px] inline-flex items-center gap-1 transition-colors",
                              inCompare
                                ? "bg-oxford text-paper-light border-oxford"
                                : "border-rule bg-paper-card text-ink-secondary hover:border-oxford hover:text-oxford"
                            )}
                            title="加入项目横评矩阵（最多 4 项）"
                          >
                            <Scale className="w-3.5 h-3.5" />
                            <span>{inCompare ? "已选" : "对比"}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>

      {evaluation.avoidList && evaluation.avoidList.length > 0 && (
        <div className="space-y-2.5 pt-2">
          <h3 className="text-[16px] font-bold text-ink flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-vermilion" />
            <span>暂时避开 / 冲突提示</span>
          </h3>
          <div className="space-y-2">
            {evaluation.avoidList.map((a) => (
              <div
                key={a.id}
                className="p-3.5 rounded-2xl bg-paper-well/60 border border-rule flex flex-wrap items-baseline justify-between gap-2 text-[13.5px]"
              >
                <div className="min-w-0">
                  <Link
                    href={`/programs/${encodeURIComponent(a.id)}`}
                    className="font-semibold text-ink hover:text-oxford"
                  >
                    {a.schoolName} · {a.name}
                  </Link>
                  <span className="text-ink-secondary ml-2">{a.reason}</span>
                </div>
                {a.sourceUrl && (
                  <a
                    href={a.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[12px] text-oxford hover:underline shrink-0"
                  >
                    核对来源
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {evaluation.unknownFeeCount > 0 && (
        <p className="text-[13px] text-ink-faint">
          注：另有 {evaluation.unknownFeeCount} 项「待核验 / 官方未公布」未被预算滑杆误杀，可点开世界地图或{" "}
          <Link href="/map" className="underline hover:text-oxford">
            全部项目表
          </Link>{" "}
          逐项核对。
        </p>
      )}

      {evaluation.unresolvedRisks && evaluation.unresolvedRisks.length > 0 && (
        <div className="p-4 rounded-2xl border border-dashed border-rule-strong bg-paper text-[13px] text-ink-secondary space-y-1 leading-relaxed">
          <div className="font-semibold text-ink">边界与风险声明</div>
          {evaluation.unresolvedRisks.map((r) => (
            <div key={r}>· {r}</div>
          ))}
        </div>
      )}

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
        <Link
          href="/profile"
          className="h-11 px-5 rounded-full border border-rule-strong text-[14.5px] text-ink-secondary hover:border-oxford hover:text-oxford inline-flex items-center gap-1.5"
        >
          <UserCheck className="w-4 h-4" />
          <span>去完善档案</span>
        </Link>
      </div>
    </motion.section>
  );
}

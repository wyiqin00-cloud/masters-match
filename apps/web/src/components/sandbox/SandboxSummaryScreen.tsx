"use client";

import React, { useLayoutEffect, useRef } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  CalendarClock,
  Globe,
  SlidersHorizontal,
} from "lucide-react";
import { FeeStatusBadge } from "@/components/FeeStatusBadge";
import type { SandboxEvaluation, SandboxState } from "@/lib/agent/sandbox-shared";
import { cn } from "@/lib/utils";
import { EASE, tierDotColor, type DrawerTab, type Screen } from "./shared";

interface SandboxSummaryScreenProps {
  evaluation: SandboxEvaluation;
  insightText: string;
  state: SandboxState;
  setScreen: (screen: Screen) => void;
  setMapFilteredOnly: (v: boolean) => void;
  openDrawer: (tab: DrawerTab) => void;
  removePick: (index: number) => void;
}

export function SandboxSummaryScreen({
  evaluation,
  insightText,
  state,
  setScreen: navigate,
  setMapFilteredOnly,
  openDrawer,
  removePick,
}: SandboxSummaryScreenProps) {
  const [limits, setLimits] = React.useState<Record<string, number>>(() => {
    try {
      if (typeof window !== "undefined" && location.hash.startsWith("#shortlist-")) {
        return JSON.parse(sessionStorage.getItem(location.hash) ?? "{}").limits ?? {};
      }
    } catch { /* Show the first page if the return state expired. */ }
    return {};
  });
  const setScreen = (screen: Screen) => {
    if (location.hash.startsWith("#shortlist-")) {
      history.replaceState(history.state, "", location.pathname + location.search);
    }
    navigate(screen);
  };
  const rememberRow = (id: string) => {
    const hash = "#shortlist-" + encodeURIComponent(id);
    try {
      sessionStorage.setItem(hash, JSON.stringify({ state, limits, scroll: window.scrollY }));
    } catch { /* The sandbox also persists its latest filters separately. */ }
    history.replaceState(history.state, "", hash);
  };
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (window.location.hash.startsWith("#shortlist-")) return;
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  const restored = useRef(false);
  useLayoutEffect(() => {
    if (restored.current || !location.hash.startsWith("#shortlist-")) return;
    const row = document.getElementById(location.hash.slice(1));
    if (!row) return;
    const frame = requestAnimationFrame(() => {
      restored.current = true;
      row.focus({ preventScroll: true });
      try {
        const saved = JSON.parse(sessionStorage.getItem(location.hash) ?? "{}");
        if (Number.isFinite(saved.scroll)) window.scrollTo({ top: saved.scroll, behavior: "instant" });
      } catch { /* Fall back to the selected row. */ }
      row.scrollIntoView({ block: "nearest", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [evaluation]);

  return (
    <motion.section
      key="summary"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.4, ease: EASE }}
      className="max-w-[920px] mx-auto px-6 py-8 sm:py-12 space-y-9"
    >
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

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-[600px]">
          <h2 ref={heading} tabIndex={-1} className="font-display text-[32px] sm:text-[36px] font-bold text-oxford leading-tight">
            你的初筛清单
          </h2>
          <p className="text-[15.5px] text-ink-secondary mt-2 leading-relaxed">
            {insightText}
          </p>
          {state.preferences.length >= 3 ? (
            <details className="mt-3 text-sm text-ink-secondary">
              <summary className="cursor-pointer text-oxford">
                回顾你的 {state.preferences.length} 次选择
              </summary>
              <p className="mt-2">选择过的项目会优先展示。可随时撤回，重新比较。</p>
              <ol className="divide-y divide-rule">
                {state.preferences.map((pick, index) => (
                  <li key={index} className="py-3">
                    <p className="font-medium text-ink">{pick.chosenLabel}</p>
                    <p>当时对比了 {pick.skippedLabel}</p>
                    <button className="mt-1 underline text-oxford" onClick={() => removePick(index)}>
                      撤回这次选择
                    </button>
                  </li>
                ))}
              </ol>
            </details>
          ) : state.preferences.length > 0 && (
            <button className="mt-2 underline text-sm text-oxford"
              onClick={() => removePick(state.preferences.length - 1)}>撤回上一次选择</button>
          )}
        </div>
      </div>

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
                {b.items.slice(0, limits[b.label] ?? 3).map((item) => (
                  <Link
                    key={item.id}
                    id={"shortlist-" + encodeURIComponent(item.id)}
                    onNavigate={() => rememberRow(item.id)}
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
                      {item.languageNote && (
                        <p className={cn("mt-1 text-sm", item.languageGap ? "text-status-fail" : "text-ink-secondary")}>
                          {item.languageNote}
                        </p>
                      )}
                    </div>
                    <div className="text-[13px] text-ink-muted shrink-0 tabular-nums flex items-center gap-2">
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
                    </div>
                  </Link>
                ))}
                {b.items.length > (limits[b.label] ?? 3) && (
                  <button type="button" className="py-3 text-sm text-oxford hover:underline"
                    onClick={() => setLimits((current) => ({
                      ...current, [b.label]: (current[b.label] ?? 3) + 20,
                    }))}>
                    继续查看{b.label}项目（还剩 {b.items.length - (limits[b.label] ?? 3)} 项）
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {evaluation.closedCount > 0 && (
        <p className="text-[13px] text-ink-faint">
          注：另有 {evaluation.closedCount} 项当届已截止，未计入当期可申请数与匹配分档，可在{" "}
          <Link href="/discover" className="underline hover:text-oxford">
            发现页
          </Link>{" "}
          的已折叠区作为往期参考。
        </p>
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
  );
}

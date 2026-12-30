"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Globe,
  SlidersHorizontal,
} from "lucide-react";
import { useApp } from "../AppContext";
import { FeeStatusBadge } from "@/components/FeeStatusBadge";
import {
  regionLabel,
  programKeyNote,
  type SandboxEvaluation,
  type SandboxProgramCard,
  type SandboxState,
} from "@/lib/agent/sandbox-shared";
import { cn, extractSourceUrls } from "@/lib/utils";
import {
  EASE,
  competitivenessColor,
  eligibilityBadgeClass,
  tierDotColor,
  type DrawerTab,
  type Screen,
} from "./shared";

interface SandboxSummaryScreenProps {
  evaluation: SandboxEvaluation;
  insightText: string;
  state: SandboxState;
  setScreen: (screen: Screen) => void;
  setMapFilteredOnly: (v: boolean) => void;
  openDrawer: (tab: DrawerTab) => void;
  removePick: (index: number) => void;
  changedFilters?: string[];
  previousMatchedCount?: number;
}

function SummaryProgramRow({
  item,
  rememberRow,
  state,
}: {
  item: SandboxProgramCard;
  rememberRow: (id: string) => void;
  state: SandboxState;
}) {
  const { compareIds, toggleCompare } = useApp();
  const note = programKeyNote(item, state);
  const href = `/programs/${encodeURIComponent(item.id)}`;
  return (
    <div className="py-3.5 px-2 -mx-2 rounded-xl hover:bg-paper-well/40 transition-colors">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <Link href={href} id={"shortlist-" + encodeURIComponent(item.id)} onNavigate={() => rememberRow(item.id)} className="min-w-0 group">
          <span className="font-semibold text-[16px] text-ink group-hover:text-oxford">
            {item.schoolName}
          </span>
          <span className="text-[14.5px] text-ink-secondary ml-2.5">
            {item.name}
          </span>
        </Link>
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
          <button onClick={() => toggleCompare(item.id)} aria-pressed={compareIds.includes(item.id)}
            aria-label={"对比 " + item.schoolName + " " + item.name} className="underline">
            {compareIds.includes(item.id) ? "已选" : "对比"}
          </button>
        </div>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
        <span
          className={cn(
            "px-1.5 py-0.5 rounded-full border font-mono",
            eligibilityBadgeClass(item.eligibility.status)
          )}
        >
          申请资格 {item.eligibility.status}
        </span>
        <span
          className={cn(
            "px-1.5 py-0.5 rounded-full border font-mono bg-paper border-rule",
            competitivenessColor(item.competitiveness)
          )}
        >
          背景竞争力 {item.competitiveness}
        </span>
        {item.eligibility.unmet.length > 0 && (
          <span className="text-status-fail">
            未满足：{item.eligibility.unmet.join("、")}
          </span>
        )}
        {item.eligibility.pending.length > 0 && (
          <span className="text-status-pending">
            待核验：{item.eligibility.pending.join("、")}
          </span>
        )}
      </div>

      <div className="mt-1.5 text-[12.5px]">
        <span
          className={cn(
            "font-medium",
            note.startsWith("雅思还差") ? "text-vermilion" : "text-ink-secondary"
          )}
        >
          {note}
        </span>
      </div>

      <details className="mt-1.5 text-[12.5px] text-ink-muted">
        <summary className="cursor-pointer select-none text-oxford/80 hover:text-oxford">
          依据
        </summary>
        <div className="mt-2 pl-2.5 border-l border-rule space-y-1 leading-relaxed">
          <div>分档：{item.tier}（按院校梯队、均分档、语言与标化政策综合初筛）</div>
          <div>
            排名：{item.qsRank} · 学制：{item.durationText}
          </div>
          <div>
            费用：{item.tuitionDisplay}
            {item.feeStatus && item.feeStatus !== "known" ? "（待核验）" : ""}
          </div>
          <div>截止状态：{item.deadlineStatus || "待核"}</div>
          <div>核验状态：{item.verificationStatus}</div>
          <div className="pt-1 flex flex-wrap gap-3">
            <Link href={href} onNavigate={() => rememberRow(item.id)} className="underline hover:text-oxford">
              完整项目详情
            </Link>
            {item.sourceUrl && (
              <a
                href={extractSourceUrls(item.sourceUrl)[0]}
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-oxford"
              >
                官方来源
              </a>
            )}
            {item.sourceUrl &&
              extractSourceUrls(item.sourceUrl)
                .slice(1)
                .map((url, idx) => (
                  <a
                    key={`${url}-${idx}`}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={url}
                    className="underline hover:text-oxford"
                  >
                    来源 {idx + 2}
                  </a>
                ))}
          </div>
        </div>
      </details>
    </div>
  );
}

export function SandboxSummaryScreen({
  evaluation,
  insightText,
  state,
  setScreen: navigate,
  setMapFilteredOnly,
  openDrawer,
  removePick,
  changedFilters = [],
  previousMatchedCount,
}: SandboxSummaryScreenProps) {
  const [showBudgetExits, setShowBudgetExits] = useState(false);
  const [activeGapId, setActiveGapId] = useState<string | null>(null);

  const activeGap = evaluation.hardGaps.find((g) => g.id === activeGapId) ?? null;
  const delta =
    previousMatchedCount === undefined
      ? 0
      : evaluation.matchedCount - previousMatchedCount;
  const budgetLabel =
    state.budgetWan >= 999
      ? "预算不限"
      : `预算 ${state.budgetWan} 万${state.includeLiving ? "（含生活费）" : "（仅学费）"}`;
  const conditions = [
    state.customSchool || (state.school === "未知" ? "学校待填" : state.school),
    state.gpaBand === "未知" ? "成绩待填" : "均分 " + state.gpaBand,
    budgetLabel,
    state.rankingFloor >= 999 ? "排名不限" : `QS 前 ${state.rankingFloor}`,
    regionLabel(state),
    state.discipline === "全部" ? "全部专业" : state.discipline,
    `语言 ${state.language}`,
  ];
  const canShowBudgetExits = evaluation.budgetExits.length > 0;
  const setScreen = (screen: Screen) => {
    if (location.hash.startsWith("#shortlist-")) {
      history.replaceState(history.state, "", location.pathname + location.search);
    }
    navigate(screen);
  };
  const { account } = useApp();
  const rememberRow = (id: string) => {
    const hash = "#shortlist-" + encodeURIComponent(id);
    try {
      if (!account) sessionStorage.setItem(hash, JSON.stringify({ state, limits, scroll: window.scrollY }));
    } catch { /* The sandbox also persists its latest filters separately. */ }
    history.replaceState(history.state, "", hash);
  };
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (window.location.hash.startsWith("#shortlist-")) return;
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  const [limits, setLimits] = React.useState<Record<string, number>>({});
  useLayoutEffect(() => {
    if (!location.hash.startsWith("#shortlist-")) return;
    try {
      const saved = account ? {} : JSON.parse(sessionStorage.getItem(location.hash) ?? "{}");
      if (saved.limits && typeof saved.limits === "object") setLimits(saved.limits);
    } catch { /* Start with the first page. */ }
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
        const saved = account ? {} : JSON.parse(sessionStorage.getItem(location.hash) ?? "{}");
        if (Number.isFinite(saved.scroll)) window.scrollTo({ top: saved.scroll, behavior: "instant" });
      } catch { /* Fall back to the selected row. */ }
      row.scrollIntoView({ block: "nearest", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [evaluation, limits]);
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
            {state.gpaBand === "未知" || state.school === "未知" ? "项目浏览清单（背景待补，分档仅供参考）" : "你的初筛清单"}
          </h2>
          <p className="text-[15.5px] text-ink-secondary mt-2 leading-relaxed">
            {insightText}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
            <span className="text-ink-muted">当前条件</span>
            {conditions.map((label) => (
              <button
                key={label}
                onClick={() => setScreen("levers")}
                className="px-2.5 py-1 rounded-full border border-rule bg-paper-card text-ink-secondary hover:border-oxford hover:text-oxford transition-colors"
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[13.5px]">
            {delta !== 0 && (
              <span className="text-ink-secondary">
                {changedFilters.length ? "调整" + changedFilters.join("、") + "后，" : ""}
                这次{delta < 0 ? "少" : "多"}了 {Math.abs(delta)} 项
              </span>
            )}
            {evaluation.overBudgetCount > 0 && canShowBudgetExits ? (
              <button
                aria-expanded={showBudgetExits}
                onClick={() => setShowBudgetExits((v) => !v)}
                className="inline-flex items-center gap-1 text-oxford hover:underline"
              >
                <span>当前超预算 {evaluation.overBudgetCount} 项（单独统计）</span>
                {showBudgetExits ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
            ) : null}
            <span className="text-[12.5px] text-ink-faint">
              分档仅按当前条件初筛，不预测录取率。
            </span>
          </div>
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

      {showBudgetExits && canShowBudgetExits && (
        <div className="rounded-2xl border border-rule bg-paper-card p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-[14.5px] font-semibold text-ink">
                预算挡住的 {evaluation.budgetExits.length} 项
              </div>
              <p className="text-[12.5px] text-ink-muted mt-0.5">
                当前{state.budgetWan >= 999 ? "未设预算上限" : `预算 ${state.budgetWan} 万${state.includeLiving ? "（含生活费）" : "（仅学费）"}`}，按超出金额从小到大列出。
              </p>
            </div>
            <button
              onClick={() => setScreen("levers")}
              className="text-[13px] text-oxford underline underline-offset-4"
            >
              回去调预算
            </button>
          </div>
          <ul className="divide-y divide-rule/70 border-t border-rule/70">
            {evaluation.budgetExits.map((exit) => (
              <li
                key={exit.id}
                className="py-2.5 flex flex-wrap items-baseline justify-between gap-2"
              >
                <Link
                  href={`/programs/${encodeURIComponent(exit.id)}`}
                  className="text-[14px] text-ink hover:text-oxford"
                >
                  <span className="font-medium">{exit.schoolName}</span>
                  <span className="ml-2 text-ink-secondary">{exit.name}</span>
                </Link>
                <span className="text-[12.5px] text-ink-muted tabular-nums">
                  预估 {exit.costWan} 万 · 超出 {exit.overByWan} 万
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {evaluation.hardGaps.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 py-4 border-y border-rule/80 text-[14px]">
            <span className="text-ink-muted text-[13px]">眼下最紧：</span>
            {evaluation.hardGaps.map((g) => {
              const active = activeGapId === g.id;
              return (
                <button
                  key={g.id}
                  aria-expanded={active}
                  onClick={() => setActiveGapId(active ? null : g.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2 py-1 -my-1 transition-colors",
                    active
                      ? "bg-paper-well text-oxford"
                      : "text-ink hover:bg-paper-well/60"
                  )}
                >
                  <span
                    className={cn(
                      "w-1.5 h-1.5 rounded-full",
                      g.severity === "high" ? "bg-vermilion" : "bg-brass"
                    )}
                  />
                  <span className="font-medium">{g.label}</span>
                  {active ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-ink-faint" />
                  )}
                </button>
              );
            })}
          </div>
          {activeGap && (
            <div className="rounded-2xl border border-rule bg-paper-card p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-[15px] text-ink">
                    {activeGap.label}
                  </div>
                  <p className="text-[13px] text-ink-secondary mt-1 leading-relaxed">
                    {activeGap.detail}
                  </p>
                </div>
                <button
                  onClick={() => setActiveGapId(null)}
                  className="text-[12.5px] text-ink-muted hover:text-oxford"
                >
                  收起
                </button>
              </div>
              {activeGap.items && activeGap.items.length > 0 ? (
                <ul className="divide-y divide-rule/70 border-t border-rule/70">
                  {activeGap.items.map((item) => (
                    <li
                      key={item.id}
                      className="py-2.5 flex flex-wrap items-baseline justify-between gap-2"
                    >
                      <Link
                        href={`/programs/${encodeURIComponent(item.id)}`}
                        className="text-[14px] text-ink hover:text-oxford"
                      >
                        <span className="font-medium">{item.schoolName}</span>
                        <span className="ml-2 text-ink-secondary">{item.name}</span>
                      </Link>
                      <span className="text-[12.5px] text-vermilion tabular-nums">
                        {item.note}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-ink-muted">
                  这一项与你的背景或时间安排相关，可以回沙盘调整条件，或继续和狮顾问聊。
                </p>
              )}
            </div>
          )}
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
                项
              </span>
            </div>
            {b.items.length === 0 ? (
              <div className="text-[14px] text-ink-faint">
                当前条件暂无这一档，可回沙盘放宽一档。
              </div>
            ) : (
              <div className="divide-y divide-rule/70 border-t border-rule/70">
                {b.items.slice(0, limits[b.label] ?? 3).map((item) => (
                  <SummaryProgramRow rememberRow={rememberRow} key={item.id} item={item} state={state} />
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
          注：另有 {evaluation.unknownFeeCount} 项费用待核验，未计入预算筛选，可点开世界地图或{" "}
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

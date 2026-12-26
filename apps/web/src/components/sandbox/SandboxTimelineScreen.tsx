"use client";

import React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { AlertTriangle, ArrowLeft, CalendarClock, X } from "lucide-react";
import {
  TIMELINE_SLOTS,
  TIMELINE_TASKS,
  type SandboxProgramCard,
  type TimelineConflict,
} from "@/lib/agent/sandbox-shared";
import { cn } from "@/lib/utils";
import { EASE, tierDotColor, type Screen } from "./shared";

interface SandboxTimelineScreenProps {
  activeTaskId: string;
  setActiveTaskId: (id: string) => void;
  timelinePlacement: Record<string, string>;
  setTimelinePlacement: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  timelineConflicts: TimelineConflict[];
  recommendedPrograms?: SandboxProgramCard[];
  setScreen: (screen: Screen) => void;
}

export function SandboxTimelineScreen({
  activeTaskId,
  setActiveTaskId,
  timelinePlacement,
  setTimelinePlacement,
  timelineConflicts,
  recommendedPrograms = [],
  setScreen,
}: SandboxTimelineScreenProps) {
  const removePlacement = (taskId: string) => {
    setTimelinePlacement((prev) => {
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
  };

  return (
    <motion.section
      key="timeline"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.35, ease: EASE }}
      className="max-w-[920px] mx-auto px-5 sm:px-6 py-8 sm:py-12 space-y-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-rule/80 text-[13.5px] text-ink-muted">
        <button
          onClick={() => setScreen("summary")}
          className="hover:text-oxford inline-flex items-center gap-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>返回结论</span>
        </button>
        <span>点击任务再点时段放入 · 点标签上的 × 可移出</span>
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
            <div
              key={slot.id}
              role="button"
              tabIndex={0}
              onClick={() =>
                setTimelinePlacement((prev) => ({ ...prev, [activeTaskId]: slot.id }))
              }
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setTimelinePlacement((prev) => ({ ...prev, [activeTaskId]: slot.id }));
                }
              }}
              aria-label={`把当前选中任务放入${slot.label}`}
              className="text-left p-4 rounded-2xl border border-dashed border-rule-strong hover:border-oxford focus:outline-none focus:border-oxford min-h-[124px] flex flex-col gap-2.5 transition-colors bg-paper-card/60 cursor-pointer"
            >
              <div className="text-[13px] font-bold text-oxford">{slot.label}</div>
              <div className="flex flex-wrap gap-1.5">
                {items.length === 0 ? (
                  <span className="text-[12px] text-ink-faint">点此放入</span>
                ) : (
                  items.map((it) => (
                    <span
                      key={it.id}
                      className="pl-2.5 pr-1 py-0.5 rounded-full bg-paper-card border border-rule text-[12px] text-ink inline-flex items-center gap-1"
                    >
                      <span>{it.label}</span>
                      <button
                        type="button"
                        onKeyDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          removePlacement(it.id);
                        }}
                        className="w-4 h-4 rounded-full text-ink-faint hover:text-vermilion hover:bg-vermilion-soft inline-flex items-center justify-center"
                        aria-label={`从${slot.short}移出${it.label}`}
                        title="移出该时间段"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>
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

      {recommendedPrograms.length > 0 && (
        <div className="pt-5 border-t border-rule/80 space-y-3">
          <div className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <CalendarClock className="w-4 h-4 text-oxford" />
            <span>已选清单项目的真实截止状态参考</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {recommendedPrograms.slice(0, 9).map((p) => (
              <Link
                key={p.id}
                href={`/programs/${encodeURIComponent(p.id)}`}
                className="p-3 rounded-xl bg-paper-card border border-rule hover:border-oxford transition-colors space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className={cn("font-semibold", tierDotColor(p.tier))}>
                    {p.tier}
                  </span>
                  <span className="text-ink-muted tabular-nums">
                    {p.deadlineStatus || "截止待核"}
                  </span>
                </div>
                <div className="text-[13px] font-medium text-ink truncate">
                  {p.schoolName}
                </div>
                <div className="text-[12px] text-ink-secondary truncate">
                  {p.name}
                </div>
              </Link>
            ))}
          </div>
          <p className="text-[12px] text-ink-faint">
            提示：具体轮次与滚动开放日期请点进项目详情或官网原页二次确认。
          </p>
        </div>
      )}
    </motion.section>
  );
}

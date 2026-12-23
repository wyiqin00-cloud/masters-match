"use client";

import React from "react";
import { motion } from "framer-motion";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import {
  TIMELINE_SLOTS,
  TIMELINE_TASKS,
  type TimelineConflict,
} from "@/lib/agent/sandbox-shared";
import { cn } from "@/lib/utils";
import { EASE, type Screen } from "./shared";

interface SandboxTimelineScreenProps {
  activeTaskId: string;
  setActiveTaskId: (id: string) => void;
  timelinePlacement: Record<string, string>;
  setTimelinePlacement: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  timelineConflicts: TimelineConflict[];
  setScreen: (screen: Screen) => void;
}

export function SandboxTimelineScreen({
  activeTaskId,
  setActiveTaskId,
  timelinePlacement,
  setTimelinePlacement,
  timelineConflicts,
  setScreen,
}: SandboxTimelineScreenProps) {
  return (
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
  );
}

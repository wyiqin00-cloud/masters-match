"use client";

import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Sparkles } from "lucide-react";
import type { PersonaSnapshot } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

interface Props {
  persona: PersonaSnapshot;
  onOpenResults: () => void;
  hasResults: boolean;
  soundOn?: boolean;
}

const AXES_META: {
  key: keyof PersonaSnapshot["axes"];
  left: string;
  right: string;
}[] = [
  { key: "strategy", left: "稳妥", right: "敢冲" },
  { key: "focus", left: "专业", right: "校名" },
  { key: "city", left: "小镇", right: "都市" },
  { key: "pace", left: "早规划", right: "当届冲" },
];

export function PersonaCard({
  persona,
  onOpenResults,
  hasResults,
  soundOn = false,
}: Props) {
  const prevTitleRef = useRef(persona.title);

  // Gentle optional chime when persona title evolves
  useEffect(() => {
    if (!soundOn || prevTitleRef.current === persona.title) {
      prevTitleRef.current = persona.title;
      return;
    }
    prevTitleRef.current = persona.title;
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.04, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.24);
    } catch {
      // audio blocked or unavailable
    }
  }, [persona.title, soundOn]);

  return (
    <motion.div
      layout
      className="relative stamp-frame p-5 bg-paper-card/95 backdrop-blur-sm space-y-4 overflow-hidden"
    >
      {/* Animated Vermilion "已定型" Seal Stamp */}
      <AnimatePresence>
        {persona.stamped && (
          <motion.div
            initial={{ scale: 1.8, opacity: 0, rotate: -22 }}
            animate={{ scale: 1, opacity: 0.92, rotate: -10 }}
            exit={{ opacity: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 18 }}
            className="pointer-events-none absolute top-3.5 right-3.5 px-2 py-0.5 rounded-[4px] border-2 border-vermilion text-vermilion font-display text-[11px] font-bold tracking-[0.14em]"
          >
            已定型
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header: Mascot + Code */}
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl overflow-hidden bg-paper-light border border-rule shrink-0">
          <img
            src="/images/lingnan-lion.jpg"
            alt="小狮子"
            className="w-[120%] h-[120%] object-cover object-center mix-blend-multiply"
            style={{ filter: "brightness(1.06) contrast(1.05)" }}
          />
        </div>
        <div className="min-w-0">
          <div className="text-[11px] tracking-[0.16em] text-ink-muted uppercase">
            申研原型 · 2027
          </div>
          <motion.div
            key={persona.code}
            initial={{ opacity: 0.4, y: -3 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-[15px] font-bold tracking-[0.18em] text-vermilion tabular-nums mt-0.5"
          >
            {persona.code}
          </motion.div>
        </div>
      </div>

      {/* Evolving Short Punchy Prototype Title */}
      <div className="pt-1 pb-2 border-b border-dashed border-rule-strong">
        <AnimatePresence mode="wait">
          <motion.div
            key={persona.title}
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 320, damping: 24 }}
            className="font-display text-[28px] font-bold text-oxford leading-tight"
          >
            {persona.title}
          </motion.div>
        </AnimatePresence>

        <AnimatePresence mode="wait">
          <motion.p
            key={persona.roast}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="mt-2 text-[13.5px] text-ink-secondary leading-[1.65]"
          >
            {persona.roast}
          </motion.p>
        </AnimatePresence>
      </div>

      {/* 4 Animated MBTI-Style Spectrum Sliders */}
      <div className="space-y-2.5">
        {AXES_META.map((axis) => {
          const val = persona.axes[axis.key];
          const unlocked = val !== null;
          return (
            <div key={axis.key} className="space-y-1">
              <div className="flex items-center justify-between text-[12px]">
                <span
                  className={cn(
                    unlocked && (val ?? 50) < 50
                      ? "text-oxford font-semibold"
                      : "text-ink-muted"
                  )}
                >
                  {axis.left}
                </span>
                <span
                  className={cn(
                    unlocked && (val ?? 50) >= 50
                      ? "text-vermilion font-semibold"
                      : "text-ink-muted"
                  )}
                >
                  {axis.right}
                </span>
              </div>
              <div className="relative h-2 rounded-full bg-paper-well overflow-visible">
                {unlocked ? (
                  <>
                    <motion.div
                      animate={{ width: `${val}%` }}
                      transition={{ type: "spring", stiffness: 220, damping: 24 }}
                      className={cn(
                        "h-full rounded-full",
                        (val ?? 50) >= 50 ? "bg-vermilion/55" : "bg-oxford/55"
                      )}
                    />
                    <motion.span
                      animate={{ left: `${val}%` }}
                      transition={{ type: "spring", stiffness: 220, damping: 22 }}
                      className={cn(
                        "absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-paper-card shadow-sm",
                        (val ?? 50) >= 50 ? "bg-vermilion" : "bg-oxford"
                      )}
                    />
                  </>
                ) : (
                  <div className="h-full w-full border border-dashed border-rule-strong rounded-full" />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Stamp Tags */}
      {persona.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {persona.tags.map((tag) => (
            <motion.span
              key={tag}
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 360, damping: 20 }}
              className="px-2.5 py-0.5 rounded-full bg-paper-well text-[12px] text-ink-secondary font-medium"
            >
              #{tag}
            </motion.span>
          ))}
        </div>
      )}

      {/* Live Database Pool Counter */}
      <div className="pt-3 border-t border-rule flex items-center justify-between text-[12.5px]">
        <span className="text-ink-muted">当前匹配池</span>
        <motion.span
          key={persona.poolCount}
          initial={{ scale: 1.15, color: "#C93B3B" }}
          animate={{ scale: 1, color: "#134957" }}
          transition={{ duration: 0.35 }}
          className="font-bold tabular-nums text-[15px]"
        >
          {persona.poolCount.toLocaleString()}
          <span className="text-[11.5px] font-normal text-ink-muted ml-1">
            / {persona.totalPool}
          </span>
        </motion.span>
      </div>

      {persona.unknownFeeCount != null && (
        <div className="text-[12px] text-ink-muted">
          另有费用待核 {persona.unknownFeeCount} 项、超预算 {persona.overBudgetCount ?? 0} 项，未计入匹配池。
        </div>
      )}
      {persona.topCities.length > 0 && (
        <div className="text-[12px] text-ink-muted truncate">
          高频国家：{persona.topCities.join(" · ")}
        </div>
      )}

      <button
        onClick={onOpenResults}
        className="w-full h-10 rounded-full bg-oxford text-paper-light text-[13.5px] font-medium hover:bg-oxford-hover transition-colors flex items-center justify-center gap-1.5"
      >
        <Sparkles className="w-3.5 h-3.5" />
        <span>{hasResults ? "看冲稳保与诊断" : "提前出结果"}</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </button>
    </motion.div>
  );
}

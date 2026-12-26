"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { markRevealed } from "@/lib/opening";
import statsData from "@/data/canonical/stats.json";

const SCHOOL_COUNT = statsData.schoolCount;
const PROGRAM_COUNT_LABEL = statsData.programCount.toLocaleString("en-US");
const SOURCE_COUNT_LABEL = statsData.sourceCount.toLocaleString("en-US");

/**
 * 「扉页」开场幕布 —— 牛皮纸专志的 Frontispiece：
 *
 *   纸面铺满 → 寻津两字自幕后升起 → 金线抽出 → 标语逐字渐显
 *   → 岭南小狮朱印「啪」地盖下（纸面轻震 + 墨晕）
 *   → 计数 0→146 → 整页向上掀起，首页狮子同时走入，无缝交接
 *
 * 一次会话只播一遍（sessionStorage），`?intro=1` 强制重播，`?intro=0` 关闭，
 * prefers-reduced-motion 自动跳过；全程只用 transform / opacity（GPU 渲染）。
 */

const EASE = [0.22, 1, 0.36, 1] as const;
const LIFT_EASE = [0.76, 0, 0.24, 1] as const;
const STAMP_EASE = [0.34, 1.4, 0.64, 1] as const;

// 盖章在 ~2.3s 落定。留一口呼吸再翻页——签名时刻站得住，翻页才像"从容"而不是"赶场"。
const LIFT_AT = 2.85; // 幕布掀起的时刻（秒）
const STORAGE_KEY = "xunjin:opened";

type Phase = "cover" | "lift" | "done";

function shouldPlay(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return false;
  }
  const forced = new URLSearchParams(window.location.search).get("intro");
  if (forced === "1") return true;
  if (forced === "0") return false;
  try {
    return !sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return false;
  }
}

function rememberOpening() {
  try {
    sessionStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // Storage can be blocked or full. Always let the visitor through.
  }
}

/** 0 → 实际院校数 的档案计数器 */
function Counter() {
  const value = useMotionValue(0);
  const rounded = useTransform(value, (v: number) => Math.round(v));

  useEffect(() => {
    const controls = animate(value, SCHOOL_COUNT, {
      duration: 1.0,
      delay: 1.05,
      ease: EASE,
    });
    return () => controls.stop();
  }, [value]);

  return (
    <motion.span className="inline-block w-[3ch] text-center tabular-nums">
      {rounded}
    </motion.span>
  );
}

export function OpeningCurtain() {
  // 服务端看不到 sessionStorage，只能永远渲染「封面」，所以浏览器端水合时也必须从 cover 起步——
  // 两边不一致时，React 不会删掉服务端那张封面：二次访问 / ?intro=0 会留下一整页白纸。
  // 是否真要播，改为水合完成后立刻判定（在浏览器端第一帧绘制之前），回访者不会看到闪一下。
  const [phase, setPhase] = useState<Phase>("cover");

  const skipCurtain = useCallback(() => {
    rememberOpening();
    document.body.style.overflow = "";
    markRevealed(false);
    setPhase("done");
  }, []);

  useLayoutEffect(() => {
    if (!shouldPlay()) setPhase("done");
  }, []);

  useEffect(() => {
    if (phase !== "cover") {
      // 已看过（或无动画偏好）：立刻放行首页，播「独立完整」入场
      markRevealed(false);
      return;
    }
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => {
      rememberOpening();
      markRevealed(true); // 掀起的瞬间，首页播「衔接版」入场
      setPhase("lift");
    }, LIFT_AT * 1000);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") {
        skipCurtain();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [phase, skipCurtain]);

  if (phase === "done") return null;
  const lifting = phase === "lift";

  return (
    <motion.div
      id="opening-curtain"
      className="fixed inset-0 z-[200] overflow-hidden paper-cover select-none"
      initial={{ y: 0 }}
      animate={{ y: lifting ? "-100%" : 0 }}
      transition={{ duration: 0.95, ease: LIFT_EASE }}
      onAnimationComplete={() => {
        if (lifting) setPhase("done");
      }}
      style={{
        boxShadow: "0 30px 70px -20px rgba(23, 50, 59, 0.5)",
        borderBottom: "2px solid rgba(23, 50, 59, 0.22)",
      }}
    >
      {/* 纸边：掀起侧的一道渐变阴影，让"翻页"的物理边界读得出来 */}
      <div
        className="absolute bottom-0 inset-x-0 h-14 pointer-events-none"
        style={{
          background:
            "linear-gradient(to top, rgba(23, 50, 59, 0.16), rgba(23, 50, 59, 0.05) 55%, transparent)",
        }}
      />
      {/* 掀起时纸面微微背光压暗——一点深度，让"翻页"这个动作读得出来 */}
      {/* 掀起时纸面微微背光压暗——一点深度，让"翻页"这个动作读得出来 */}
      <motion.div
        className="absolute inset-0 bg-ink pointer-events-none"
        initial={{ opacity: 0 }}
        animate={{ opacity: lifting ? 0.05 : 0 }}
        transition={{ duration: 0.8, ease: "easeOut" }}
      />
      <motion.div
        className="relative h-full w-full"
        animate={lifting ? { opacity: 0, y: -28 } : { opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: EASE }}
      >
        {/* 页眉 · 专志版记 */}
        <motion.div
          className="absolute top-0 inset-x-0 px-6 sm:px-10 pt-6 sm:pt-8 flex items-center justify-between text-[9px] sm:text-[10px] tracking-[0.28em] text-ink-secondary uppercase"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6, delay: 0.15 }}
        >
          <span>Ed. 2027 / 28</span>
          <span className="hidden sm:inline">
            Global Graduate Admissions Monograph
          </span>
        </motion.div>

        {/* 版心 · 盖章时纸面轻震 */}
        <motion.div
          className="absolute inset-0 flex flex-col items-center justify-center px-6 pt-6 sm:pt-10"
          animate={{ y: [0, 0, 3, 0] }}
          transition={{ duration: 0.22, delay: 1.9, ease: "easeOut" }}
        >
          {/* 寻津 · 逐字自幕后升起 */}
          <h1 className="font-display text-6xl sm:text-8xl font-bold tracking-[0.12em] text-oxford leading-none flex items-baseline justify-center">
            {["寻", "津"].map((ch, i) => (
              <span
                key={ch}
                className="inline-block overflow-hidden pb-2 -mb-2"
              >
                <motion.span
                  className="inline-block"
                  initial={{ y: "112%" }}
                  animate={{ y: "0%" }}
                  transition={{
                    duration: 0.85,
                    delay: 0.35 + i * 0.12,
                    ease: EASE,
                  }}
                >
                  {ch}
                </motion.span>
              </span>
            ))}
          </h1>

          {/* 金线自中心抽出 */}
          <motion.div
            className="mt-5 h-px w-40 sm:w-48 bg-brass/50 origin-center"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.7, delay: 0.85, ease: EASE }}
          />

          {/* 标语 · 逐字渐显，右侧落款朱印 */}
          <div className="mt-5 relative inline-block">
            <p className="text-[14px] sm:text-[15px] text-ink-secondary tracking-[0.42em] whitespace-nowrap">
              {"往来东西，知所去向".split("").map((ch, i) => (
                <motion.span
                  key={i}
                  className="inline-block"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.4,
                    delay: 1.0 + i * 0.045,
                    ease: EASE,
                  }}
                >
                  {ch}
                </motion.span>
              ))}
            </p>

            {/* 岭南小狮 · 朱印盖下 */}
            <motion.div
              className="absolute -top-5 -right-11 sm:-right-14"
              initial={{ scale: 2.3, opacity: 0, rotate: -16 }}
              animate={{ scale: 1, opacity: 1, rotate: -6 }}
              transition={{ duration: 0.42, delay: 1.85, ease: STAMP_EASE }}
            >
              <motion.div
                className="absolute -inset-[7px] rounded-full border border-vermilion/50 pointer-events-none"
                initial={{ scale: 0.55, opacity: 0 }}
                animate={{ scale: 1.9, opacity: [0, 0.7, 0] }}
                transition={{ duration: 0.6, delay: 1.95, ease: "easeOut" }}
              />
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full overflow-hidden bg-vermilion-soft border-[1.5px] border-vermilion/70 shadow-paper">
                <img
                  src="/images/lingnan-lion.jpg"
                  alt="岭南红灰小狮印章"
                  className="w-[118%] h-[118%] object-cover object-center mix-blend-multiply"
                  style={{ filter: "brightness(1.06) contrast(1.05)" }}
                />
              </div>
            </motion.div>
          </div>
        </motion.div>

        {/* 页脚 · 档案计数 */}
        <motion.div
          className="absolute inset-x-0 bottom-7 sm:bottom-9 flex flex-col items-center gap-2"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.95 }}
        >
          <div className="font-display text-3xl sm:text-4xl font-bold text-ink leading-none">
            <Counter />
            <span className="ml-2 text-base sm:text-lg text-ink-secondary font-medium">
              所院校
            </span>
          </div>
          <div className="text-[10px] sm:text-[11px] tracking-[0.3em] text-ink-muted">
            {PROGRAM_COUNT_LABEL} 硕博路径 · {SOURCE_COUNT_LABEL} 官方信源
          </div>
        </motion.div>

        {/* 点击跳过按钮（随时可直接进入首页） */}
        <button
          type="button"
          onClick={skipCurtain}
          className="absolute bottom-6 right-5 sm:bottom-8 sm:right-8 z-10 h-8 px-3.5 rounded-full border border-rule-strong bg-paper-card/85 backdrop-blur-sm text-[12px] text-ink-secondary hover:text-oxford hover:border-oxford transition-colors"
          aria-label="跳过开场动画"
        >
          跳过
        </button>
      </motion.div>
    </motion.div>
  );
}

"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useMotionValue, useSpring, useTransform } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  ArrowDown,
  ArrowUp,
  Compass,
  FileText,
  Sparkles,
  ShieldCheck,
  SlidersHorizontal,
  Building2,
  CheckCircle2,
  GraduationCap,
  Layers,
  Upload,
  Globe2,
  LayoutGrid,
} from "lucide-react";
import { useApp } from "./AppContext";
import { WorldAtlas } from "./WorldAtlas";
import type { AtlasSchoolItem } from "@/lib/geo";
import { countProfileFilled, createDemoLingnanProfile } from "@/lib/client-profile";
import type { DatasetStats } from "@/lib/types";
import { cn } from "@/lib/utils";

type Direction = "center" | "left" | "right" | "down";

export interface FeaturedSchool {
  id: string;
  nameEn: string;
  nameZh: string;
  region: string;
  country: string;
  qs2027: string;
  programCount: number;
  caseCount: number;
  ruleCount: number;
}

interface Props {
  stats: DatasetStats;
  featuredSchools: FeaturedSchool[];
  allSchools: AtlasSchoolItem[];
}

const SPRING = {
  type: "spring" as const,
  stiffness: 260,
  damping: 29,
  mass: 0.9,
};

export function SpatialHome({ stats, featuredSchools, allSchools }: Props) {
  const { profile, setProfile, hasSavedProfile } = useApp();
  const [view, setView] = useState<Direction>("center");
  const [regionFilter, setRegionFilter] = useState<string>("全部");
  const [rightMode, setRightMode] = useState<"map" | "cards">("map");
  const wheelLockRef = useRef(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  // Smooth cursor parallax for the center spatial stage
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const smx = useSpring(mx, { stiffness: 110, damping: 22 });
  const smy = useSpring(my, { stiffness: 110, damping: 22 });
  const orb1X = useTransform(smx, [-0.5, 0.5], [-26, 26]);
  const orb1Y = useTransform(smy, [-0.5, 0.5], [-18, 18]);
  const orb2X = useTransform(smx, [-0.5, 0.5], [22, -22]);
  const orb2Y = useTransform(smy, [-0.5, 0.5], [16, -16]);
  const chipsX = useTransform(smx, [-0.5, 0.5], [-12, 12]);
  const chipsY = useTransform(smy, [-0.5, 0.5], [-10, 10]);

  const navigate = useCallback((next: Direction) => {
    setView(next);
  }, []);

  // Keyboard arrow navigation (super intuitive!)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.metaKey ||
        e.ctrlKey
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setView((v) => (v === "right" ? "center" : v === "center" ? "left" : v));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setView((v) => (v === "left" ? "center" : v === "center" ? "right" : v));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setView((v) => (v === "center" ? "down" : v));
      } else if (e.key === "ArrowUp" || e.key === "Escape") {
        setView("center");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Smooth trackpad / mouse-wheel directional transitions
  const onWheel = (e: React.WheelEvent) => {
    const now = Date.now();
    if (now - wheelLockRef.current < 580) return;
    const ax = Math.abs(e.deltaX);
    const ay = Math.abs(e.deltaY);
    if (ax < 32 && ay < 32) return;

    if (ax > ay) {
      if (e.deltaX > 32) {
        setView((v) => (v === "left" ? "center" : v === "center" ? "right" : v));
        wheelLockRef.current = now;
      } else if (e.deltaX < -32) {
        setView((v) => (v === "right" ? "center" : v === "center" ? "left" : v));
        wheelLockRef.current = now;
      }
    } else {
      if (e.deltaY > 36 && view === "center") {
        setView("down");
        wheelLockRef.current = now;
      } else if (e.deltaY < -36 && view === "down") {
        setView("center");
        wheelLockRef.current = now;
      }
    }
  };

  // Touch swipe support
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) < 50 && Math.abs(dy) < 50) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx > 0) {
        setView((v) => (v === "right" ? "center" : v === "center" ? "left" : v));
      } else {
        setView((v) => (v === "left" ? "center" : v === "center" ? "right" : v));
      }
    } else if (dy < 0 && view === "center") {
      setView("down");
    } else if (dy > 0 && view === "down") {
      setView("center");
    }
  };

  const onMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - rect.left) / rect.width - 0.5);
    my.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  const { filled, total } = countProfileFilled(hasSavedProfile ? profile : null);

  const visibleSchools = useMemo(
    () =>
      featuredSchools
        .filter((s) => regionFilter === "全部" || s.region === regionFilter)
        .slice(0, 8),
    [featuredSchools, regionFilter]
  );

  const stageVariants = {
    center: { x: 0, y: 0, scale: 1, opacity: 1 },
    left: { x: "85%", y: 0, scale: 0.94, opacity: 0 },
    right: { x: "-85%", y: 0, scale: 0.94, opacity: 0 },
    down: { x: 0, y: "-85%", scale: 0.94, opacity: 0 },
  };

  return (
    <div
      className="relative h-[calc(100vh-64px)] w-full overflow-hidden select-none"
      onWheel={onWheel}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onMouseMove={onMouseMove}
    >
      {/* Ambient silk-paper floating orbs */}
      <motion.div
        style={{ x: orb1X, y: orb1Y }}
        className="pointer-events-none fixed top-[8%] left-[10%] w-[380px] h-[380px] rounded-full bg-gradient-to-br from-[#DCE7F7]/65 via-[#EAEFF7]/40 to-transparent blur-3xl animate-float-slow"
      />
      <motion.div
        style={{ x: orb2X, y: orb2Y }}
        className="pointer-events-none fixed bottom-[8%] right-[8%] w-[420px] h-[420px] rounded-full bg-gradient-to-tr from-[#F7E6CA]/60 via-[#F9EFE0]/40 to-transparent blur-3xl animate-float-slow"
      />

      {/* ─────────────────────────────────────────────────────── */}
      {/* CENTER STAGE · 寻津中庭                                 */}
      {/* ─────────────────────────────────────────────────────── */}
      <AnimatePresence mode="sync" custom={view}>
        {view === "center" && (
          <motion.section
            key="center"
            custom={view}
            variants={{
              enter: { opacity: 0, scale: 0.95, x: 0, y: 0 },
              active: { opacity: 1, scale: 1, x: 0, y: 0 },
              exit: (dir: Direction) =>
                stageVariants[dir] ?? { opacity: 0, scale: 0.94, x: 0, y: 0 },
            }}
            initial="enter"
            animate="active"
            exit="exit"
            transition={SPRING}
            className="absolute inset-0 flex flex-col items-center justify-center px-6 pb-20"
          >
            {/* Subtle floating satellite badges (depth + international vibe) */}
            <motion.div
              style={{ x: chipsX, y: chipsY }}
              className="pointer-events-none hidden lg:block absolute inset-0 max-w-[1280px] mx-auto"
            >
              <FloatingChip className="top-[18%] left-[8%]" delay={0}>
                <span className="w-2 h-2 rounded-full bg-oxford" />
                LSE · Finance & Risk
              </FloatingChip>
              <FloatingChip className="top-[24%] right-[9%]" delay={0.8}>
                <span className="w-2 h-2 rounded-full bg-brass" />
                Oxford · MFE
              </FloatingChip>
              <FloatingChip className="bottom-[28%] left-[11%]" delay={1.4}>
                <span className="w-2 h-2 rounded-full bg-status-pass" />
                MIT · MFin
              </FloatingChip>
              <FloatingChip className="bottom-[24%] right-[11%]" delay={2}>
                <span className="w-2 h-2 rounded-full bg-oxford" />
                PKU · HKU · SYSU
              </FloatingChip>
            </motion.div>

            {/* Center Luminous Compass Emblem */}
            <div className="relative mb-7 flex items-center justify-center">
              <span className="absolute w-28 h-28 rounded-full border border-oxford/15 animate-pulse-ring" />
              <span className="absolute w-20 h-20 rounded-full border border-oxford/20" />
              <div className="relative w-16 h-16 rounded-[20px] bg-oxford text-white flex items-center justify-center shadow-glow">
                <Compass className="w-8 h-8 stroke-[1.75]" />
              </div>
            </div>

            {/* Clean Rounded Headline */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08, ...SPRING }}
              className="text-center max-w-[720px]"
            >
              <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-white/80 border border-white shadow-paper text-[12px] font-medium text-oxford mb-5">
                <span className="w-1.5 h-1.5 rounded-full bg-status-pass animate-pulse" />
                2027 全球硕博申请档案 · 已核验 {stats.verifiedCount} 项
              </div>

              <h1 className="font-display text-[48px] sm:text-[66px] lg:text-[74px] font-bold tracking-[-0.025em] leading-[1.08] text-ink">
                寻津
                <span className="text-oxford font-semibold mx-2.5 text-[0.5em] align-middle">
                  ·
                </span>
                <span className="text-oxford">看清每一条门槛</span>
              </h1>

              <p className="mt-5 text-[15.5px] sm:text-[17px] text-ink-secondary leading-relaxed max-w-[540px] mx-auto">
                无需上下翻页。像拨动罗盘一样——向左整理你的个人录，向右漫游全球目标院校，向下看看寻津如何帮你做决策。
              </p>
            </motion.div>

            {/* Primary Crisp Pill Stats */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.16, ...SPRING }}
              className="mt-8 flex flex-wrap items-center justify-center gap-2.5"
            >
              {[
                { num: stats.schoolCount, label: "所院校" },
                { num: stats.programCount, label: "硕博路径" },
                { num: stats.ruleCount, label: "条规则" },
                { num: stats.caseCount, label: "公开项目案例" },
              ].map((s) => (
                <div
                  key={s.label}
                  className="px-4 py-2 rounded-full bg-white/78 backdrop-blur-xl border border-white/95 shadow-paper flex items-baseline gap-1.5"
                >
                  <span className="font-display text-[17px] font-bold text-ink tabular-nums">
                    {s.num.toLocaleString()}
                  </span>
                  <span className="text-[12px] text-ink-muted">{s.label}</span>
                </div>
              ))}
            </motion.div>

            {/* Three Crystal-Clear Directional Action Portals */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.24, ...SPRING }}
              className="mt-10 grid grid-cols-1 sm:grid-cols-3 gap-3.5 w-full max-w-[780px]"
            >
              <button
                onClick={() => navigate("left")}
                className="group vellum-card px-5 py-4 flex items-center gap-3.5 text-left transition-all duration-300 hover:-translate-x-1 hover:shadow-glow"
              >
                <span className="w-10 h-10 rounded-2xl bg-brass-soft text-brass flex items-center justify-center shrink-0 transition-transform group-hover:-translate-x-1">
                  <ArrowLeft className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <div className="font-display text-[15.5px] font-bold text-ink">
                    向左 · 个人录
                  </div>
                  <div className="text-[12px] text-ink-muted truncate">
                    {filled > 0 ? `已填写 ${filled}/${total} 项` : "简历拆解 / 档案"}
                  </div>
                </div>
              </button>

              <button
                onClick={() => navigate("down")}
                className="group vellum-card px-5 py-4 flex items-center gap-3.5 text-left transition-all duration-300 hover:translate-y-1 hover:shadow-glow"
              >
                <span className="w-10 h-10 rounded-2xl bg-status-passBg text-status-pass flex items-center justify-center shrink-0 transition-transform group-hover:translate-y-1">
                  <ArrowDown className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <div className="font-display text-[15.5px] font-bold text-ink">
                    向下 · 探索流程
                  </div>
                  <div className="text-[12px] text-ink-muted truncate">
                    规则 × Jev 怎么算
                  </div>
                </div>
              </button>

              <button
                onClick={() => navigate("right")}
                className="group px-5 py-4 rounded-[22px] bg-oxford text-white shadow-glow flex items-center justify-between gap-3 text-left transition-all duration-300 hover:translate-x-1 hover:bg-oxford-hover"
              >
                <div className="min-w-0">
                  <div className="font-display text-[15.5px] font-bold">
                    向右 · 目标院校
                  </div>
                  <div className="text-[12px] text-white/75 truncate">
                    浏览四大洲名校
                  </div>
                </div>
                <span className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center shrink-0 transition-transform group-hover:translate-x-1">
                  <ArrowRight className="w-5 h-5" />
                </span>
              </button>
            </motion.div>
          </motion.section>
        )}

        {/* ─────────────────────────────────────────────────────── */}
        {/* LEFT STAGE · 个人录（My Profile Folio）                   */}
        {/* ─────────────────────────────────────────────────────── */}
        {view === "left" && (
          <motion.section
            key="left"
            initial={{ x: "-100%", opacity: 0.4 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "-100%", opacity: 0.4 }}
            transition={SPRING}
            className="absolute inset-0 flex items-center justify-center px-5 sm:px-10 pb-20"
          >
            <div className="w-full max-w-[1060px] grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className="lg:col-span-5 space-y-5">
                <button
                  onClick={() => navigate("center")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/80 border border-rule text-[12.5px] font-medium text-ink-secondary hover:text-oxford hover:border-oxford-border transition-colors"
                >
                  <span>返回寻津中庭</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <h2 className="font-display text-[40px] sm:text-[48px] font-bold text-ink leading-[1.1] tracking-tight">
                  你的个人录
                </h2>
                <p className="text-[15px] text-ink-secondary leading-relaxed">
                  把零散的 GPA、语言、实习与偏好收进同一张清爽的三层档案。上传简历由 DeepSeek 自动拆分，未提到的部分保持留空——不猜、不扣分。
                </p>

                <div className="flex flex-wrap gap-3 pt-1">
                  <Link
                    href="/profile"
                    className="h-11 px-6 rounded-full bg-oxford text-white text-[14px] font-medium shadow-glow flex items-center gap-2 hover:bg-oxford-hover transition-all hover:scale-[1.02]"
                  >
                    <Upload className="w-4 h-4" />
                    <span>打开个人录 / 上传简历</span>
                  </Link>
                  {!hasSavedProfile ? (
                    <button
                      onClick={() => setProfile(createDemoLingnanProfile())}
                      className="h-11 px-5 rounded-full bg-brass-soft border border-brass-border text-brass text-[14px] font-medium hover:bg-white transition-colors"
                    >
                      一键载入示例
                    </button>
                  ) : (
                    <Link
                      href="/discover"
                      className="h-11 px-5 rounded-full bg-white/85 border border-rule-strong text-ink text-[14px] font-medium flex items-center gap-1.5 hover:border-oxford transition-colors"
                    >
                      <Sparkles className="w-4 h-4 text-brass" />
                      <span>立即智能匹配</span>
                    </Link>
                  )}
                </div>
              </div>

              {/* Right preview cards — 3 layers */}
              <div className="lg:col-span-7 space-y-3.5">
                {[
                  {
                    num: "01",
                    title: "申请资格",
                    desc: "院校、专业、推免、语言单项、标化、先修课",
                    color: "bg-oxford-soft text-oxford",
                    status: profile.eligibility.major
                      ? `${profile.eligibility.major}${profile.eligibility.ieltsOverall ? ` · IELTS ${profile.eligibility.ieltsOverall}` : ""}`
                      : "待补充（不扣分）",
                    filled: Boolean(profile.eligibility.major || profile.eligibility.ieltsOverall),
                  },
                  {
                    num: "02",
                    title: "竞争力画像",
                    desc: "GPA 口径、实习质量、科研论文、竞赛、交换",
                    color: "bg-brass-soft text-brass",
                    status:
                      profile.competitiveness.gpa !== null
                        ? `GPA ${profile.competitiveness.gpa}/${profile.competitiveness.gpaScale ?? 4} · ${profile.competitiveness.internships.length} 段实习`
                        : "待补充（不扣分）",
                    filled: profile.competitiveness.gpa !== null || profile.competitiveness.internships.length > 0,
                  },
                  {
                    num: "03",
                    title: "个人偏好",
                    desc: "目标地区、学费预算、学制长度、职业方向",
                    color: "bg-status-passBg text-status-pass",
                    status:
                      profile.preferences.targetRegions.length > 0
                        ? `${profile.preferences.targetRegions.join(" / ")}${profile.preferences.budgetMaxWan ? ` · ≤¥${profile.preferences.budgetMaxWan}万` : ""}`
                        : "未填时不代为推断",
                    filled: profile.preferences.targetRegions.length > 0 || profile.preferences.budgetMaxWan !== null,
                  },
                ].map((layer, idx) => (
                  <motion.div
                    key={layer.num}
                    initial={{ opacity: 0, x: -28 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.1 + idx * 0.08, ...SPRING }}
                    className="vellum-card p-5 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <span
                        className={cn(
                          "w-11 h-11 rounded-2xl font-display font-bold text-[15px] flex items-center justify-center shrink-0",
                          layer.color
                        )}
                      >
                        {layer.num}
                      </span>
                      <div className="min-w-0">
                        <div className="font-display text-[17px] font-bold text-ink">
                          {layer.title}
                        </div>
                        <div className="text-[12.5px] text-ink-muted truncate">
                          {layer.desc}
                        </div>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-medium shrink-0",
                        layer.filled
                          ? "bg-status-passBg text-status-pass"
                          : "bg-paper-well text-ink-muted"
                      )}
                    >
                      {layer.filled && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {layer.status}
                    </span>
                  </motion.div>
                ))}
              </div>
            </div>
          </motion.section>
        )}

        {/* ─────────────────────────────────────────────────────── */}
        {/* RIGHT STAGE · 目标院校（Target Schools Atlas）            */}
        {/* ─────────────────────────────────────────────────────── */}
        {view === "right" && (
          <motion.section
            key="right"
            initial={{ x: "100%", opacity: 0.4 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "100%", opacity: 0.4 }}
            transition={SPRING}
            className="absolute inset-0 overflow-y-auto flex items-start justify-center px-4 sm:px-8 pt-4 pb-24"
          >
            <div className="w-full max-w-[1260px]">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => navigate("center")}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/85 border border-rule text-[12.5px] font-medium text-ink-secondary hover:text-oxford transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>返回中庭</span>
                  </button>
                  <h2 className="font-display text-[26px] sm:text-[32px] font-bold text-ink tracking-tight leading-tight">
                    目标院校图谱
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Map vs Cards Mode Toggle */}
                  <div className="flex items-center gap-1 p-1 rounded-full bg-white/85 border border-white shadow-paper">
                    <button
                      onClick={() => setRightMode("map")}
                      className={cn(
                        "px-3 py-1 rounded-full text-[12.5px] font-medium flex items-center gap-1.5 transition-all",
                        rightMode === "map"
                          ? "bg-oxford text-white shadow-sm"
                          : "text-ink-secondary hover:text-ink"
                      )}
                    >
                      <Globe2 className="w-3.5 h-3.5" />
                      <span>世界地图</span>
                    </button>
                    <button
                      onClick={() => setRightMode("cards")}
                      className={cn(
                        "px-3 py-1 rounded-full text-[12.5px] font-medium flex items-center gap-1.5 transition-all",
                        rightMode === "cards"
                          ? "bg-oxford text-white shadow-sm"
                          : "text-ink-secondary hover:text-ink"
                      )}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>学校卡片</span>
                    </button>
                  </div>

                  {rightMode === "cards" && (
                    <div className="flex items-center gap-1 p-1 rounded-full bg-white/80 border border-white shadow-paper">
                      {["全部", "北美", "欧洲", "大陆", "香港"].map((r) => (
                        <button
                          key={r}
                          onClick={() => setRegionFilter(r)}
                          className={cn(
                            "relative px-3 py-1 rounded-full text-[12.5px] font-medium transition-colors",
                            regionFilter === r ? "text-white" : "text-ink-secondary hover:text-ink"
                          )}
                        >
                          {regionFilter === r && (
                            <motion.span
                              layoutId="atlas-region-pill"
                              transition={{ type: "spring", stiffness: 360, damping: 30 }}
                              className="absolute inset-0 rounded-full bg-oxford"
                            />
                          )}
                          <span className="relative z-10">{r}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {rightMode === "map" ? (
                <WorldAtlas schools={allSchools} compact />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {visibleSchools.map((s, idx) => (
                    <motion.div
                      key={s.id}
                      initial={{ opacity: 0, y: 20, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ delay: idx * 0.04, ...SPRING }}
                    >
                      <Link
                        href={`/map?schoolId=${encodeURIComponent(s.id)}&region=${encodeURIComponent(s.region)}`}
                        className="group vellum-card p-5 h-full flex flex-col justify-between transition-all duration-300 hover:-translate-y-1.5 hover:shadow-glow"
                      >
                        <div>
                          <div className="flex items-center justify-between mb-3">
                            <span className="w-9 h-9 rounded-2xl bg-oxford-soft text-oxford flex items-center justify-center group-hover:bg-oxford group-hover:text-white transition-colors">
                              <Building2 className="w-4 h-4" />
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full bg-paper-well text-[11px] font-medium text-ink-secondary">
                              {s.country}
                            </span>
                          </div>
                          <div className="font-display text-[17px] font-bold text-ink leading-snug group-hover:text-oxford transition-colors">
                            {s.nameZh || s.nameEn}
                          </div>
                          <div className="text-[12px] text-ink-muted mt-0.5 line-clamp-1">
                            {s.nameEn}
                          </div>
                        </div>

                        <div className="mt-4 pt-3 border-t border-rule flex items-center justify-between text-[12px]">
                          <span className="text-ink-secondary font-medium tabular-nums">
                            {s.programCount} 项项目
                          </span>
                          <span className="text-oxford font-medium flex items-center gap-0.5">
                            {s.caseCount > 0 ? `${s.caseCount} 案例` : s.qs2027 && s.qs2027 !== "待核" && !s.qs2027.includes("未") ? `QS ${s.qs2027}` : "进入"}
                            <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                          </span>
                        </div>
                      </Link>
                    </motion.div>
                  ))}
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12.5px] text-ink-muted">
                  点击地图上任意国家坐标即可放大查看该国全部院校 · 航线起点为广州（岭南学院）
                </span>
                <div className="flex items-center gap-2">
                  <Link
                    href="/atlas"
                    className="h-9 px-4 rounded-full bg-white/85 border border-rule text-[12.5px] font-medium text-ink hover:border-oxford flex items-center gap-1.5"
                  >
                    <Globe2 className="w-3.5 h-3.5 text-oxford" />
                    <span>全屏地图</span>
                  </Link>
                  <Link
                    href="/map"
                    className="h-9 px-5 rounded-full bg-oxford text-white text-[12.5px] font-medium shadow-glow flex items-center gap-1.5 hover:bg-oxford-hover transition-all"
                  >
                    <GraduationCap className="w-4 h-4" />
                    <span>展开全部 {stats.schoolCount} 所院校</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </motion.section>
        )}

        {/* ─────────────────────────────────────────────────────── */}
        {/* DOWN STAGE · 寻津如何运作（How It Works & Live Flow）     */}
        {/* ─────────────────────────────────────────────────────── */}
        {view === "down" && (
          <motion.section
            key="down"
            initial={{ y: "100%", opacity: 0.4 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0.4 }}
            transition={SPRING}
            className="absolute inset-0 flex items-center justify-center px-5 sm:px-10 pb-20"
          >
            <div className="w-full max-w-[1100px]">
              <div className="text-center mb-8">
                <button
                  onClick={() => navigate("center")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/80 border border-rule text-[12.5px] font-medium text-ink-secondary hover:text-oxford transition-colors mb-4"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  <span>回到寻津中庭</span>
                </button>
                <h2 className="font-display text-[36px] sm:text-[46px] font-bold text-ink tracking-tight leading-tight">
                  三步，把选校变成清晰决策
                </h2>
                <p className="text-[15px] text-ink-secondary mt-2">
                  没有黑盒聊天框，不编造录取率。每一步都可追溯到官网原文。
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {[
                  {
                    step: "01",
                    icon: FileText,
                    tone: "bg-brass-soft text-brass",
                    title: "纸面档案录入",
                    desc: "拖入简历由 DeepSeek 自动拆分为三层档案，也可空白手填。未提及的信息显式标为未知，不替你臆测。",
                    cta: "去建立个人录",
                    href: "/profile",
                  },
                  {
                    step: "02",
                    icon: ShieldCheck,
                    tone: "bg-oxford-soft text-oxford",
                    title: "硬规则 × Jev 决策",
                    desc: "硬门槛由确定性规则把关（0 幻觉），语义契合度由 System One 模型并行评估，官方要求、公开项目案例与主观视角三层隔离。",
                    cta: "去智能匹配",
                    href: "/discover",
                  },
                  {
                    step: "03",
                    icon: SlidersHorizontal,
                    tone: "bg-status-passBg text-status-pass",
                    title: "What-If 背景沙盒",
                    desc: "在项目专页拨动雅思、GPA、标化或预算推子，实时看哪些门槛被点亮，直观找到接下来最值得投入的补强项。",
                    cta: "打开项目图谱",
                    href: "/map",
                  },
                ].map((card, idx) => {
                  const Icon = card.icon;
                  return (
                    <motion.div
                      key={card.step}
                      initial={{ opacity: 0, y: 26 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.08 + idx * 0.09, ...SPRING }}
                      className="vellum-card p-6 flex flex-col justify-between hover:-translate-y-1 transition-transform"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-5">
                          <span
                            className={cn(
                              "w-12 h-12 rounded-2xl flex items-center justify-center",
                              card.tone
                            )}
                          >
                            <Icon className="w-5 h-5" />
                          </span>
                          <span className="font-display text-[22px] font-bold text-ink-faint/60">
                            {card.step}
                          </span>
                        </div>
                        <h3 className="font-display text-[21px] font-bold text-ink mb-2">
                          {card.title}
                        </h3>
                        <p className="text-[13.5px] text-ink-secondary leading-relaxed">
                          {card.desc}
                        </p>
                      </div>
                      <Link
                        href={card.href}
                        className="mt-6 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-oxford hover:gap-2.5 transition-all"
                      >
                        <span>{card.cta}</span>
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    </motion.div>
                  );
                })}
              </div>

              <div className="mt-7 vellum-card px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 text-[13px] text-ink-secondary">
                  <Layers className="w-4 h-4 text-oxford shrink-0" />
                  <span>
                    已整合北美 · 欧洲 16 国 · 中国大陆 · 香港共{" "}
                    <strong className="text-ink tabular-nums">{stats.sourceCount}</strong>{" "}
                    条去重项目来源，点击任意「证据印章」即可溯源原文。
                  </span>
                </div>
                <Link
                  href="/discover"
                  className="h-9 px-5 rounded-full bg-oxford text-white text-[13px] font-medium flex items-center gap-1.5 hover:bg-oxford-hover transition-colors shrink-0"
                >
                  <span>开始探索</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Bottom Floating Compass Dock (Dynamic Island Style) */}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30">
        <div className="p-1.5 rounded-full bg-white/82 backdrop-blur-2xl border border-white/95 shadow-float flex items-center gap-1">
          {[
            { id: "left" as const, label: "个人录", arrow: "←" },
            { id: "center" as const, label: "中庭", arrow: "◎" },
            { id: "right" as const, label: "目标院校", arrow: "→" },
            { id: "down" as const, label: "怎么用", arrow: "↓" },
          ].map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigate(item.id)}
                className={cn(
                  "relative h-9 px-3.5 sm:px-4 rounded-full text-[12.5px] font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors",
                  active ? "text-white" : "text-ink-secondary hover:text-ink"
                )}
              >
                {active && (
                  <motion.span
                    layoutId="compass-dock-pill"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-oxford shadow-sm"
                  />
                )}
                <span className="relative z-10 opacity-80 text-[11px]">
                  {item.arrow}
                </span>
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function FloatingChip({
  children,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 0.9, y: [0, -8, 0] }}
      transition={{
        opacity: { duration: 0.6, delay },
        y: { duration: 6 + delay, repeat: Infinity, ease: "easeInOut" },
      }}
      className={cn(
        "absolute px-3.5 py-2 rounded-full bg-white/75 backdrop-blur-xl border border-white/95 shadow-paper text-[12px] font-medium text-ink-secondary flex items-center gap-2",
        className
      )}
    >
      {children}
    </motion.div>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowRight,
  ArrowDown,
  Compass,
  FileText,
  Globe2,
  Map as MapIcon,
} from "lucide-react";
import type { DatasetStats } from "@/lib/types";
import { cn } from "@/lib/utils";

const CHAPTERS = [
  { id: "ch1", label: "开篇" },
  { id: "ch2", label: "两条路径" },
  { id: "ch3", label: "个人档案" },
  { id: "ch4", label: "六栏诊断" },
  { id: "ch5", label: "世界与信源" },
] as const;

const EASE = [0.22, 1, 0.36, 1] as const;

export function StoryHome({ stats }: { stats: DatasetStats }) {
  const [active, setActive] = useState<string>("ch1");

  useEffect(() => {
    const observers: IntersectionObserver[] = [];
    for (const ch of CHAPTERS) {
      const el = document.getElementById(ch.id);
      if (!el) continue;
      const obs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) setActive(ch.id);
          });
        },
        { rootMargin: "-35% 0px -45% 0px", threshold: 0.05 }
      );
      obs.observe(el);
      observers.push(obs);
    }
    return () => observers.forEach((o) => o.disconnect());
  }, []);

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="relative w-full">
      {/* Quiet Right-Side Chapter Guide Rail (导览) */}
      <nav
        aria-label="页面导览"
        className="hidden xl:flex fixed right-6 top-1/2 -translate-y-1/2 z-30 flex-col gap-3 items-end"
      >
        {CHAPTERS.map((ch) => {
          const isActive = active === ch.id;
          return (
            <button
              key={ch.id}
              onClick={() => scrollTo(ch.id)}
              className="group flex items-center gap-2.5 text-right"
            >
              <span
                className={cn(
                  "text-[11.5px] transition-all duration-300",
                  isActive
                    ? "text-oxford font-semibold opacity-100 translate-x-0"
                    : "text-ink-muted opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0"
                )}
              >
                {ch.label}
              </span>
              <span
                className={cn(
                  "block rounded-full transition-all duration-300",
                  isActive
                    ? "w-2.5 h-2.5 bg-vermilion ring-4 ring-vermilion/15"
                    : "w-1.5 h-1.5 bg-rule-strong group-hover:bg-oxford"
                )}
              />
            </button>
          );
        })}
      </nav>

      {/* ────────────────────────────────────────────────────────── */}
      {/* CHAPTER 01 · 开篇（Postcard Hero with East-West Illustration） */}
      {/* ────────────────────────────────────────────────────────── */}
      <section
        id="ch1"
        className="relative min-h-[calc(100vh-64px)] flex flex-col justify-between overflow-hidden"
      >
        {/* Top poetic intro sitting in the calm sky above the campus */}
        <div className="relative z-10 max-w-[820px] mx-auto px-6 pt-14 sm:pt-20 lg:pt-24 text-center">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: EASE }}
            className="inline-flex items-center gap-2 mb-5 text-[12px] tracking-[0.2em] text-ink-muted"
          >
            <span className="w-6 h-[1px] bg-rule-strong" />
            <span>2027 硕博申请导览手记</span>
            <span className="w-6 h-[1px] bg-rule-strong" />
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.85, delay: 0.12, ease: EASE }}
            className="font-display text-[44px] sm:text-[62px] font-bold tracking-[0.06em] text-oxford leading-[1.15]"
          >
            寻津
            <span className="text-vermilion mx-1">：</span>
            <span className="font-normal text-[32px] sm:text-[42px] text-ink tracking-[0.02em]">
              往来东西，知所去向
            </span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.85, delay: 0.28, ease: EASE }}
            className="mt-5 text-[16px] sm:text-[18px] text-ink-secondary leading-[1.8] max-w-[560px] mx-auto"
          >
            为你核对全球 {stats.schoolCount} 所院校的真实申请门槛，
            <br className="hidden sm:block" />
            指引你从当前背景，走稳通往下一站的每一步。
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.44, ease: EASE }}
            className="mt-8 flex flex-wrap items-center justify-center gap-4"
          >
            <button
              onClick={() => scrollTo("ch2")}
              className="h-11 px-7 rounded-full bg-oxford text-paper-light text-[14px] font-medium hover:bg-oxford-hover transition-all shadow-paper flex items-center gap-2"
            >
              <span>开始翻阅</span>
              <ArrowDown className="w-4 h-4" />
            </button>
            <Link
              href="/map"
              className="h-11 px-6 rounded-full border border-rule-strong bg-paper-card/85 text-oxford text-[14px] hover:border-oxford transition-colors flex items-center gap-1.5"
            >
              <span>直接看项目库</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </motion.div>
        </div>

        {/* Seamless Panoramic Risograph Campus Illustration (West meets East!) */}
        <motion.div
          initial={{ opacity: 0, y: 26, scale: 1.015 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 1.15, delay: 0.2, ease: EASE }}
          className="relative w-full max-w-[1360px] mx-auto -mt-8 sm:-mt-16 lg:-mt-24 px-0 sm:px-6 pointer-events-none select-none"
        >
          <div
            className="relative w-full aspect-[16/7.6] overflow-hidden"
            style={{
              WebkitMaskImage:
                "linear-gradient(to bottom, transparent 0%, black 22%, black 96%, transparent 100%), linear-gradient(to right, transparent 0%, black 6%, black 94%, transparent 100%)",
              WebkitMaskComposite: "source-in",
              maskImage:
                "linear-gradient(to bottom, transparent 0%, black 22%, black 96%, transparent 100%), linear-gradient(to right, transparent 0%, black 6%, black 94%, transparent 100%)",
              maskComposite: "intersect",
            }}
          >
            <img
              src="/images/campus-hero.jpg"
              alt="东西方高校建筑孔版插画：左为西式穹顶学院，右为东洋飞檐与红砖钟楼"
              className="w-full h-full object-cover object-bottom mix-blend-multiply"
              style={{ filter: "brightness(1.07) contrast(1.06) saturate(1.05)" }}
            />
          </div>
        </motion.div>
      </section>

      {/* ────────────────────────────────────────────────────────── */}
      {/* CHAPTER 02 · 两条匹配路径（来自 产品讨论备忘.md）            */}
      {/* ────────────────────────────────────────────────────────── */}
      <section
        id="ch2"
        className="max-w-[1080px] mx-auto px-6 py-24 sm:py-32"
      >
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.75, ease: EASE }}
          className="text-center mb-14"
        >
          <div className="text-[12px] tracking-[0.22em] text-vermilion mb-3">
            第一章 · 两条路径
          </div>
          <h2 className="font-display text-[32px] sm:text-[40px] font-bold text-oxford leading-snug">
            你此刻站在哪一个起点？
          </h2>
          <p className="mt-3 text-[15px] text-ink-secondary">
            无论心里有没有名单，都可以从这里安静地开始。
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.75, ease: EASE }}
          >
            <Link
              href="/map"
              className="group block stamp-frame p-8 sm:p-10 h-full hover:border-oxford transition-all duration-300 hover:-translate-y-1"
            >
              <div className="flex items-center justify-between mb-6">
                <span className="text-[11.5px] tracking-[0.18em] text-oxford">
                  路径 01
                </span>
                <MapIcon className="w-5 h-5 text-oxford/70" />
              </div>
              <h3 className="font-display text-[26px] font-bold text-ink group-hover:text-oxford transition-colors">
                我已经有目标
              </h3>
              <p className="mt-3 text-[14.5px] text-ink-secondary leading-[1.85]">
                在项目地图里找到并选定心仪项目（浏览时无需填写任何资料），再补充个人情况，逐项核对硬性要求、优势、必须补足项和可选提升项。
              </p>
              <div className="mt-8 pt-4 border-t border-dashed border-rule-strong flex items-center justify-between text-[14px] font-medium text-oxford">
                <span>前往项目地图</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.75, delay: 0.12, ease: EASE }}
          >
            <Link
              href="/discover"
              className="group block stamp-frame p-8 sm:p-10 h-full hover:border-vermilion transition-all duration-300 hover:-translate-y-1"
            >
              <div className="flex items-center justify-between mb-6">
                <span className="text-[11.5px] tracking-[0.18em] text-vermilion">
                  路径 02
                </span>
                <Compass className="w-5 h-5 text-vermilion/80" />
              </div>
              <h3 className="font-display text-[26px] font-bold text-ink group-hover:text-vermilion transition-colors">
                我还在找目标
              </h3>
              <p className="mt-3 text-[14.5px] text-ink-secondary leading-[1.85]">
                提供个人背景与地区、预算、方向等偏好，让系统筛选出候选项目与入选理由；点进任意项目，都能看到完全一致的详细诊断。
              </p>
              <div className="mt-8 pt-4 border-t border-dashed border-rule-strong flex items-center justify-between text-[14px] font-medium text-vermilion">
                <span>发现适合我的项目</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          </motion.div>
        </div>

        <p className="mt-10 text-center text-[13px] text-ink-muted">
          两条路径共用同一套匹配分析 · 当前版本不设自由提问的 AI 聊天入口
        </p>
      </section>

      <div className="max-w-[1080px] mx-auto px-6">
        <div className="double-rule" />
      </div>

      {/* ────────────────────────────────────────────────────────── */}
      {/* CHAPTER 03 · 你的信息如何进入系统（配邮票指南针插画）        */}
      {/* ────────────────────────────────────────────────────────── */}
      <section
        id="ch3"
        className="max-w-[1080px] mx-auto px-6 py-24 sm:py-32"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.9, ease: EASE }}
            className="lg:col-span-5 flex justify-center"
          >
            <div
              className="w-full max-w-[380px] aspect-square overflow-hidden"
              style={{
                WebkitMaskImage:
                  "radial-gradient(circle at center, black 48%, transparent 78%)",
                maskImage:
                  "radial-gradient(circle at center, black 48%, transparent 78%)",
              }}
            >
              <img
                src="/images/emblem.jpg"
                alt="手账与罗盘邮票插画"
                className="w-full h-full object-contain mix-blend-multiply select-none pointer-events-none"
                style={{ filter: "brightness(1.07) contrast(1.06) saturate(1.05)" }}
              />
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 22 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.8, ease: EASE }}
            className="lg:col-span-7 space-y-6"
          >
            <div className="text-[12px] tracking-[0.22em] text-brass">
              第二章 · 个人档案
            </div>
            <h2 className="font-display text-[32px] sm:text-[38px] font-bold text-oxford leading-snug">
              把经历整理成一封清晰的明信片
            </h2>

            <div className="space-y-4 text-[15px] text-ink-secondary leading-[1.85]">
              <p>
                <strong className="text-ink font-semibold">上传简历，按字段拆分：</strong>
                由 AI 辅助提取关键字段，你亲自核对、纠错、补充遗漏后再确认。简历未提及的经历一律标为「未知」，不会替你猜测。
              </p>
              <p>
                <strong className="text-ink font-semibold">也可以从空白表单开始：</strong>
                两种方式共用同一份可编辑档案，按{" "}
                <span className="text-oxford font-medium">申请资格</span>、
                <span className="text-brass font-medium">竞争力</span>、
                <span className="text-sage font-medium">个人偏好</span>{" "}
                三层分组。
              </p>
            </div>

            <div className="pt-2 flex flex-wrap gap-2 text-[12.5px]">
              {[
                "专业 / 排名口径",
                "推免状态",
                "语言单项",
                "标化 / 先修课",
                "GPA / 实习质量",
                "科研 / 竞赛 / 海外",
                "就业 / 地区 / 预算 / 学制",
              ].map((tag) => (
                <span
                  key={tag}
                  className="px-3 py-1 rounded-full bg-paper-card border border-rule text-ink-secondary"
                >
                  {tag}
                </span>
              ))}
            </div>

            <div className="pt-4">
              <Link
                href="/profile"
                className="inline-flex h-11 px-7 rounded-full bg-oxford text-paper-light text-[14px] font-medium hover:bg-oxford-hover transition-colors shadow-paper items-center gap-2"
              >
                <FileText className="w-4 h-4" />
                <span>填写或上传我的档案</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </motion.div>
        </div>
      </section>

      <div className="max-w-[1080px] mx-auto px-6">
        <div className="double-rule" />
      </div>

      {/* ────────────────────────────────────────────────────────── */}
      {/* CHAPTER 04 · 匹配分析六栏约定（来自 产品讨论备忘.md）        */}
      {/* ────────────────────────────────────────────────────────── */}
      <section
        id="ch4"
        className="max-w-[1080px] mx-auto px-6 py-24 sm:py-32"
      >
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.75, ease: EASE }}
          className="text-center max-w-[640px] mx-auto mb-14"
        >
          <div className="text-[12px] tracking-[0.22em] text-oxford mb-3">
            第三章 · 诊断方式
          </div>
          <h2 className="font-display text-[32px] sm:text-[40px] font-bold text-oxford leading-snug">
            每条判断，都回到原始来源
          </h2>
          <p className="mt-3 text-[15px] text-ink-secondary leading-[1.8]">
            先锁定入学年度、招生渠道、申请人群与方向，再输出固定六栏结论。
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-10">
          {[
            {
              no: "01",
              title: "硬性要求",
              desc: "逐项显示符合、不符合、待核或不适用，检查替代条件和豁免；截止状态单独列出。",
            },
            {
              no: "02",
              title: "突出竞争力",
              desc: "把具体课程、实习或科研经历对应到项目选拔偏好与培养内容，说明相关之处。",
            },
            {
              no: "03",
              title: "必须补足",
              desc: "只列有明确依据、尚未满足且可改变的要求；不可改变的限制与替代途径另列。",
            },
            {
              no: "04",
              title: "可选提升",
              desc: "说明可能改善哪一方面，绝不把项目的加分偏好写成硬性录取门槛。",
            },
            {
              no: "05",
              title: "个人目标适配",
              desc: "结合职业方向、课程、地区、学制和成本解释取舍。偏好未填时不代为推断。",
            },
            {
              no: "06",
              title: "待确认事项",
              desc: "分开列出学生需补填的信息和项目侧仍缺的证据，不把未知算成你的短板。",
            },
          ].map((item, idx) => (
            <motion.div
              key={item.no}
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.65, delay: idx * 0.05, ease: EASE }}
              className="pt-5 border-t border-rule-strong"
            >
              <div className="text-[12px] text-vermilion font-medium mb-2 tabular-nums">
                {item.no}
              </div>
              <h3 className="font-display text-[21px] font-bold text-ink mb-2">
                {item.title}
              </h3>
              <p className="text-[14px] text-ink-secondary leading-[1.8]">
                {item.desc}
              </p>
            </motion.div>
          ))}
        </div>
      </section>

      <div className="max-w-[1080px] mx-auto px-6">
        <div className="double-rule" />
      </div>

      {/* ────────────────────────────────────────────────────────── */}
      {/* CHAPTER 05 · 世界地图入口 & 三类长期资料分层                 */}
      {/* ────────────────────────────────────────────────────────── */}
      <section
        id="ch5"
        className="max-w-[1080px] mx-auto px-6 py-24 sm:py-32"
      >
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.75, ease: EASE }}
          className="stamp-frame p-8 sm:p-12 text-center mb-16"
        >
          <div className="inline-flex items-center gap-2 text-[12px] tracking-[0.2em] text-oxford mb-4">
            <Globe2 className="w-4 h-4 text-vermilion" />
            <span>第四章 · 全球坐标</span>
          </div>
          <h2 className="font-display text-[30px] sm:text-[38px] font-bold text-oxford">
            点亮世界地图，放大你想去的国家
          </h2>
          <p className="mt-3 text-[15px] text-ink-secondary max-w-[540px] mx-auto leading-[1.8]">
            当前收录北美 {stats.byRegion["北美"] ?? 0} 项、欧洲 16 国{" "}
            {stats.byRegion["欧洲"] ?? 0} 项、中国大陆{" "}
            {stats.byRegion["大陆"] ?? 0} 项与香港 {stats.byRegion["香港"] ?? 0}{" "}
            项，共 {stats.schoolCount} 所院校。
          </p>
          <div className="mt-7">
            <Link
              href="/atlas"
              className="inline-flex h-11 px-7 rounded-full bg-oxford text-paper-light text-[14px] font-medium hover:bg-oxford-hover transition-colors shadow-paper items-center gap-2"
            >
              <Globe2 className="w-4 h-4" />
              <span>展开互动世界地图</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-[14px]">
          <div>
            <div className="text-[12px] text-oxford font-semibold mb-2">
              官方要求（A–H）
            </div>
            <p className="text-ink-secondary leading-[1.8]">
              项目身份、资格、选拔偏好、培养、就业、流程、费用与来源可信度。已汇总{" "}
              {stats.sourceCount} 条去重信源，支持回查原文。
            </p>
          </div>
          <div>
            <div className="text-[12px] text-sage font-semibold mb-2">
              真实录取案例（BG）
            </div>
            <p className="text-ink-secondary leading-[1.8]">
              去标识化记录专业、成绩区间、语言标化与实习科研，帮助你看到相似背景走过的路径。仅有案例时无法推算录取率。
            </p>
          </div>
          <div>
            <div className="text-[12px] text-brass font-semibold mb-2">
              访谈与经验分享
            </div>
            <p className="text-ink-secondary leading-[1.8]">
              补充准备节奏、面试体验与课程负担，严格区分亲历与转述。与官方要求分开呈现，原件与可识别信息不入公开仓库。
            </p>
          </div>
        </div>
      </section>

      {/* Quiet Postcard Footer */}
      <footer className="border-t border-rule bg-paper-well/40 py-10">
        <div className="max-w-[1080px] mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-[13px] text-ink-muted">
          <div className="flex items-center gap-2">
            <span className="font-display font-bold text-oxford">寻津</span>
            <span>· 全球硕博申请档案与定位导览</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/atlas" className="hover:text-oxford transition-colors">
              世界地图
            </Link>
            <Link href="/map" className="hover:text-oxford transition-colors">
              项目库
            </Link>
            <Link href="/discover" className="hover:text-oxford transition-colors">
              发现项目
            </Link>
            <Link href="/profile" className="hover:text-oxford transition-colors">
              个人档案
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

"use client";

import React from "react";
import type {
  CareerGoal,
  RegionFilter,
  SandboxProgramCard,
  SchoolOrigin,
} from "@/lib/agent/sandbox-shared";

export type Screen = "intro" | "levers" | "chat" | "summary" | "timeline";
export type DrawerTab = "map" | "tools";
export type ToolKind = "timeline" | "email" | "audit" | "essay";

export const EASE = [0.22, 1, 0.36, 1] as const;

export const SCHOOL_ORIGIN_OPTIONS: { value: SchoolOrigin; label: string }[] = [
  { value: "985", label: "985" },
  { value: "211", label: "211" },
  { value: "双非", label: "双非" },
  { value: "海本", label: "海本" },
  { value: "其他", label: "其他" },
];

export const DISCIPLINES = [
  { id: "全部", label: "全部方向" },
  { id: "金融与投资", label: "金融" },
  { id: "经济学", label: "经济" },
  { id: "商业分析与量化", label: "量化 / BA" },
  { id: "管理与商业", label: "管理" },
  { id: "会计与税务", label: "会计" },
];

export const RANKING_STEPS = [
  { value: 30, label: "QS 30" },
  { value: 50, label: "QS 50" },
  { value: 100, label: "QS 100" },
  { value: 999, label: "不限" },
];

export const REGIONS: { value: RegionFilter; label: string }[] = [
  { value: "全球", label: "全球" },
  { value: "欧洲", label: "英国·欧陆" },
  { value: "北美", label: "北美" },
  { value: "香港", label: "香港" },
  { value: "新加坡", label: "新加坡" },
  { value: "澳洲", label: "澳洲" },
  { value: "大陆", label: "大陆" },
];

export const CAREER_OPTIONS: { value: CareerGoal; label: string }[] = [
  { value: "return", label: "回国" },
  { value: "stay", label: "留当地" },
  { value: "phd", label: "读博" },
];

export function LionSmall() {
  return (
    <div className="w-9 h-9 rounded-full overflow-hidden bg-paper-light border border-rule shrink-0 flex items-center justify-center">
      <img
        src="/images/lingnan-lion.jpg"
        alt="岭南红灰小狮子"
        className="w-[125%] h-[125%] object-cover object-center mix-blend-multiply"
        style={{ filter: "brightness(1.06) contrast(1.05)" }}
      />
    </div>
  );
}

export function tierDotColor(tier: SandboxProgramCard["tier"]) {
  if (tier === "冲刺") return "text-vermilion";
  if (tier === "匹配") return "text-oxford";
  return "text-sage";
}

export function eligibilityBadgeClass(
  status: SandboxProgramCard["eligibility"]["status"]
) {
  if (status === "符合") return "bg-status-passBg text-status-pass border-status-pass/25";
  if (status === "不符合") return "bg-status-failBg text-status-fail border-status-fail/25";
  return "bg-status-pendingBg text-status-pending border-status-pending/30";
}

export function competitivenessColor(
  level: SandboxProgramCard["competitiveness"]
) {
  if (level === "冲刺") return "text-vermilion";
  if (level === "匹配") return "text-oxford";
  return "text-sage";
}

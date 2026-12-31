"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  CalendarClock,
  CheckSquare,
  FileText,
  Mail,
  Sparkles,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import type { AtlasSchoolItem } from "@/lib/geo";
import type { SandboxEvaluation } from "@/lib/agent/sandbox-shared";
import { cn } from "@/lib/utils";
import type { DrawerTab, ToolKind } from "./shared";

const WorldAtlas = dynamic(
  () => import("@/components/WorldAtlas").then((mod) => mod.WorldAtlas),
  {
    ssr: false,
    loading: ({ error, retry }) => (
      <div role="status" className="grid min-h-64 place-content-center rounded-2xl border border-rule bg-paper text-sm text-ink-secondary">
        {error ? (
          <button className="underline" onClick={retry}>地图加载失败，点击重试</button>
        ) : "正在加载世界地图…"}
      </div>
    ),
  }
);

interface SandboxDrawerProps {
  open: boolean;
  onClose: () => void;
  drawerTab: DrawerTab;
  setDrawerTab: (tab: DrawerTab) => void;
  mapFilteredOnly: boolean;
  setMapFilteredOnly: React.Dispatch<React.SetStateAction<boolean>>;
  evaluation: SandboxEvaluation;
  atlasSchools: AtlasSchoolItem[];
  toolKind: ToolKind;
  setToolKind: (kind: ToolKind) => void;
  toolTarget: string;
  setToolTarget: (target: string) => void;
  toolInput: string;
  setToolInput: (input: string) => void;
  toolOutput: string;
  setToolOutput: (output: string) => void;
  toolError: string;
  setToolError: (error: string) => void;
  toolsAvailable: boolean;
  aiDisplayName?: string | null;
  /** Mode-specific explanation shown when tools are unavailable (#63). */
  toolsUnavailableNote?: string;
  toolBusy: boolean;
  runTool: (kind: ToolKind) => void;
}

export function SandboxDrawer({
  open,
  onClose,
  drawerTab,
  setDrawerTab,
  mapFilteredOnly,
  setMapFilteredOnly,
  evaluation,
  atlasSchools,
  toolKind,
  setToolKind,
  toolTarget,
  setToolTarget,
  toolInput,
  setToolInput,
  toolOutput,
  setToolOutput,
  toolError,
  setToolError,
  toolsAvailable,
  aiDisplayName,
  toolsUnavailableNote,
  toolBusy,
  runTool,
}: SandboxDrawerProps) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-ink/25 backdrop-blur-[2px]"
          />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label={drawerTab === "map" ? "世界地图" : "申请工具"}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 280, damping: 32 }}
            className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-[780px] bg-paper-card border-l border-rule shadow-drawer flex flex-col"
          >
            <div className="px-6 py-4 border-b border-rule bg-paper-light flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setDrawerTab("map")}
                  className={cn(
                    "px-4 py-1.5 rounded-full text-[14px] transition-colors",
                    drawerTab === "map"
                      ? "bg-oxford text-paper-light font-medium"
                      : "text-ink-secondary hover:bg-paper-well hover:text-ink"
                  )}
                >
                  世界地图
                </button>
                <button
                  onClick={() => setDrawerTab("tools")}
                  className={cn(
                    "px-4 py-1.5 rounded-full text-[14px] transition-colors",
                    drawerTab === "tools"
                      ? "bg-oxford text-paper-light font-medium"
                      : "text-ink-secondary hover:bg-paper-well hover:text-ink"
                  )}
                >
                  申请工具
                </button>
              </div>
              <button
                onClick={onClose}
                className="w-9 h-9 rounded-full flex items-center justify-center text-ink-muted hover:bg-paper-well hover:text-ink"
                aria-label="关闭"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {drawerTab === "map" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                    <span className="text-ink-secondary">
                      {mapFilteredOnly
                        ? `红色标出当前沙盘剩余的 ${evaluation.matchedCount} 项已知费用分布`
                        : `正在查看全部 ${atlasSchools.length} 所院校分布`}
                    </span>
                    <button
                      onClick={() => setMapFilteredOnly((v) => !v)}
                      className="px-3 py-1 rounded-full border border-rule bg-paper text-ink hover:border-oxford text-[12px]"
                    >
                      {mapFilteredOnly ? `切换为全库 ${atlasSchools.length} 校` : "只高亮沙盘剩余池"}
                    </button>
                  </div>
                  <WorldAtlas
                    schools={atlasSchools}
                    compact
                    highlightCounts={mapFilteredOnly ? evaluation.countryCounts : undefined}
                  />
                </div>
              )}

              {drawerTab === "tools" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: "timeline" as const, label: "时间线/签约", icon: CalendarClock },
                      { id: "email" as const, label: "邮件解读", icon: Mail },
                      { id: "audit" as const, label: "材料审核", icon: CheckSquare },
                      { id: "essay" as const, label: "文书指导", icon: FileText },
                    ].map((t) => {
                      const Icon = t.icon;
                      return (
                        <button
                          key={t.id}
                          onClick={() => {
                            setToolKind(t.id);
                            setToolOutput("");
                            setToolError("");
                          }}
                          className={cn(
                            "px-3 py-2.5 rounded-xl border text-[13.5px] font-medium flex items-center justify-center gap-1.5 transition-colors",
                            toolKind === t.id
                              ? "bg-oxford text-paper-light border-oxford"
                              : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                          )}
                        >
                          <Icon className="w-4 h-4" />
                          <span>{t.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {!toolsAvailable && (
                    <div className="p-4 rounded-xl border border-brass-border bg-brass-soft/60 text-[13px] leading-relaxed text-ink-secondary">
                      <div className="font-semibold text-ink">申请工具暂不可用</div>
                      <p className="mt-1">
                        {toolsUnavailableNote ??
                          "当前环境未配置默认模型，无需粘贴材料尝试。请由部署者设置 AI_PROVIDER、AI_MODEL、AI_API_KEY（自定义接口再设置 AI_BASE_URL）并重启服务后再使用。"}
                      </p>
                    </div>
                  )}
                  {toolsAvailable && aiDisplayName && (
                    <div className="text-[11.5px] text-ink-muted">
                      当前默认模型：{aiDisplayName}
                    </div>
                  )}

                  <datalist id="recommended-programs">
                    {evaluation.buckets.flatMap(b => b.items.slice(0, 3)).map(p =>
                      <option key={p.id} value={p.schoolName + " · " + p.name} />)}
                  </datalist>
                  <input list="recommended-programs"
                    value={toolTarget}
                    onChange={(e) => setToolTarget(e.target.value)}
                    disabled={!toolsAvailable}
                    placeholder="目标学校或项目（可选）"
                    className="w-full h-11 px-4 rounded-xl bg-paper border border-rule text-[14.5px] focus:outline-none focus:border-oxford disabled:opacity-50 disabled:cursor-not-allowed"
                  />

                  <textarea
                    value={toolInput}
                    onChange={(e) => setToolInput(e.target.value)}
                    disabled={!toolsAvailable}
                    rows={5}
                    placeholder={
                      toolKind === "timeline"
                        ? "补充你在纠结的点（比如 DIY 还是签约），留空可直接按当前沙盘基准生成。"
                        : toolKind === "email"
                          ? "粘贴收到的学校邮件正文..."
                          : toolKind === "audit"
                            ? "粘贴递交前的简历、成绩单说明或文书草稿..."
                            : "粘贴你想写的实习/项目经历，或已写好的文书初稿..."
                    }
                    className="w-full p-4 rounded-xl bg-paper border border-rule text-[14.5px] leading-relaxed focus:outline-none focus:border-oxford disabled:opacity-50 disabled:cursor-not-allowed"
                  />

                  <button
                    onClick={() => runTool(toolKind)}
                    disabled={toolBusy || !toolsAvailable}
                    className="h-10 px-6 rounded-full bg-oxford text-paper-light text-[14px] font-medium hover:bg-oxford-hover disabled:opacity-45 flex items-center gap-2"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {!toolsAvailable ? "暂不可用" : toolBusy ? "分析中..." : "开始分析"}
                    </span>
                  </button>

                  {toolError && (
                    <div className="p-4 rounded-xl border border-vermilion/30 bg-vermilion-soft/40 text-[13.5px]">
                      <div className="font-semibold text-vermilion">分析未完成</div>
                      <p className="mt-1 text-ink-secondary">{toolError}</p>
                    </div>
                  )}

                  {toolOutput && !toolBusy && (
                    <div className="flex gap-4 text-sm">
                      <button onClick={() => navigator.clipboard.writeText(toolOutput).catch(() => setToolError("复制失败，请手动选择文字。"))}>复制</button>
                      <a download={toolKind + ".md"} href={"data:text/markdown;charset=utf-8," + encodeURIComponent(toolOutput)}>导出 Markdown</a>
                    </div>
                  )}
                  {toolOutput && (
                    <div className="p-5 rounded-2xl bg-paper border border-rule text-[14.5px] leading-[1.85] text-ink space-y-2 overflow-x-auto [&_h1]:text-[19px] [&_h1]:font-bold [&_h1]:text-oxford [&_h1]:mt-2 [&_h1]:mb-2 [&_h2]:text-[16.5px] [&_h2]:font-bold [&_h2]:text-oxford [&_h2]:mt-4 [&_h2]:mb-1.5 [&_h3]:text-[15px] [&_h3]:font-bold [&_h3]:mt-3 [&_h3]:mb-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-bold [&_table]:w-full [&_table]:border-collapse [&_table]:my-3 [&_table]:text-[13px] [&_th]:border [&_th]:border-rule [&_th]:bg-paper-well [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_td]:border [&_td]:border-rule [&_td]:px-3 [&_td]:py-2">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {toolOutput}
                      </ReactMarkdown>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

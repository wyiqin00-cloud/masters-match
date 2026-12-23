"use client";

import React, { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  CalendarClock,
  Check,
  CheckSquare,
  Copy,
  Download,
  FileText,
  Mail,
  Paperclip,
  Sparkles,
  X,
} from "lucide-react";
import { WorldAtlas } from "@/components/WorldAtlas";
import type { AtlasSchoolItem } from "@/lib/geo";
import type { SandboxEvaluation } from "@/lib/agent/sandbox-shared";
import { cn } from "@/lib/utils";
import type { DrawerTab, ToolKind } from "./shared";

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
  toolFile: File | null;
  setToolFile: (file: File | null) => void;
  toolOutput: string;
  setToolOutput: (output: string) => void;
  toolBusy: boolean;
  runTool: (kind: ToolKind) => void;
}

const TOOL_LABELS: Record<ToolKind, string> = {
  timeline: "时间线与签约",
  email: "学校邮件解读",
  audit: "递交前材料审核",
  essay: "文书指导",
};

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
  toolFile,
  setToolFile,
  toolOutput,
  setToolOutput,
  toolBusy,
  runTool,
}: SandboxDrawerProps) {
  const toolFileRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);

  const recommendedOptions = evaluation.buckets.flatMap((b) =>
    b.items.map((it) => ({
      id: it.id,
      label: `[${b.label}] ${it.schoolName} · ${it.name}`,
      value: `${it.schoolName} ${it.name}`,
    }))
  );

  const handleCopy = async () => {
    if (!toolOutput) return;
    try {
      await navigator.clipboard.writeText(toolOutput);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const handleDownloadMd = () => {
    if (!toolOutput) return;
    const blob = new Blob([toolOutput], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `xunjin-${toolKind}-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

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

            <div className="flex-1 overflow-y-auto p-5 sm:p-6">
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

                  {/* Quick-pick from shortlisted programs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {recommendedOptions.length > 0 && (
                      <select
                        value={
                          recommendedOptions.some((o) => o.value === toolTarget)
                            ? toolTarget
                            : ""
                        }
                        onChange={(e) => {
                          if (e.target.value) setToolTarget(e.target.value);
                        }}
                        aria-label="从初筛清单选择目标项目"
                        className="w-full h-11 px-3.5 rounded-xl bg-paper border border-rule text-[13.5px] text-ink focus:outline-none focus:border-oxford"
                      >
                        <option value="">从初筛清单快捷选择项目…</option>
                        {recommendedOptions.map((o) => (
                          <option key={o.id} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      value={toolTarget}
                      onChange={(e) => setToolTarget(e.target.value)}
                      placeholder="目标学校或项目（可手填）"
                      className={cn(
                        "w-full h-11 px-4 rounded-xl bg-paper border border-rule text-[14px] focus:outline-none focus:border-oxford",
                        recommendedOptions.length === 0 && "sm:col-span-2"
                      )}
                    />
                  </div>

                  <textarea
                    value={toolInput}
                    onChange={(e) => setToolInput(e.target.value)}
                    rows={5}
                    placeholder={
                      toolKind === "timeline"
                        ? "补充你在纠结的点（比如 DIY 还是签约），留空可直接按当前沙盘基准生成。"
                        : toolKind === "email"
                          ? "粘贴收到的学校邮件正文..."
                          : toolKind === "audit"
                            ? "粘贴递交前的简历、成绩单说明或文书草稿（也可下方直接传 PDF / TXT）..."
                            : "粘贴你想写的实习/项目经历，或已写好的文书初稿（也可下方直接传 PDF / TXT）..."
                    }
                    className="w-full p-4 rounded-xl bg-paper border border-rule text-[14.5px] leading-relaxed focus:outline-none focus:border-oxford"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => runTool(toolKind)}
                        disabled={toolBusy}
                        className="h-10 px-6 rounded-full bg-oxford text-paper-light text-[14px] font-medium hover:bg-oxford-hover disabled:opacity-55 flex items-center gap-2"
                      >
                        <Sparkles className={cn("w-4 h-4", toolBusy && "animate-pulse")} />
                        <span>{toolBusy ? "流式生成中..." : "开始分析"}</span>
                      </button>

                      <input
                        ref={toolFileRef}
                        type="file"
                        accept=".pdf,.txt,.md"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) setToolFile(f);
                          e.target.value = "";
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => toolFileRef.current?.click()}
                        className="h-10 px-3.5 rounded-full border border-rule-strong bg-paper text-[13px] text-ink-secondary hover:border-oxford hover:text-oxford inline-flex items-center gap-1.5"
                        title="原件仅在本次请求内存中解析，不落盘"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-vermilion" />
                        <span>{toolFile ? "更换文件" : "上传 PDF / TXT"}</span>
                      </button>
                    </div>

                    {toolFile && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sage-soft text-sage text-[12px]">
                        <span className="max-w-[180px] truncate">{toolFile.name}</span>
                        <button
                          type="button"
                          onClick={() => setToolFile(null)}
                          className="hover:text-vermilion"
                          aria-label="移除上传文件"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    )}
                  </div>

                  {toolOutput && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[12px] text-ink-muted">
                        <span>{TOOL_LABELS[toolKind]}结果</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleCopy}
                            className="h-7 px-2.5 rounded-full border border-rule bg-paper hover:border-oxford hover:text-oxford inline-flex items-center gap-1"
                          >
                            {copied ? (
                              <>
                                <Check className="w-3 h-3 text-sage" />
                                <span className="text-sage">已复制</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>复制</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={handleDownloadMd}
                            className="h-7 px-2.5 rounded-full border border-rule bg-paper hover:border-oxford hover:text-oxford inline-flex items-center gap-1"
                          >
                            <Download className="w-3 h-3" />
                            <span>导出 .md</span>
                          </button>
                        </div>
                      </div>

                      <div className="p-5 rounded-2xl bg-paper border border-rule text-[14.5px] leading-[1.85] text-ink space-y-2 overflow-x-auto [&_h1]:text-[19px] [&_h1]:font-bold [&_h1]:text-oxford [&_h1]:mt-2 [&_h1]:mb-2 [&_h2]:text-[16.5px] [&_h2]:font-bold [&_h2]:text-oxford [&_h2]:mt-4 [&_h2]:mb-1.5 [&_h3]:text-[15px] [&_h3]:font-bold [&_h3]:mt-3 [&_h3]:mb-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-bold [&_table]:w-full [&_table]:border-collapse [&_table]:my-3 [&_table]:text-[13px] [&_th]:border [&_th]:border-rule [&_th]:bg-paper-well [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_td]:border [&_td]:border-rule [&_td]:px-3 [&_td]:py-2">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {toolOutput}
                        </ReactMarkdown>
                      </div>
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

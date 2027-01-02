"use client";

import { useApp } from "./AppContext";
import type { EvidenceKind, SourceRecord } from "@/lib/types";
import { cn } from "@/lib/utils";

const KIND_STYLES: Record<EvidenceKind, string> = {
  官网: "border-oxford-border bg-oxford-soft text-oxford hover:border-oxford",
  规则: "border-brass-border bg-brass-soft text-brass hover:border-brass",
  BG案例: "border-status-pass/25 bg-status-passBg text-status-pass hover:border-status-pass",
  访谈: "border-rule-strong bg-paper-well text-ink-secondary hover:border-ink-muted",
  推论: "border-rule-strong bg-paper-light text-ink-secondary hover:border-ink-muted",
  待核: "border-status-pending/30 bg-status-pendingBg text-status-pending hover:border-status-pending",
};

interface EvidenceStampProps {
  kind: EvidenceKind;
  title: string;
  excerpt?: string;
  sourceIds?: string[];
  sourcesMap?: Record<string, SourceRecord>;
  note?: string;
  className?: string;
}

export function EvidenceStamp({
  kind,
  title,
  excerpt,
  sourceIds = [],
  sourcesMap = {},
  note,
  className,
}: EvidenceStampProps) {
  const { openEvidence } = useApp();

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.focus({ preventScroll: true });
    const resolved = sourceIds
      .map((id) => sourcesMap[id])
      .filter((x): x is SourceRecord => Boolean(x));
    openEvidence({
      title,
      kind,
      excerpt,
      sourceIds,
      sources: resolved,
      note,
    });
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className={cn(
        "inline-flex items-center gap-1 px-2 py-[2px] rounded-full border text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap",
        KIND_STYLES[kind],
        className
      )}
      title="点击查看证据来源与原文摘录"
    >
      <span className="w-1 h-1 rounded-full bg-current opacity-70" />
      <span>{kind}</span>
    </button>
  );
}

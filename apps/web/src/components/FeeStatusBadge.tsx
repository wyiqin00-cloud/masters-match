"use client";

import { cn } from "@/lib/utils";
import type { FeeStatusKind } from "@/lib/fee-status";

interface Props {
  kind: FeeStatusKind;
  label: string;
  className?: string;
}

const STYLE_BY_KIND: Record<FeeStatusKind, string> = {
  known: "bg-paper-light border-rule text-ink-secondary",
  free: "bg-emerald-50/90 border-emerald-200 text-emerald-800",
  not_published: "bg-amber-50/90 border-amber-200 text-amber-800",
  pending: "bg-slate-50/90 border-slate-200 text-ink-muted",
};

export function FeeStatusBadge({ kind, label, className }: Props) {
  return (
    <span
      className={cn(
        "inline-flex items-center px-1.5 py-0.5 rounded-[4px] border text-[10.5px] font-medium whitespace-nowrap",
        STYLE_BY_KIND[kind],
        className
      )}
    >
      {label}
    </span>
  );
}

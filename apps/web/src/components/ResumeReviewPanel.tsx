"use client";

import { Loader2, ShieldAlert, X } from "lucide-react";
import type { ResumeReviewState } from "@/lib/resume-review";
import { MAX_RESUME_CHARS } from "@/lib/resume-client";
import { cn } from "@/lib/utils";

/**
 * Shared pre-send resume review panel (#72): the file was read locally,
 * nothing has been sent yet. The user edits the text (e.g. deletes name
 * or phone), sees where it will go, then explicitly confirms or cancels.
 */
export function ResumeReviewPanel({
  state,
  onTextChange,
  onConfirm,
  onCancel,
  confirmLabel = "确认发送并拆分",
}: {
  state: ResumeReviewState;
  onTextChange: (text: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  confirmLabel?: string;
}) {
  if (state.status === "idle") return null;
  const busy = state.status === "extracting";

  return (
    <div
      role="dialog"
      aria-label="简历发送前确认"
      className="mx-auto max-w-3xl rounded-xl border border-oxford-border bg-paper-card p-4 sm:p-5 shadow-paper"
    >
      <div className="flex items-start justify-between gap-3 pb-2 border-b border-rule/70">
        <div className="text-[13px] leading-relaxed">
          <div className="font-medium text-ink">
            已在浏览器本地读取{state.fileName ? `「${state.fileName}」` : "文件"}
            ，尚未发送。
          </div>
          <div className="text-[11.5px] text-ink-faint">
            可删去姓名、电话等不愿发送的内容；取消不会发出任何请求。
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          aria-label="取消并丢弃"
          className="text-ink-faint hover:text-ink disabled:opacity-40 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <textarea
        value={state.text}
        onChange={(e) => onTextChange(e.target.value)}
        disabled={busy}
        rows={8}
        maxLength={MAX_RESUME_CHARS * 2}
        aria-label="将发送的简历正文（可编辑）"
        className="mt-3 w-full p-3 bg-paper border border-rule rounded-[4px] text-[12.5px] leading-relaxed text-ink focus:outline-none focus:border-oxford resize-y disabled:opacity-60"
      />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="text-[11.5px] text-ink-secondary">
          {state.receiverNotice}
        </span>
        <span className="text-[11px] font-mono text-ink-faint tabular-nums">
          {state.text.length} 字
        </span>
      </div>

      {state.error && (
        <div className="mt-2 p-2.5 bg-status-failBg border border-status-fail/25 rounded-[4px] text-[12px] text-status-fail flex items-start gap-2">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{state.error}</span>
        </div>
      )}

      <div className="mt-3 flex items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="h-9 px-4 border border-rule bg-paper-light text-ink-secondary rounded-[4px] text-[13px] hover:border-oxford disabled:opacity-40 transition-colors"
        >
          取消
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy || state.text.trim().length < 20}
          className={cn(
            "h-9 px-5 bg-oxford text-paper-light rounded-[4px] text-[13px] font-medium",
            "hover:bg-oxford-hover disabled:opacity-45 flex items-center gap-2 transition-colors"
          )}
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {busy ? "正在拆分..." : confirmLabel}
        </button>
      </div>
    </div>
  );
}

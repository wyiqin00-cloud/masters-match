"use client";

import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { X, ExternalLink, ShieldCheck, Calendar } from "lucide-react";
import { useApp } from "./AppContext";
import { extractSourceUrls } from "@/lib/utils";

export function EvidenceDrawer() {
  const { evidence, closeEvidence } = useApp();

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!evidence || !node) return;
    const trigger = document.activeElement;
    node.showModal();
    node.querySelector("button")?.focus();
    return () => {
      node.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [evidence]);

  if (!evidence) return null;
  return (
    <dialog
      ref={dialog}
      aria-label={evidence.title}
      onCancel={(event) => { event.preventDefault(); closeEvidence(); }}
      onClick={(event) => { if (event.target === event.currentTarget) closeEvidence(); }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const targets = event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]");
        const first = targets[0];
        const last = targets[targets.length - 1];
        if (document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none p-0 bg-transparent backdrop:bg-ink/20 backdrop:backdrop-blur-[2px]"
    >
      <motion.aside
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        transition={{ type: "spring", stiffness: 320, damping: 32 }}
        className="ml-auto h-full w-full max-w-[440px] bg-paper-card border-l border-rule shadow-drawer flex flex-col"
      >
        <div className="px-6 py-4 border-b border-rule flex items-start justify-between gap-4 bg-paper-light">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-brass border border-brass-border bg-brass-soft px-1.5 py-0.5 rounded-[2px]">
                证据印章 · {evidence.kind}
              </span>
            </div>
            <h3 className="font-serif text-[19px] text-ink leading-snug">
              {evidence.title}
            </h3>
          </div>
          <button
            onClick={closeEvidence}
            className="p-1.5 rounded-full text-ink-muted hover:text-ink hover:bg-paper-well transition-colors"
            aria-label="关闭证据抽屉"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {evidence.excerpt && (
            <div>
              <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-muted mb-2">
                记录原文 / 依据摘录
              </div>
              <div className="p-4 bg-paper border-l-2 border-oxford text-[13.5px] leading-relaxed text-ink whitespace-pre-line">
                {evidence.excerpt}
              </div>
            </div>
          )}

          {evidence.note && (
            <div className="p-3.5 bg-brass-soft/60 border border-brass-border/70 rounded-[3px] text-[12.5px] leading-relaxed text-ink-secondary">
              {evidence.note}
            </div>
          )}

          <div>
            <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-muted mb-3 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-oxford" />
              <span>关联信源（{evidence.sources.length}）</span>
                </div>
                {evidence.sources.length > 0 ? (
                  <div className="divide-y divide-rule border-t border-b border-rule">
                    {evidence.sources.map((src) => {
                      const labels: Record<string, string> = {
                        official: "官方资料", third_party: "第三方资料", case: "案例或合作资料",
                        insider: "个人经验", unknown: "来源待核",
                      };
                      const kindLabel = labels[src.evidenceClass] ?? "来源待核";
                      const urls = extractSourceUrls(src.url);
                      if (urls.length === 1) {
                        return (
                          <a
                            key={src.id}
                            href={urls[0]}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block py-3 group hover:bg-paper-light -mx-2 px-2 transition-colors"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-[13px] font-medium text-oxford group-hover:underline break-all">
                                {src.host} · {kindLabel}
                              </span>
                              <ExternalLink className="w-3.5 h-3.5 text-ink-faint group-hover:text-oxford shrink-0 mt-0.5" />
                            </div>
                            <p className="text-[11.5px] text-ink-muted mt-1 break-all line-clamp-2">
                              {urls[0]}
                            </p>
                            {src.checkedAt && (
                              <div className="flex items-center gap-1 mt-1.5 font-mono text-[10px] text-ink-faint">
                                <Calendar className="w-3 h-3" />
                                <span>查阅日：{src.checkedAt}</span>
                              </div>
                            )}
                          </a>
                        );
                      }
                      return (
                        <div key={src.id} className="py-3 space-y-2">
                          {urls.map((url, idx) => (
                            <a
                              key={`${url}-${idx}`}
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block group hover:bg-paper-light -mx-2 px-2 py-1 rounded transition-colors"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-[13px] font-medium text-oxford group-hover:underline break-all">
                                  {idx === 0 ? `${src.host} · ${kindLabel}` : `来源 ${idx + 1}`}
                                </span>
                                <ExternalLink className="w-3.5 h-3.5 text-ink-faint group-hover:text-oxford shrink-0 mt-0.5" />
                              </div>
                              <p className="text-[11.5px] text-ink-muted mt-1 break-all line-clamp-2">
                                {url}
                              </p>
                            </a>
                          ))}
                          {src.checkedAt && (
                            <div className="flex items-center gap-1 px-2 font-mono text-[10px] text-ink-faint">
                              <Calendar className="w-3 h-3" />
                              <span>查阅日：{src.checkedAt}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-4 bg-paper border border-dashed border-rule-strong text-[12.5px] text-ink-muted leading-relaxed">
                    {evidence.kind === "推论"
                      ? "此条为基于你填写的个人经历与项目公开方案的结构化分析推论；不等同于官方录取偏好。"
                      : "暂无直接关联的外部 URL，建议前往该项目官网或院校招生办核实最新条款。"}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-rule text-[11.5px] text-ink-faint leading-relaxed">
                原则声明：寻津将「官方要求」「公开案例（含自报）」与「主观经验/访谈」严格分层展示，不以个案推算录取率。
          </div>
        </div>
      </motion.aside>
    </dialog>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Search, ArrowRight, Compass, User, Sparkles } from "lucide-react";
import { useApp } from "./AppContext";
import type { ProgramListItem } from "@/lib/types";
import { cn } from "@/lib/utils";

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen } = useApp();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ProgramListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const router = useRouter();

  useEffect(() => {
    if (paletteOpen) {
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery("");
      setActiveIndex(0);
    }
  }, [paletteOpen]);

  useEffect(() => {
    if (!paletteOpen) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/programs?q=${encodeURIComponent(query)}&limit=10`,
          { signal: ctrl.signal }
        );
        const data = await res.json();
        setResults(data.items ?? []);
        setActiveIndex(0);
      } catch {
        // aborted
      } finally {
        setLoading(false);
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, paletteOpen]);

  useEffect(() => {
    itemRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const go = (href: string) => {
    setPaletteOpen(false);
    router.push(href);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = results[activeIndex] ?? results[0];
      if (target) {
        go(`/programs/${encodeURIComponent(target.id)}`);
      }
    }
  };

  return (
    <AnimatePresence>
      {paletteOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPaletteOpen(false)}
            className="fixed inset-0 bg-ink/25 backdrop-blur-[3px]"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="全局项目检索"
            initial={{ opacity: 0, scale: 0.98, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -8 }}
            transition={{ duration: 0.16 }}
            className="relative w-full max-w-[640px] bg-paper-card border border-rule-strong rounded-[8px] shadow-float overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 h-12 border-b border-rule bg-paper-light">
              <Search className="w-4 h-4 text-ink-muted shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="输入项目名、英文缩写、院校或中文名（如 LSE、MiF、CEIBS、岭南、港科）..."
                role="combobox" aria-controls="palette-results" aria-expanded={true}
                aria-label="检索项目关键词"
                aria-activedescendant={
                  results[activeIndex] ? `palette-item-${activeIndex}` : undefined
                }
                className="w-full h-12 bg-transparent text-[14px] text-ink placeholder:text-ink-faint focus:outline-none"
              />
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 border border-rule bg-paper rounded-[3px] text-ink-muted">
                ESC
              </kbd>
            </div>

            <div className="max-h-[420px] overflow-y-auto divide-y divide-rule/70">
              {!query.trim() && (
                <div className="px-4 py-3 bg-paper-light/60">
                  <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-faint mb-2">
                    快捷路径
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={() => go("/map")}
                      className="flex items-center gap-2 px-3 py-2 text-[12.5px] bg-paper-card border border-rule rounded-[4px] hover:border-oxford transition-colors"
                    >
                      <Compass className="w-3.5 h-3.5 text-oxford" />
                      <span>项目库</span>
                    </button>
                    <button
                      onClick={() => go("/discover")}
                      className="flex items-center gap-2 px-3 py-2 text-[12.5px] bg-paper-card border border-rule rounded-[4px] hover:border-oxford transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-brass" />
                      <span>深度匹配</span>
                    </button>
                    <button
                      onClick={() => go("/profile")}
                      className="flex items-center gap-2 px-3 py-2 text-[12.5px] bg-paper-card border border-rule rounded-[4px] hover:border-oxford transition-colors"
                    >
                      <User className="w-3.5 h-3.5 text-ink-secondary" />
                      <span>个人档案</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="px-2 py-2">
                <div className="px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-faint flex justify-between">
                  <span>{loading ? "检索中..." : `匹配项目（${results.length}）`}</span>
                  <span>↑↓ 选择 · Enter 打开</span>
                </div>
                {results.length === 0 && !loading ? (
                  <div className="px-3 py-8 text-center text-[13px] text-ink-muted">
                    未检索到匹配项目，试试缩短关键词或切换英文简称。
                  </div>
                ) : null}
                <div role="listbox" id="palette-results" aria-label="匹配项目结果">
                  {results.map((item, idx) => {
                    const active = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        id={`palette-item-${idx}`}
                        ref={(el) => {
                          itemRefs.current[idx] = el;
                        }}
                        role="option"
                        aria-selected={active}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => go(`/programs/${encodeURIComponent(item.id)}`)}
                        className={cn(
                          "w-full text-left px-3 py-2.5 rounded-[4px] transition-colors flex items-center justify-between gap-3 group",
                          active ? "bg-oxford-soft/80" : "hover:bg-paper-well/80"
                        )}
                      >
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-medium text-ink truncate">
                            {item.name}
                            {item.nameZh && item.nameZh !== item.name && (
                              <span className="text-ink-muted font-normal ml-1.5">
                                {item.nameZh}
                              </span>
                            )}
                          </div>
                          <div className="text-[11.5px] text-ink-muted mt-0.5 flex items-center gap-2 truncate">
                            <span>{item.schoolNameZh || item.schoolNameEn}</span>
                            <span className="text-rule-strong">·</span>
                            <span>{item.region}</span>
                            <span className="text-rule-strong">·</span>
                            <span className="font-mono text-[10.5px]">{item.route}</span>
                          </div>
                        </div>
                        <ArrowRight
                          className={cn(
                            "w-3.5 h-3.5 shrink-0 transition-transform",
                            active
                              ? "text-oxford translate-x-0.5"
                              : "text-ink-faint group-hover:text-oxford group-hover:translate-x-0.5"
                          )}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

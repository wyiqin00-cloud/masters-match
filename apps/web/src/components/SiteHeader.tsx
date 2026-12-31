"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search, Scale } from "lucide-react";
import { SITE } from "@/lib/config";
import { useApp } from "./AppContext";
import { cn } from "@/lib/utils";

export function SiteHeader() {
  const pathname = usePathname();
  const { setPaletteOpen, compareIds, setCompareOpen } = useApp();

  return (
    <header className="sticky top-0 z-40 h-16 bg-paper/95 backdrop-blur-md border-b border-rule/80">
      <div className="max-w-[1400px] w-full h-full mx-auto px-5 sm:px-6 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5 group shrink-0">
          <span className="w-7 h-7 rounded-[6px] bg-vermilion text-paper-light flex items-center justify-center font-display text-[13.5px] font-bold shadow-sm">
            寻
          </span>
          <span className="font-display text-[19px] font-bold tracking-wide text-oxford leading-none">
            {SITE.nameZh}
          </span>
        </Link>

        {/* Quiet escape hatches only — zero bloated tab bar! */}
        <div className="flex items-center gap-4 shrink-0">
          <Link
            href="/atlas"
            prefetch={false}
            className={cn(
              "text-[13px] whitespace-nowrap transition-colors",
              pathname === "/atlas"
                ? "text-oxford font-semibold"
                : "text-ink-muted hover:text-oxford"
            )}
          >
            世界地图
          </Link>
          <Link
            href="/map"
            className={cn(
              "text-[13px] whitespace-nowrap transition-colors",
              pathname === "/map"
                ? "text-oxford font-semibold"
                : "text-ink-muted hover:text-oxford"
            )}
          >
            项目库
          </Link>
          <Link
            href="/settings"
            className={cn(
              "text-[13px] whitespace-nowrap transition-colors",
              pathname === "/settings"
                ? "text-oxford font-semibold"
                : "text-ink-muted hover:text-oxford"
            )}
          >
            设置
          </Link>
          <button
            onClick={() => setPaletteOpen(true)}
            className="h-8 px-3 rounded-full bg-paper-card border border-rule text-[12px] text-ink-secondary hover:border-oxford flex items-center gap-1.5 transition-colors"
            aria-label="全局搜索（⌘K）"
            title="全局搜索（⌘K / Ctrl+K）"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">检索</span>
            <kbd className="hidden md:inline text-[10px] font-mono text-ink-faint border border-rule/80 rounded px-1 py-px">
              ⌘K
            </kbd>
          </button>
          {compareIds.length > 0 && (
            <button
              onClick={() => setCompareOpen(true)}
              className="h-8 px-3 rounded-full bg-oxford text-paper-light text-[12px] flex items-center gap-1.5"
            >
              <Scale className="w-3.5 h-3.5" />
              <span className="tabular-nums">{compareIds.length}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

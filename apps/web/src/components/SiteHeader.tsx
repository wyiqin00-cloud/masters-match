"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search, Scale, User } from "lucide-react";
import { SITE } from "@/lib/config";
import { useApp } from "./AppContext";
import { cn } from "@/lib/utils";

export function SiteHeader() {
  const pathname = usePathname();
  const { setPaletteOpen, compareIds, setCompareOpen, hasSavedProfile } = useApp();
  const [shortcutLabel, setShortcutLabel] = useState("⌘K");

  useEffect(() => {
    const isApple =
      typeof navigator !== "undefined" &&
      /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
    setShortcutLabel(isApple ? "⌘K" : "Ctrl+K");
  }, []);

  const navLinks = [
    { href: "/discover", label: "匹配", labelFull: "深度匹配" },
    { href: "/atlas", label: "地图", labelFull: "世界地图" },
    { href: "/map", label: "项目", labelFull: "项目库" },
  ];

  return (
    <header className="sticky top-0 z-40 h-16 bg-paper/95 backdrop-blur-md border-b border-rule/80">
      <div className="max-w-[1400px] w-full h-full mx-auto px-2 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
        <Link href="/" className="flex items-center gap-2 sm:gap-2.5 group shrink-0">
          <span className="w-7 h-7 rounded-[6px] bg-vermilion text-paper-light flex items-center justify-center font-display text-[13.5px] font-bold shadow-sm">
            寻
          </span>
          <span className="hidden min-[365px]:inline font-display text-[18px] sm:text-[19px] font-bold tracking-wide text-oxford leading-none">
            {SITE.nameZh}
          </span>
        </Link>

        <nav
          aria-label="主导航"
          className="flex items-center gap-1.5 sm:gap-4 shrink-0"
        >
          {navLinks.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "text-[12.5px] sm:text-[13px] whitespace-nowrap transition-colors",
                  active
                    ? "text-oxford font-semibold"
                    : "text-ink-muted hover:text-oxford"
                )}
              >
                <span className="sm:hidden">{item.label}</span>
                <span className="hidden sm:inline">{item.labelFull}</span>
              </Link>
            );
          })}

          <Link
            href="/profile"
            className={cn(
              "h-8 px-2 sm:px-3 rounded-full border text-[12px] flex items-center gap-1 transition-colors whitespace-nowrap",
              pathname === "/profile"
                ? "bg-oxford text-paper-light border-oxford"
                : "bg-paper-card border-rule text-ink-secondary hover:border-oxford hover:text-oxford"
            )}
            aria-label="个人档案"
          >
            <User className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">档案</span>
            {hasSavedProfile && pathname !== "/profile" && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-sage shrink-0"
                title="已保存个人档案"
              />
            )}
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
            className="h-8 px-2 sm:px-3 rounded-full bg-paper-card border border-rule text-[12px] text-ink-secondary hover:border-oxford flex items-center gap-1.5 transition-colors"
            aria-label={`全局搜索（${shortcutLabel}）`}
            title={`全局搜索（${shortcutLabel}）`}
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">检索</span>
            <kbd className="hidden md:inline text-[10px] font-mono text-ink-faint border border-rule/80 rounded px-1 py-px">
              {shortcutLabel}
            </kbd>
          </button>

          {compareIds.length > 0 && (
            <button
              onClick={() => setCompareOpen(true)}
              className="h-8 px-2 sm:px-3 rounded-full bg-oxford text-paper-light text-[12px] flex items-center gap-1.5"
              aria-label={`打开项目对比（已选 ${compareIds.length} 项）`}
            >
              <Scale className="w-3.5 h-3.5" />
              <span className="tabular-nums">{compareIds.length}</span>
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}

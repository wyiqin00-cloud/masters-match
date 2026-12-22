"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Type } from "lucide-react";
import { cn } from "@/lib/utils";

type FontPreset = "misans" | "wenkai" | "smiley";

const PRESETS: { id: FontPreset; label: string; sample: string }[] = [
  { id: "wenkai", label: "文楷 · 霞鹜", sample: "温润纸感" },
  { id: "misans", label: "柔黑 · MiSans", sample: "清晰圆润" },
  { id: "smiley", label: "得意黑 · 标题", sample: "年轻灵动" },
];

export function FontSwitcher() {
  const pathname = usePathname();
  const [preset, setPreset] = useState<FontPreset>("wenkai");
  const [open, setOpen] = useState(false);
  const isProfile = pathname === "/profile";
  const isHome = pathname === "/";

  // Keep the homepage chat composer completely clear of floating buttons
  if (isHome) return null;

  useEffect(() => {
    try {
      const saved = localStorage.getItem("xunjin_font_preset_v2") as FontPreset | null;
      if (saved && ["misans", "wenkai", "smiley"].includes(saved)) {
        setPreset(saved);
        document.documentElement.dataset.fontPreset = saved;
      } else {
        setPreset("wenkai");
        document.documentElement.dataset.fontPreset = "wenkai";
      }
    } catch {
      // ignore
    }
  }, []);

  const choose = (next: FontPreset) => {
    setPreset(next);
    document.documentElement.dataset.fontPreset = next;
    try {
      localStorage.setItem("xunjin_font_preset_v2", next);
    } catch {
      // ignore
    }
    setOpen(false);
  };

  return (
    <div
      className={cn(
        "fixed right-5 z-30 flex flex-col items-end gap-2 transition-all",
        isProfile ? "bottom-20" : "bottom-5"
      )}
    >
      {open && (
        <div className="p-1.5 rounded-2xl bg-white/90 backdrop-blur-2xl border border-white shadow-float flex flex-col gap-1 min-w-[170px]">
          <div className="px-2.5 pt-1 pb-0.5 text-[10.5px] font-medium text-ink-muted">
            切换免费中文字体
          </div>
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => choose(p.id)}
              className={cn(
                "px-3 py-2 rounded-xl text-left transition-colors flex items-center justify-between gap-3",
                preset === p.id
                  ? "bg-oxford text-white"
                  : "text-ink hover:bg-paper-well"
              )}
            >
              <span className="text-[12.5px] font-medium">{p.label}</span>
              <span
                className={cn(
                  "text-[10px]",
                  preset === p.id ? "text-white/75" : "text-ink-faint"
                )}
              >
                {p.sample}
              </span>
            </button>
          ))}
        </div>
      )}

      <button
        onClick={() => setOpen((v) => !v)}
        className="h-8 px-3 rounded-full bg-paper-card/90 backdrop-blur-md border border-rule shadow-paper text-[11.5px] font-medium text-ink-secondary hover:text-oxford transition-all flex items-center gap-1.5"
        title="切换中文字体（霞鹜文楷 / MiSans / 得意黑）"
      >
        <Type className="w-3.5 h-3.5 text-oxford" />
        <span className="hidden sm:inline">
          {preset === "misans" ? "MiSans" : preset === "wenkai" ? "霞鹜文楷" : "得意黑"}
        </span>
      </button>
    </div>
  );
}

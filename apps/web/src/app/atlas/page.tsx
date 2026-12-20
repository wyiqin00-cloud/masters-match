import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getAtlasSchools, getData } from "@/lib/data";
import { WorldAtlas } from "@/components/WorldAtlas";

const REGION_ORDER = ["北美", "欧洲", "大陆", "香港", "新加坡", "澳洲"];

export default function AtlasPage() {
  const { stats } = getData();
  const atlasSchools = getAtlasSchools();

  const schoolsByRegion = new Map<string, number>();
  for (const s of atlasSchools)
    schoolsByRegion.set(s.region, (schoolsByRegion.get(s.region) ?? 0) + 1);

  return (
    <div
      className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-6 flex flex-col"
      style={{ minHeight: "calc(100vh - 64px)" }}
    >
      <div className="pt-2 pb-4 flex flex-wrap items-end justify-between gap-3 shrink-0">
        <div>
          <h1 className="font-display text-[28px] sm:text-[32px] font-bold text-ink tracking-tight leading-tight">
            全球院校世界地图
          </h1>
          <p className="text-[13.5px] text-ink-secondary mt-0.5">
            滚轮缩放、拖拽平移。点国家看院校清单，放大后每所学校所在的城市会亮起来 ·
            共{" "}
            <strong className="text-oxford tabular-nums">{stats.schoolCount}</strong> 所院校、{" "}
            <strong className="text-oxford tabular-nums">{stats.programCount}</strong> 条硕博路径
            · 航线起点为广州（中山大学岭南）
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {REGION_ORDER.filter((r) => stats.byRegion[r]).map((r) => (
              <span
                key={r}
                className="px-2.5 py-0.5 rounded-full bg-white/80 border border-rule text-[12px] text-ink-secondary"
              >
                {r} {schoolsByRegion.get(r) ?? 0} 校 ·{" "}
                <span className="tabular-nums text-ink">{stats.byRegion[r]}</span> 项
              </span>
            ))}
          </div>
        </div>
        <Link
          href="/map"
          className="h-9 px-4 rounded-full bg-white/85 border border-rule text-[13px] font-medium text-ink hover:border-oxford hover:text-oxford flex items-center gap-1.5 shadow-paper transition-colors"
        >
          <span>切换到项目列表</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* The map takes whatever height is left below the title, so nothing falls off the screen */}
      <div className="flex-1 min-h-[520px]">
        <WorldAtlas schools={atlasSchools} />
      </div>
    </div>
  );
}

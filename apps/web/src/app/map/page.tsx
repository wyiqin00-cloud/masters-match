import { Suspense } from "react";
import { getData } from "@/lib/data";
import { MapClient } from "@/components/MapClient";

export default function MapPage() {
  const { stats, schools, sources } = getData();
  const compactSchools = schools.map((s) => ({
    id: s.id,
    nameEn: s.nameEn,
    nameZh: s.nameZh,
    region: s.region,
    country: s.country,
  }));

  return (
    <Suspense
      fallback={
        <div className="max-w-[1440px] mx-auto px-6 py-16 font-mono text-[13px] text-ink-muted">
          正在展开全球项目索引...
        </div>
      }
    >
      <MapClient
        stats={stats}
        schools={compactSchools}
        sourceCount={Object.keys(sources).length}
      />
    </Suspense>
  );
}

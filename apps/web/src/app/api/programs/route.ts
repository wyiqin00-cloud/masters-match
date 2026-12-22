import { NextRequest, NextResponse } from "next/server";
import { getData, queryPrograms } from "@/lib/data";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const result = queryPrograms({
    q: sp.get("q") ?? undefined,
    region: sp.get("region") ?? undefined,
    country: sp.get("country") ?? undefined,
    schoolId: sp.get("schoolId") ?? undefined,
    discipline: sp.get("discipline") ?? undefined,
    kind: sp.get("kind") ?? undefined,
    verifiedOnly: sp.get("verifiedOnly") === "1",
    testWaivedOnly: sp.get("testWaivedOnly") === "1",
    hasCasesOnly: sp.get("hasCasesOnly") === "1",
    lingnanOnly: sp.get("lingnanOnly") === "1",
    openOnly: sp.get("openOnly") === "1",
    pool: sp.get("pool") === "shell" ? "shell" : "full",
    limit: Math.min(200, Number(sp.get("limit") ?? 80)),
    offset: Math.max(0, Number(sp.get("offset") ?? 0)),
  });

  const includeMeta = sp.get("meta") === "1";
  if (includeMeta) {
    const { stats, schools } = getData();
    return NextResponse.json({
      ...result,
      stats,
      schools: schools.map((s) => ({
        id: s.id,
        nameEn: s.nameEn,
        nameZh: s.nameZh,
        region: s.region,
        country: s.country,
      })),
    });
  }

  return NextResponse.json(result);
}

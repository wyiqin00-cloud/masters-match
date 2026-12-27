import { NextRequest, NextResponse } from "next/server";
import { resolveBYOKOverride } from "@/lib/ai";
import { diagnoseProgram, simulationChanges } from "@/lib/match-engine";
import type { StudentProfile } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const programId = String(body?.programId ?? "");
    const profile = body?.profile as StudentProfile | undefined;
    const useRemoteAI = body?.useRemoteAI !== false;
    const byok = resolveBYOKOverride(body?.byok);

    if (!programId || !profile) {
      return NextResponse.json(
        { error: "缺少 programId 或学生档案" },
        { status: 400 }
      );
    }

    const report = await diagnoseProgram(programId, profile, { useRemoteAI, byok: byok ?? undefined });
    if (!report) {
      return NextResponse.json({ error: "未找到对应项目" }, { status: 404 });
    }

    if (!useRemoteAI && body.baseline) {
      return NextResponse.json({ ...report, changes: simulationChanges(body.baseline, profile) });
    }
    return NextResponse.json(report);
  } catch (err) {
    console.error("[diagnose]", err);
    return NextResponse.json(
      { error: "诊断分析失败，请稍后重试" },
      { status: 500 }
    );
  }
}

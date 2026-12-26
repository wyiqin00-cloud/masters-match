import { NextRequest, NextResponse } from "next/server";
import { discoverPrograms } from "@/lib/match-engine";
import { isGpaInRange, isLanguageScoreInRange } from "@/lib/plan";
import type { StudentProfile } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const profile = body?.profile as StudentProfile | undefined;
    if (!profile) {
      return NextResponse.json({ error: "缺少学生档案" }, { status: 400 });
    }
    const gpa = profile.competitiveness?.gpa;
    const ielts = profile.eligibility?.ieltsOverall;
    const toefl = profile.eligibility?.toeflOverall;
    if (
      (gpa != null && !isGpaInRange(gpa, profile.competitiveness?.gpaScale ?? null)) ||
      (ielts != null && !isLanguageScoreInRange("IELTS", ielts)) ||
      (toefl != null && !isLanguageScoreInRange("TOEFL", toefl))
    ) {
      return NextResponse.json({ error: "成绩数值超出合理范围" }, { status: 400 });
    }
    const result = discoverPrograms(profile, {
      limit: Math.min(120, Number(body?.limit ?? 80)),
    });
    return NextResponse.json(result);
  } catch (err) {
    console.error("[discover]", err);
    return NextResponse.json(
      { error: "发现项目计算失败" },
      { status: 500 }
    );
  }
}

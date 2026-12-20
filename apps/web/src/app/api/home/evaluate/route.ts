import { NextRequest, NextResponse } from "next/server";
import { normalizeStudentProfile } from "@/lib/client-profile";
import { evaluateHomeFlow } from "@/lib/home-flow/route-engine";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const profile = normalizeStudentProfile(body?.profile);
    const askedKeys = Array.isArray(body?.askedKeys)
      ? body.askedKeys.map(String)
      : [];
    const evaluation = evaluateHomeFlow(profile, askedKeys);
    return NextResponse.json(evaluation);
  } catch (err) {
    console.error("[/api/home/evaluate]", err);
    return NextResponse.json(
      { error: "评估路线失败，请稍后重试" },
      { status: 500 }
    );
  }
}

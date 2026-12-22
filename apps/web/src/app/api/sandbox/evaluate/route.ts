import { NextRequest, NextResponse } from "next/server";
import {
  DEFAULT_SANDBOX_STATE,
  evaluateSandbox,
  type SandboxState,
} from "@/lib/agent/sandbox";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const state = {
      ...DEFAULT_SANDBOX_STATE,
      ...(body?.state ?? {}),
    } as SandboxState;
    const prevMatchedCount =
      typeof body?.prevMatchedCount === "number" ? body.prevMatchedCount : undefined;
    const result = evaluateSandbox(state, prevMatchedCount);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[/api/sandbox/evaluate]", err);
    return NextResponse.json({ error: "沙盘计算失败" }, { status: 500 });
  }
}

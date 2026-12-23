import { NextRequest, NextResponse } from "next/server";
import {
  DEFAULT_SANDBOX_STATE,
  evaluateSandbox,
  type SandboxState,
} from "@/lib/agent/sandbox";
import { SandboxEvaluateRequestSchema } from "@/lib/agent/schemas";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json();
    const parsedReq = SandboxEvaluateRequestSchema.safeParse(rawBody);
    if (!parsedReq.success) {
      return NextResponse.json({ error: "沙盘参数格式不正确" }, { status: 400 });
    }
    const state = {
      ...DEFAULT_SANDBOX_STATE,
      ...(parsedReq.data.state ?? {}),
    } as SandboxState;
    const prevMatchedCount = parsedReq.data.prevMatchedCount;
    const result = evaluateSandbox(state, prevMatchedCount);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[/api/sandbox/evaluate]", err);
    return NextResponse.json({ error: "沙盘计算失败" }, { status: 500 });
  }
}

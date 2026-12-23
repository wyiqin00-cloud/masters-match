import { NextRequest, NextResponse } from "next/server";
import { parseRequest } from "@/lib/agent/request";
import { SandboxEvaluateRequestSchema } from "@/lib/agent/schemas";
import {
  DEFAULT_SANDBOX_STATE,
  evaluateSandbox,
  type SandboxState,
} from "@/lib/agent/sandbox";

export async function POST(req: NextRequest) {
  try {
    // Wrong-typed levers are dropped so the defaults below apply.
    const parsedReq = await parseRequest(req, SandboxEvaluateRequestSchema, "沙盘参数格式不正确");
    if (!parsedReq.ok) return parsedReq.response;
    const state = { ...DEFAULT_SANDBOX_STATE, ...parsedReq.data.state } as SandboxState;
    const prevMatchedCount = parsedReq.data.prevMatchedCount;
    const result = evaluateSandbox(state, prevMatchedCount);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[/api/sandbox/evaluate]", err);
    return NextResponse.json({ error: "沙盘计算失败" }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { getProgramDetail } from "@/lib/data";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const detail = getProgramDetail(decodeURIComponent(id));
  if (!detail) {
    return NextResponse.json({ error: "未找到该项目" }, { status: 404 });
  }
  return NextResponse.json(detail);
}

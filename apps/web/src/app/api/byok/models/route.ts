import { NextRequest, NextResponse } from "next/server";
import { normalizeBYOKBaseUrl, byokHost } from "@/lib/ai-byok";
import { checkRelayRateLimit, relayClientKey } from "@/lib/byok-relay";

/**
 * BYOK relay: list models at a user-confirmed service address (#63).
 *
 * The key arrives in the request body, is used once for this upstream call,
 * and is never stored or logged. Invalid or private-network targets are
 * rejected before any outbound request is made.
 */
export async function POST(req: NextRequest) {
  const limited = checkRelayRateLimit(`models:${relayClientKey(req)}`, {
    limit: 12,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return NextResponse.json(
      { error: `请求过于频繁，请 ${limited.retryAfterSec} 秒后再试。` },
      { status: 429 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式不正确。" }, { status: 400 });
  }

  const baseUrl =
    typeof body?.baseUrl === "string" ? normalizeBYOKBaseUrl(body.baseUrl) : null;
  const apiKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : "";
  if (!baseUrl || !apiKey) {
    return NextResponse.json(
      { error: "接口地址或密钥无效。地址必须是 https，且不能指向内网。" },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(`${baseUrl}/models`, {
      redirect: "error", cache: "no-store",
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const status = res.status;
      return NextResponse.json(
        {
          error:
            status === 401 || status === 403
              ? "密钥被服务商拒绝（401/403），请核对后重试。"
              : `服务商返回 ${status}，暂无法获取模型列表，可直接填写模型 ID。`,
        },
        { status: 502 }
      );
    }
    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    const models = Array.isArray(data?.data)
      ? data.data
          .map((m) => (typeof m?.id === "string" ? m.id : ""))
          .filter(Boolean)
          .slice(0, 200)
      : [];
    return NextResponse.json({ models, host: byokHost(baseUrl) });
  } catch {
    return NextResponse.json(
      { error: "连接失败：地址不可达或超时。请检查地址是否正确。" },
      { status: 502 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { resolveBYOKOverride, generateAITextWith, classifyAIError } from "@/lib/ai";
import { byokHost } from "@/lib/ai-byok";
import { checkRelayRateLimit, relayClientKey } from "@/lib/byok-relay";

/**
 * BYOK relay: connection test ("测试并启用") against a user-confirmed
 * provider config (#63). One tiny chat round-trip with the user's key;
 * the key is used in memory for this request only and never stored.
 */
export async function POST(req: NextRequest) {
  const limited = checkRelayRateLimit(`test:${relayClientKey(req)}`, {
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

  const config = resolveBYOKOverride(body?.byok ?? body);
  if (!config) {
    return NextResponse.json(
      { error: "配置无效：地址必须是 https、不能指向内网，且需填写模型 ID 与密钥。" },
      { status: 400 }
    );
  }

  const startedAt = Date.now();
  try {
    const { text, model, provider } = await generateAITextWith(config, {
      system: "You are a connection test endpoint. Reply with the single word: ok",
      prompt: "ping",
      temperature: 0,
      timeoutMs: 12_000,
    });
    return NextResponse.json({
      ok: true,
      provider,
      model,
      host: byokHost(config.baseUrl ?? ""),
      latencyMs: Date.now() - startedAt,
      reply: text.slice(0, 60),
    });
  } catch (err) {
    const classified = classifyAIError(err);
    return NextResponse.json(
      {
        ok: false,
        error: `${classified.label}。个人模型调用失败不会自动改用默认模型。`,
      },
      { status: 502 }
    );
  }
}

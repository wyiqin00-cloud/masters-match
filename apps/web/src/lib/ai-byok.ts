/**
 * BYOK（自带 API 密钥）共享工具（#63）。
 *
 * 本模块同时被浏览器（设置页）与服务器（路由校验）使用，因此保持纯净：
 * 不引入任何服务端依赖、不读取环境变量。
 *
 * 约定（与 issue #63 对齐）：
 * - 非敏感配置（模式 / 服务商 / 模型 ID / 接口地址）按站点存入 localStorage；
 *   地址中携带的凭据会被剔除，永远不会被持久化。
 * - 个人 API 密钥只放在当前标签页的运行内存中，刷新或新开标签页后需补填。
 * - 通过本站转发个人密钥属于高权限操作：仅允许 https、禁止内网地址、
 *   禁止 URL 内嵌用户名密码（SSRF 防护），且需要用户对站点域名的明确同意。
 */

export type BYOKProvider = "deepseek" | "openai-compatible";

/** Non-sensitive per-site settings (safe to persist in localStorage). */
export interface ModelSettingsPersisted {
  mode: "default" | "personal" | "rules";
  provider: BYOKProvider;
  model: string;
  baseUrl: string;
  /** The hostname the user explicitly allowed to relay their key. */
  relayConsentHost?: string;
}

/** Full per-call config; the apiKey lives in tab memory only. */
export interface BYOKConfig {
  provider: BYOKProvider;
  model: string;
  baseUrl: string;
  apiKey: string;
}

export interface ProviderPreset {
  id: BYOKProvider;
  label: string;
  baseUrl: string;
  recommendedModel: string;
  note: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "deepseek",
    label: "DeepSeek 官方",
    baseUrl: "https://api.deepseek.com",
    recommendedModel: "deepseek-chat",
    note: "官方地址与推荐模型已自动填好，可以更换。",
  },
  {
    id: "openai-compatible",
    label: "自定义 · OpenAI 兼容",
    baseUrl: "",
    recommendedModel: "",
    note: "粘贴基础地址或完整对话地址，例如 https://example.com/team/v1/chat/completions。",
  },
];

export const DEFAULT_MODEL_SETTINGS: ModelSettingsPersisted = {
  mode: "default",
  provider: "deepseek",
  model: PROVIDER_PRESETS[0].recommendedModel,
  baseUrl: PROVIDER_PRESETS[0].baseUrl,
};

const PRIVATE_HOST_PATTERNS: RegExp[] = [
  /^localhost$/i,
  /(^|\.)local$/i,
  /(^|\.)internal$/i,
  /^127\./,
  /^0\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
];

/** True for loopback / LAN / link-local hostnames — never valid relay targets. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return PRIVATE_HOST_PATTERNS.some((p) => p.test(host));
}

/**
 * Normalize a pasted base address or full chat-completions URL into a base URL
 * (issue #63): `https://example.com/team/v1/chat/completions` →
 * `https://example.com/team/v1`. Never appends `/v1` and never duplicates it —
 * the provider's path prefix is kept exactly as given. Returns null when the
 * address is not https, embeds credentials, or points at a private network.
 */
export function normalizeBYOKBaseUrl(raw: string): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed.length > 500) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (isPrivateHost(url.hostname)) return null;
  if (url.search || url.hash) return null;

  let path = url.pathname.replace(/\/+$/, "");
  if (path.toLowerCase().endsWith("/chat/completions")) {
    path = path.slice(0, -"/chat/completions".length);
  }
  const origin = url.port ? `${url.protocol}//${url.hostname}:${url.port}` : url.origin;
  return `${origin}${path}`;
}

/** Hostname of the given base URL, for display ("将发送至 api.deepseek.com"). */
export function byokHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname;
  } catch {
    return baseUrl;
  }
}

/** True when the current origin is the user's own machine (local deployment). */
export function isLocalDeployment(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

/**
 * Validate a fully-built BYOK config from a request body.
 * Returns a plain (non-persisted) config object or null when invalid.
 */
export function validateBYOKConfig(input: unknown): BYOKConfig | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  if (typeof raw.apiKey !== "string" || !raw.apiKey.trim() || raw.apiKey.length > 400) {
    return null;
  }
  if (typeof raw.model !== "string" || !raw.model.trim() || raw.model.length > 200) {
    return null;
  }
  if (typeof raw.baseUrl !== "string") return null;
  const baseUrl = normalizeBYOKBaseUrl(raw.baseUrl);
  if (!baseUrl) return null;
  const provider: BYOKProvider =
    raw.provider === "deepseek" || raw.provider === "openai-compatible"
      ? raw.provider
      : // DeepSeek official hosts can safely default to the tuned client;
        // anything else is treated as OpenAI-compatible.
        byokHost(baseUrl) === "api.deepseek.com"
          ? "deepseek"
          : "openai-compatible";
  return { provider, model: raw.model.trim(), baseUrl, apiKey: raw.apiKey.trim() };
}

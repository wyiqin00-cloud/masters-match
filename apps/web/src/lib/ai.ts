import { generateText, Output, type LanguageModel } from "ai";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { z } from "zod";
import { validateBYOKConfig, type BYOKConfig } from "./ai-byok";

export type AIProvider = "deepseek" | "openai-compatible";

export interface AIConfig {
  provider: AIProvider;
  model: string;
  apiKey: string;
  baseUrl?: string;
  displayName: string;
}

export type AIStatusReason =
  | "missing_api_key"
  | "missing_base_url"
  | "invalid_provider";

export interface AIPublicStatus {
  available: boolean;
  provider: AIProvider | null;
  model: string | null;
  displayName: string | null;
  reason: AIStatusReason | null;
}

const DEFAULT_MODELS: Record<AIProvider, string> = {
  deepseek: "deepseek-chat",
  "openai-compatible": "gpt-4o-mini",
};

const PROVIDER_ALIASES: Record<string, AIProvider> = {
  deepseek: "deepseek",
  "openai-compatible": "openai-compatible",
  openai_compatible: "openai-compatible",
  "openai-compatible-provider": "openai-compatible",
  compatible: "openai-compatible",
  openai: "openai-compatible",
};

interface ResolvedAIConfig {
  config: AIConfig | null;
  status: AIPublicStatus;
}

function resolveAIConfig(): ResolvedAIConfig {
  const explicitProvider = process.env.AI_PROVIDER?.trim();
  let provider: AIProvider = "deepseek";
  if (explicitProvider) {
    const normalized = PROVIDER_ALIASES[explicitProvider.toLowerCase()];
    if (!normalized) {
      return {
        config: null,
        status: {
          available: false,
          provider: null,
          model: null,
          displayName: null,
          reason: "invalid_provider",
        },
      };
    }
    provider = normalized;
  }

  const legacyDeepSeek = provider === "deepseek";
  const apiKey =
    process.env.AI_API_KEY?.trim() ||
    (legacyDeepSeek ? process.env.DEEPSEEK_API_KEY?.trim() : "") ||
    "";
  if (!apiKey) {
    return {
      config: null,
      status: {
        available: false,
        provider: null,
        model: null,
        displayName: null,
        reason: "missing_api_key",
      },
    };
  }

  const model =
    process.env.AI_MODEL?.trim() ||
    (legacyDeepSeek ? process.env.DEEPSEEK_MODEL?.trim() : "") ||
    DEFAULT_MODELS[provider];
  const baseUrl =
    process.env.AI_BASE_URL?.trim() ||
    (legacyDeepSeek ? process.env.DEEPSEEK_BASE_URL?.trim() : "") ||
    undefined;

  if (provider === "openai-compatible" && !baseUrl) {
    return {
      config: null,
      status: {
        available: false,
        provider,
        model,
        displayName: null,
        reason: "missing_base_url",
      },
    };
  }

  const displayName =
    provider === "deepseek"
      ? `DeepSeek · ${model}`
      : `OpenAI 兼容接口 · ${model}`;

  return {
    config: { provider, model, apiKey, baseUrl, displayName },
    status: {
      available: true,
      provider,
      model,
      displayName,
      reason: null,
    },
  };
}

export function getAIConfig(): AIConfig | null {
  return resolveAIConfig().config;
}

export function isAIConfigured(): boolean {
  return resolveAIConfig().config !== null;
}

export function getAIPublicStatus(): AIPublicStatus {
  return resolveAIConfig().status;
}

function createModel(config: AIConfig): LanguageModel {
  const request: typeof fetch = (input, init) =>
    fetch(input, { ...init, redirect: "error", cache: "no-store" });
  if (config.provider === "deepseek") {
    const provider = createDeepSeek({
      fetch: request,
      apiKey: config.apiKey,
      baseURL: config.baseUrl,
    });
    return provider(config.model);
  }
  const provider = createOpenAICompatible({
    fetch: request,
    name: "openai-compatible",
    apiKey: config.apiKey,
    baseURL: config.baseUrl!,
  });
  return provider.chatModel(config.model);
}

export interface AICallMeta {
  provider: AIProvider;
  model: string;
  displayName: string;
}

export interface AITextOptions {
  system?: string;
  prompt: string;
  temperature?: number;
  timeoutMs?: number;
}

export async function generateAIText(
  options: AITextOptions
): Promise<AICallMeta & { text: string }> {
  const config = getAIConfig();
  if (!config) throw new AIUnavailableError();
  return generateAITextWith(config, options);
}

export interface AIObjectOptions<S extends z.ZodTypeAny> extends AITextOptions {
  schema: S;
}

export async function generateAIObject<S extends z.ZodTypeAny>(
  options: AIObjectOptions<S>
): Promise<AICallMeta & { object: z.infer<S> }> {
  const config = getAIConfig();
  if (!config) throw new AIUnavailableError();
  return generateAIObjectWith(config, options);
}

// ──────────────────────────────────────────────────────────
// BYOK（自带密钥，#63）：调用方显式传入当次使用的模型配置。
// 服务商配置来自请求体而非环境变量；密钥只在当次请求的内存中出现，
// 不落盘、不打日志。失败绝不回退到部署默认模型。
// ──────────────────────────────────────────────────────────

/**
 * Turn a request-body `byok` payload into a validated AIConfig.
 * Returns null when absent/invalid — callers then fall back to the
 * deployment default, EXCEPT in explicit BYOK mode where the request
 * must be refused instead (never silently swap credentials).
 */
export function resolveBYOKOverride(input: unknown): AIConfig | null {
  const cfg: BYOKConfig | null = validateBYOKConfig(input);
  if (!cfg) return null;
  return {
    provider: cfg.provider,
    model: cfg.model,
    apiKey: cfg.apiKey,
    baseUrl: cfg.baseUrl,
    displayName: `个人模型 · ${cfg.model}`,
  };
}

export async function generateAITextWith(
  config: AIConfig,
  options: AITextOptions
): Promise<AICallMeta & { text: string }> {
  const result = await generateText({
    model: createModel(config),
    system: options.system,
    prompt: options.prompt,
    temperature: options.temperature,
    abortSignal: AbortSignal.timeout(options.timeoutMs ?? 15000),
    maxRetries: 0,
  });
  const text = result.text?.trim();
  if (!text) throw new AIEmptyOutputError();
  return {
    text,
    provider: config.provider,
    model: config.model,
    displayName: config.displayName,
  };
}

export async function generateAIObjectWith<S extends z.ZodTypeAny>(
  config: AIConfig,
  options: AIObjectOptions<S>
): Promise<AICallMeta & { object: z.infer<S> }> {
  const result = await generateText({
    model: createModel(config),
    system: options.system,
    prompt: options.prompt,
    temperature: options.temperature,
    output: Output.object({ schema: options.schema }),
    abortSignal: AbortSignal.timeout(options.timeoutMs ?? 15000),
    maxRetries: 0,
  });
  const object = result.output as z.infer<S> | undefined;
  if (object === undefined || object === null) throw new AIEmptyOutputError();
  return {
    object,
    provider: config.provider,
    model: config.model,
    displayName: config.displayName,
  };
}

export class AIUnavailableError extends Error {
  constructor(message = "默认模型未配置") {
    super(message);
    this.name = "AIUnavailableError";
  }
}

export class AIEmptyOutputError extends Error {
  constructor(message = "模型未返回有效内容") {
    super(message);
    this.name = "AIEmptyOutputError";
  }
}

export function classifyAIError(err: unknown): {
  code: "timeout" | "invalid_output" | "unavailable" | "failed";
  label: string;
} {
  const name = (err as { name?: string } | null)?.name ?? "";
  const message =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const text = `${name} ${message}`;
  if (/NoObjectGenerated|TypeValidation|JSONParse|AIEmptyOutput|invalid.*json|json.*invalid|schema/i.test(text)) {
    return {
      code: "invalid_output",
      label: "模型返回内容无效（缺少必要字段、内容为空或不是有效 JSON）",
    };
  }
  if (/Timeout|Abort|timeout|aborted/i.test(text)) {
    return { code: "timeout", label: "模型服务超时" };
  }
  if (/AIUnavailable|missing_api_key|missing_base_url|default model/i.test(text)) {
    return { code: "unavailable", label: "默认模型未配置" };
  }
  return { code: "failed", label: "模型调用失败" };
}

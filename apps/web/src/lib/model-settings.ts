/**
 * 客户端模型设置（#63）。
 *
 * 三种模式（与本机/服务器部署无关，同一个「设置 → AI 模型」页）：
 * - default  使用当前部署配置的默认模型（无需密钥）
 * - personal 使用自己的模型（BYOK）
 * - rules    仅使用规则匹配，不调用任何模型
 *
 * 存储约定：
 * - 非敏感配置（模式 / 服务商 / 模型 ID / 规范化地址 / 同意转发的域名）按站点
 *   存 localStorage；地址持久化前已剔除凭据。
 * - 个人 API 密钥只保存在当前标签页的运行内存（模块级变量）：站内切换页面
 *   继续可用，刷新、关闭或新开标签页后需要补填。
 * - 远程站点上转发密钥必须先获得用户对当前域名的明确同意；本地部署
 * （localhost）转发到自己的后端无需额外确认。
 */

"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_MODEL_SETTINGS,
  isLocalDeployment,
  normalizeBYOKBaseUrl,
  type BYOKConfig,
  type ModelSettingsPersisted,
} from "./ai-byok";

const STORAGE_KEY = "xunjin_model_settings_v1";
const MODEL_SETTINGS_EVENT = "xunjin-model-settings-changed";

/** Tab-memory API key — deliberately outside React state and persistence. */
let memoryKey: string | null = null;
let keyTarget = "";

function readPersisted(): ModelSettingsPersisted {
  if (typeof window === "undefined") return DEFAULT_MODEL_SETTINGS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_MODEL_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ModelSettingsPersisted>;
    const merged: ModelSettingsPersisted = {
      ...DEFAULT_MODEL_SETTINGS,
      ...parsed,
      mode:
        parsed.mode === "personal" || parsed.mode === "rules" || parsed.mode === "default"
          ? parsed.mode
          : DEFAULT_MODEL_SETTINGS.mode,
    };
    // Never persist or reuse a base URL that carries credentials or is invalid.
    merged.baseUrl = normalizeBYOKBaseUrl(merged.baseUrl) ?? "";
    return merged;
  } catch {
    return DEFAULT_MODEL_SETTINGS;
  }
}

function writePersisted(next: ModelSettingsPersisted): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // storage full or disabled — settings stay for this session only
  }
  window.dispatchEvent(new CustomEvent(MODEL_SETTINGS_EVENT));
}

export function getModelSettings(): ModelSettingsPersisted {
  return readPersisted();
}

export function saveModelSettings(patch: Partial<ModelSettingsPersisted>): void {
  const next: ModelSettingsPersisted = { ...readPersisted(), ...patch };
  if (next.baseUrl) {
    const normalized = normalizeBYOKBaseUrl(next.baseUrl);
    next.baseUrl = normalized ?? "";
  }
  if (memoryKey && keyTarget !== next.baseUrl) clearModelKey();
  writePersisted(next);
}

export function getModelKey(): string {
  return keyTarget === readPersisted().baseUrl ? memoryKey ?? "" : "";
}

/** Store the key in tab memory only. Never persisted, never logged. */
export function setModelKey(key: string): void {
  keyTarget = readPersisted().baseUrl;
  memoryKey = key && keyTarget ? key.trim() : null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(MODEL_SETTINGS_EVENT));
  }
}

export function clearModelKey(): void {
  memoryKey = null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(MODEL_SETTINGS_EVENT));
  }
}

/** The user has allowed *this* site's hostname to relay their key. */
export function hasRelayConsent(settings: ModelSettingsPersisted): boolean {
  if (typeof window === "undefined") return false;
  if (isLocalDeployment()) return true;
  return (
    Boolean(settings.relayConsentHost) &&
    window.location.hostname === settings.relayConsentHost
  );
}

export function grantRelayConsent(): void {
  if (typeof window === "undefined") return;
  const current = readPersisted();
  if (current.relayConsentHost !== window.location.hostname) {
    writePersisted({ ...current, relayConsentHost: window.location.hostname });
  }
}

export function revokeRelayConsent(): void {
  const current = readPersisted();
  if (current.relayConsentHost !== undefined) {
    writePersisted({ ...current, relayConsentHost: undefined });
  }
}

export type AIBlockedReason = "key" | "consent";

/** Everything a feature route needs to know about the active AI mode (#63). */
export type AIRequestParams =
  | { useRemoteAI: false }
  | { useRemoteAI: true; byok?: BYOKConfig }
  | { useRemoteAI: false; blocked: AIBlockedReason };

/** Type guard for the blocked member — TS `in` narrowing misses it here. */
export function isAIBlockedRequest(
  p: AIRequestParams
): p is { useRemoteAI: false; blocked: AIBlockedReason } {
  return typeof (p as { blocked?: unknown }).blocked === "string";
}

/** User-facing explanation when personal mode cannot run (#63). */
export function aiBlockedMessage(reason: AIBlockedReason): string {
  return reason === "key"
    ? "当前是「使用自己的模型」模式，但本标签页缺少可用的密钥或配置：请到「设置 → AI 模型」补填后再试。"
    : "浏览器无法直连你的模型服务：请到「设置 → AI 模型」确认「通过当前站点连接」，或改用其他模式。";
}

/**
 * Per-request AI parameters derived from the active mode (#63):
 * - rules            → useRemoteAI:false, feature routes stay deterministic
 * - default          → useRemoteAI:true (deployment model)
 * - personal, key ok → useRemoteAI:true + byok config for this call only
 * - personal, blocked→ useRemoteAI:false + blocked reason so the caller can
 *   surface a prompt instead of silently downgrading to a different model.
 */
export function buildAIRequestBase(path: "site" | "browser-direct" = "site"): AIRequestParams {
  const settings = readPersisted();
  if (settings.mode === "rules") return { useRemoteAI: false };
  if (settings.mode === "default") return { useRemoteAI: true };

  // personal mode
  const key = getModelKey();
  if (!key) return { useRemoteAI: false, blocked: "key" };
  if (path === "site" && !hasRelayConsent(settings)) return { useRemoteAI: false, blocked: "consent" };
  const baseUrl = normalizeBYOKBaseUrl(settings.baseUrl);
  if (!baseUrl || !settings.model) return { useRemoteAI: false, blocked: "key" };
  return {
    useRemoteAI: true,
    byok: {
      provider: settings.provider,
      model: settings.model,
      baseUrl,
      apiKey: key,
    },
  };
}

/** React hook over the settings + in-memory key, updated via custom events. */
export function useModelSettings(): {
  settings: ModelSettingsPersisted;
  keyPresent: boolean;
  relayConsent: boolean;
  refresh: () => void;
} {
  const [snapshot, setSnapshot] = useState(() => ({
    settings: readPersisted(),
    keyPresent: Boolean(getModelKey()),
  }));

  const refresh = useCallback(() => {
    setSnapshot({
      settings: readPersisted(),
      keyPresent: Boolean(getModelKey()),
    });
  }, []);

  useEffect(() => {
    const onChange = () => refresh();
    window.addEventListener(MODEL_SETTINGS_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(MODEL_SETTINGS_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, [refresh]);

  return {
    settings: snapshot.settings,
    keyPresent: snapshot.keyPresent,
    relayConsent: hasRelayConsent(snapshot.settings),
    refresh,
  };
}

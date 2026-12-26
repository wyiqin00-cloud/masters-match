"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  PROVIDER_PRESETS,
  byokHost,
  isLocalDeployment,
  normalizeBYOKBaseUrl,
  type BYOKProvider,
  type ModelSettingsPersisted,
} from "@/lib/ai-byok";
import type { AIPublicStatus } from "@/lib/ai";
import {
  clearModelKey,
  getModelKey,
  getModelSettings,
  grantRelayConsent,
  hasRelayConsent,
  revokeRelayConsent,
  saveModelSettings,
  setModelKey,
  useModelSettings,
} from "@/lib/model-settings";
import { cn } from "@/lib/utils";

type Mode = ModelSettingsPersisted["mode"];

export default function SettingsPage() {
  const { settings, keyPresent, relayConsent, refresh } = useModelSettings();
  const [defaultStatus, setDefaultStatus] = useState<AIPublicStatus | null>(null);
  const [hadSavedSettings] = useState(() => {
    try {
      return typeof window !== "undefined" && Boolean(window.localStorage.getItem("xunjin_model_settings_v1"));
    } catch {
      return false;
    }
  });

  const [providerDraft, setProviderDraft] = useState<BYOKProvider>(settings.provider);
  const [baseUrlDraft, setBaseUrlDraft] = useState(settings.baseUrl);
  const [modelDraft, setModelDraft] = useState(settings.model);
  const [keyDraft, setKeyDraft] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<
    { ok: boolean; message: string; via: "direct" | "relay" | "error" } | null
  >(null);
  const [modelList, setModelList] = useState<string[] | null>(null);
  const [modelFilter, setModelFilter] = useState("");
  const [listBusy, setListBusy] = useState(false);

  const normalizedBase = useMemo(
    () => normalizeBYOKBaseUrl(baseUrlDraft),
    [baseUrlDraft]
  );
  const effectiveKey = normalizedBase === settings.baseUrl ? getModelKey() : "";

  useEffect(() => {
    let alive = true;
    fetch("/api/model-status")
      .then((r) => r.json())
      .then((data: { defaultModel: AIPublicStatus }) => {
        if (alive) setDefaultStatus(data.defaultModel);
      })
      .catch(() => {
        if (alive) setDefaultStatus(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  // First visit with no saved choice and no deployment default → rules (#63).
  useEffect(() => {
    if (defaultStatus && !hadSavedSettings && !defaultStatus.available && getModelSettings().mode === "default") {
      saveModelSettings({ mode: "rules" });
    }
  }, [defaultStatus, hadSavedSettings]);

  const chooseMode = useCallback(
    (mode: Mode) => {
      saveModelSettings({ mode });
      refresh();
    },
    [refresh]
  );

  const patchPersonal = useCallback(
    (patch: Partial<ModelSettingsPersisted>) => {
      saveModelSettings(patch);
      refresh();
    },
    [refresh]
  );

  /** Connection test: browser-direct first; relay only after explicit consent. */
  const runTest = useCallback(async () => {
    if (!normalizedBase || !modelDraft.trim() || !effectiveKey) {
      setTestResult({
        ok: false,
        message: "请先填写接口地址、模型 ID 与 API 密钥。",
        via: "error",
      });
      return;
    }
    setTestResult(null);

    // 1) Browser-direct attempt — key never reaches this site's server.
    try {
      const res = await fetch(`${normalizedBase}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${effectiveKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: modelDraft.trim(),
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 5,
          stream: false,
        }),
        redirect: "error", cache: "no-store", credentials: "omit",
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) {
        setTestResult({
          ok: true,
          via: "direct",
          message: `直连成功：浏览器已直接连上 ${byokHost(normalizedBase)}，密钥未经过本站服务器。`,
        });
        return;
      }
      // A real provider response (401/403/404/429…) means direct works and
      // the config is wrong — never silently retry over another path (#63).
      const status = res.status;
      setTestResult({
        ok: false,
        via: "direct",
        message:
          status === 401 || status === 403
            ? "服务商拒绝了该密钥（401/403）。请核对密钥后重试。"
            : `服务商返回 ${status}。请核对模型 ID 与地址后重试。`,
      });
      return;
    } catch (error) {
      if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) {
        setTestResult({ ok: false, via: "error", message: "连接超时，请核对服务地址后重试。" });
        return;
      }
      // Only connection failures can use an explicitly approved relay.
    }

    // 2) Relay through this site — only with the user's explicit consent.
    const consentOk = hasRelayConsent(getModelSettings());
    if (!consentOk) {
      setTestResult({
        ok: false,
        via: "error",
        message: `浏览器无法直连 ${byokHost(normalizedBase)}（服务商未开放网页直连）。如需通过当前站点 ${window.location.hostname} 转发，请先勾选下方「通过当前站点连接」。`,
      });
      return;
    }
    try {
      const res = await fetch("/api/byok/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          byok: {
            provider: providerDraft,
            model: modelDraft.trim(),
            baseUrl: normalizedBase,
            apiKey: effectiveKey,
          },
        }),
      });
      const data = await res.json();
      setTestResult({
        ok: Boolean(data.ok),
        via: "relay",
        message: data.ok
          ? `转发连接成功：${data.model} @ ${data.host}（${data.latencyMs}ms）。密钥仅用于当次请求，不在服务器留存。`
          : String(data.error ?? "连接测试失败。"),
      });
    } catch {
      setTestResult({
        ok: false,
        via: "error",
        message: "连接测试请求失败，请稍后重试。",
      });
    }
  }, [effectiveKey, modelDraft, normalizedBase, providerDraft]);

  /** Model list: browser-direct first, relay fallback with consent. */
  const fetchModels = useCallback(async () => {
    if (!normalizedBase || !effectiveKey) return;
    setListBusy(true);
    try {
      const direct = await fetch(`${normalizedBase}/models`, {
        headers: { Authorization: `Bearer ${effectiveKey}` },
        redirect: "error", cache: "no-store", credentials: "omit",
        signal: AbortSignal.timeout(10_000),
      })
        .then((r) => (r.ok ? r.json() : { data: [] }))
        .catch((error) => error instanceof TypeError ? null : { data: [] });
      const parseIds = (data: unknown): string[] => {
        const arr = (data as { data?: Array<{ id?: string }> })?.data;
        return Array.isArray(arr)
          ? arr.map((m) => (typeof m?.id === "string" ? m.id : "")).filter(Boolean)
          : [];
      };
      let ids = parseIds(direct);
      if (direct === null && hasRelayConsent(getModelSettings())) {
        const res = await fetch("/api/byok/models", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ baseUrl: normalizedBase, apiKey: effectiveKey }),
        });
        const data = await res.json();
        ids = Array.isArray(data?.models) ? data.models : [];
      }
      setModelList(ids.slice(0, 200));
    } finally {
      setListBusy(false);
    }
  }, [effectiveKey, normalizedBase]);

  const filteredModels = useMemo(() => {
    if (!modelList) return [];
    const q = modelFilter.trim().toLowerCase();
    return q ? modelList.filter((m) => m.toLowerCase().includes(q)) : modelList;
  }, [modelList, modelFilter]);

  const defaultRemoved =
    settings.mode === "default" && defaultStatus !== null && !defaultStatus.available;

  return (
    <div className="max-w-[900px] mx-auto px-4 sm:px-6 pb-20">
      {/* Header */}
      <div className="pt-8 pb-6 border-b border-rule">
        <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-brass mb-1.5">
          Settings · AI Model
        </div>
        <h1 className="font-serif text-[30px] text-ink leading-tight">设置 · AI 模型</h1>
        <p className="text-[13px] text-ink-secondary mt-1.5 max-w-[640px]">
          本机或团队部署共用同一页设置：只选模型或规则，无需理解部署方式。密钥与资料去向见每项说明。
        </p>
      </div>

      {defaultRemoved && (
        <div className="mt-6 p-3.5 bg-status-failBg border border-status-fail/25 rounded-[4px] text-[13px] text-status-fail flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            当前部署已移除默认模型，你此前选择的「使用默认模型」暂不可用，已按约定继续使用规则匹配；你的个人模型配置仍保留。
          </span>
        </div>
      )}

      {/* Mode cards */}
      <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-4">
        {defaultStatus?.available && (
          <ModeCard
            active={settings.mode === "default"}
            title="使用默认模型"
            icon={<Sparkles className="w-4 h-4" />}
            description={defaultStatus.displayName + " · 由当前部署的后端调用，无需个人密钥。"}
            onClick={() => chooseMode("default")}
          />
        )}
        <ModeCard
          active={settings.mode === "personal"}
          title="使用自己的模型"
          icon={<KeyRound className="w-4 h-4" />}
          description="自带服务商与 API 密钥（BYOK），费用由个人账户承担。密钥仅保存在当前标签页内存。"
          onClick={() => chooseMode("personal")}
        />
        <ModeCard
          active={settings.mode === "rules" || defaultRemoved}
          title="仅使用规则匹配"
          icon={<ShieldCheck className="w-4 h-4" />}
          description="不调用任何模型。保留规则匹配、背景试算与模板解释；依赖模型的工具会在输入前说明不可用。"
          onClick={() => chooseMode("rules")}
        />
      </div>

      {/* Personal mode configuration */}
      {settings.mode === "personal" && (
        <section className="mt-8 vellum-card p-6 rounded-[4px] space-y-5">
          <div className="flex items-baseline justify-between pb-3 border-b border-rule">
            <h2 className="font-serif text-[20px] text-ink">个人模型配置</h2>
            <span className="text-[11.5px] text-ink-faint">
              仅保存地址与模型 ID；密钥不落盘
            </span>
          </div>

          {/* Provider */}
          <div>
            <div className="text-[12px] text-ink-secondary mb-1.5">常用服务</div>
            <div className="flex flex-wrap gap-2">
              {PROVIDER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    clearModelKey();
                    setKeyDraft("");
                    setProviderDraft(preset.id);
                    if (preset.baseUrl) setBaseUrlDraft(preset.baseUrl);
                    if (preset.recommendedModel) setModelDraft(preset.recommendedModel);
                    setModelList(null);
                    patchPersonal({
                      provider: preset.id,
                      ...(preset.baseUrl
                        ? { baseUrl: preset.baseUrl }
                        : {}),
                      ...(preset.recommendedModel
                        ? { model: preset.recommendedModel }
                        : {}),
                    });
                  }}
                  className={cn(
                    "px-3 py-1.5 text-[12.5px] rounded-full border transition-colors",
                    providerDraft === preset.id
                      ? "bg-oxford text-paper-light border-oxford"
                      : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Base URL */}
          <div>
            <label htmlFor="byok-base-url" className="block text-[12px] text-ink-secondary mb-1.5">
              接口地址（OpenAI 兼容基础地址或完整对话地址）
            </label>
            <input
              id="byok-base-url"
              value={baseUrlDraft}
              onChange={(e) => {
                if (normalizeBYOKBaseUrl(e.target.value) !== settings.baseUrl) {
                  clearModelKey();
                  setKeyDraft("");
                  setTestResult(null);
                }
                setBaseUrlDraft(e.target.value);
                setModelList(null);
              }}
              onBlur={() => {
                const normalized = normalizeBYOKBaseUrl(baseUrlDraft);
                if (normalized) {
                  setBaseUrlDraft(normalized);
                  patchPersonal({ baseUrl: normalized });
                }
              }}
              placeholder="https://api.deepseek.com 或 https://example.com/team/v1"
              className="w-full h-9 px-3 text-[13px] bg-paper-card border border-rule rounded-[3px] focus:outline-none focus:border-oxford"
            />
            <div className="text-[11.5px] mt-1">
              {baseUrlDraft.trim() === "" ? (
                <span className="text-ink-faint">识别结果会显示在这里；不会重复追加 /v1。</span>
              ) : normalizedBase ? (
                <span className="text-status-pass">
                  已识别基础地址：{normalizedBase}
                </span>
              ) : (
                <span className="text-status-fail">
                  地址无效：需要 https，不能携带用户名密码或指向内网。
                </span>
              )}
            </div>
          </div>

          {/* Model picker */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="byok-model" className="text-[12px] text-ink-secondary">
                模型 ID
              </label>
              <button
                type="button"
                onClick={fetchModels}
                disabled={listBusy || !normalizedBase || !effectiveKey}
                className="text-[12px] text-oxford hover:underline disabled:text-ink-faint disabled:no-underline flex items-center gap-1"
              >
                <RefreshCw className={cn("w-3 h-3", listBusy && "animate-spin")} />
                获取模型列表
              </button>
            </div>
            <input
              id="byok-model"
              value={modelDraft}
              onChange={(e) => {
                setModelDraft(e.target.value);
                patchPersonal({ model: e.target.value.trim() });
              }}
              placeholder="如 deepseek-chat，可直接填写"
              className="w-full h-9 px-3 text-[13px] bg-paper-card border border-rule rounded-[3px] focus:outline-none focus:border-oxford"
            />
            {modelList && modelList.length > 0 && (
              <div className="mt-2 p-2.5 bg-paper border border-rule rounded-[3px] max-h-44 overflow-y-auto">
                <input
                  value={modelFilter}
                  onChange={(e) => setModelFilter(e.target.value)}
                  placeholder="筛选模型…"
                  className="w-full h-7 px-2.5 mb-2 text-[12px] bg-paper-card border border-rule rounded-full"
                />
                <div className="flex flex-wrap gap-1.5">
                  {filteredModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setModelDraft(m);
                        patchPersonal({ model: m });
                      }}
                      className={cn(
                        "px-2.5 py-1 text-[12px] rounded-full border transition-colors",
                        modelDraft === m
                          ? "bg-oxford text-paper-light border-oxford"
                          : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                      )}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* API key */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="byok-key" className="text-[12px] text-ink-secondary">
                API 密钥
              </label>
              <div className="flex items-center gap-2 text-[11.5px]">
                <span className="text-ink-faint">
                  {keyPresent ? "本标签页已持有密钥" : "未保存密钥"}
                </span>
                {keyPresent && (
                  <button
                    type="button"
                    onClick={() => {
                      clearModelKey();
                      setKeyDraft("");
                      refresh();
                    }}
                    className="text-status-fail hover:underline"
                  >
                    清除密钥
                  </button>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <input
                id="byok-key"
                type={showKey ? "text" : "password"}
                value={keyDraft}
                onChange={(e) => {
                  setKeyDraft(e.target.value);
                  setModelKey(e.target.value);
                  refresh();
                }}
                placeholder="sk-…（仅存当前标签页内存，站内切页可用，刷新后需补填）"
                autoComplete="off"
                className="flex-1 h-9 px-3 text-[13px] bg-paper-card border border-rule rounded-[3px] font-mono focus:outline-none focus:border-oxford"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? "隐藏密钥" : "显示密钥"}
                className="h-9 px-3 border border-rule bg-paper-card rounded-[3px] text-ink-secondary hover:text-ink"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <div className="text-[11.5px] text-ink-faint mt-1">
              密钥只保存在当前标签页的运行内存：站内切页可继续使用；刷新、关闭或新开标签页后需补填。清除密钥后依赖模型的功能会先提示，不会自动改用默认模型。
            </div>
          </div>

          {/* Relay consent (remote deployments only) */}
          {!isLocalDeployment() && (
            <div
              className={cn(
                "p-3.5 rounded-[4px] border text-[12.5px]",
                relayConsent
                  ? "bg-status-passBg border-status-pass/25 text-ink-secondary"
                  : "bg-paper border-rule-strong text-ink-secondary"
              )}
            >
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-status-pass" />
                <div className="flex-1">
                  {relayConsent ? (
                    <>
                      <div>
                        你已同意通过当前站点
                        <strong className="mx-1 text-ink">{window.location.hostname}</strong>
                        转发个人密钥（仅当次请求内存使用，不落盘）。浏览器直连可用时优先直连。
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          revokeRelayConsent();
                          refresh();
                        }}
                        className="mt-1 text-status-fail hover:underline"
                      >
                        撤回同意
                      </button>
                    </>
                  ) : (
                    <>
                      <div>
                        部分服务商不允许浏览器直连。若测试显示无法直连，可同意
                        「通过当前站点
                        <strong className="mx-1 text-ink">{window.location.hostname}</strong>
                        连接」：密钥仅用于当次请求的内存转发，本站不保存、不重复追加路径。拒绝时不会转发。
                      </div>
                      <label className="mt-1.5 flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          onChange={(e) => {
                            if (e.target.checked) {
                              grantRelayConsent();
                              refresh();
                            }
                          }}
                          className="accent-oxford"
                        />
                        <span>
                          我已看清当前站点域名，同意在无法直连时通过当前站点连接
                        </span>
                      </label>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Test */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setTestBusy(true);
                void runTest().finally(() => setTestBusy(false));
              }}
              disabled={testBusy}
              className="h-10 px-5 bg-oxford text-paper-light rounded-[4px] text-[13px] font-medium hover:bg-oxford-hover disabled:opacity-45 flex items-center gap-2 transition-colors"
            >
              {testBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              {testBusy ? "正在测试…" : "测试并启用"}
            </button>
            {testResult && (
              <span
                className={cn(
                  "text-[12.5px] flex items-start gap-1.5",
                  testResult.ok ? "text-status-pass" : "text-status-fail"
                )}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0" />
                )}
                {testResult.message}
              </span>
            )}
          </div>
        </section>
      )}

      {/* Rules mode explanation */}
      {settings.mode === "rules" && (
        <section className="mt-8 vellum-card p-6 rounded-[4px] text-[13px] text-ink-secondary leading-relaxed">
          <h2 className="font-serif text-[20px] text-ink mb-2">仅使用规则匹配</h2>
          <p>
            保存后，本站不会调用任何模型（包括部署默认模型）：顾问对话、诊断解释、申请工具与简历拆分都会退回
            规则/模板路径或明确提示「模型功能不可用」。规则匹配、背景试算与初筛清单不受影响。
            PDF 解析等本站后端完成的步骤会在提交前说明。
          </p>
        </section>
      )}
    </div>
  );
}

function ModeCard({
  active,
  disabled,
  title,
  icon,
  description,
  onClick,
}: {
  active: boolean;
  disabled?: boolean;
  title: string;
  icon: React.ReactNode;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        "text-left p-5 rounded-[4px] border transition-colors",
        active
          ? "border-oxford bg-oxford-soft/50 shadow-sm"
          : "border-rule bg-paper-card hover:border-oxford",
        disabled && "opacity-50 cursor-not-allowed hover:border-rule"
      )}
    >
      <div className="flex items-center justify-between">
        <span className="font-serif text-[17px] text-ink flex items-center gap-2">
          {icon}
          {title}
        </span>
        <span
          className={cn(
            "w-4 h-4 rounded-full border flex items-center justify-center",
            active ? "border-oxford" : "border-rule-strong"
          )}
        >
          {active && <span className="w-2 h-2 rounded-full bg-oxford" />}
        </span>
      </div>
      <p className="text-[12px] text-ink-secondary mt-2 leading-relaxed">{description}</p>
    </button>
  );
}

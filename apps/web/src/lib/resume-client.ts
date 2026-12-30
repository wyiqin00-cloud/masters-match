/**
 * 浏览器端简历读取与模式感知提取（#72）。
 *
 * 三个入口（个人档案 / 顾问对话 / 背景沙盘）共用本模块：
 * - 文件一律在浏览器本地读取：TXT / MD 直接读取，文字版 PDF 用 PDF.js
 *   在后台解析；文件原件始终留在本机，不上传本站服务器。
 * - 提取按「设置 → AI 模型」的模式分流：
 *   · 使用自己的模型：浏览器直连选定服务，只发送用户核对过的正文；
 *     密钥仅用于该服务鉴权，本站服务器收不到简历、结果或密钥。
 *     直连失败不回退到默认模型或本站转发。
 *   · 使用默认模型：把核对后的正文提交到本站后端解析（界面明示）。
 *   · 仅使用规则：本机规则/正则解析，不发起任何网络请求。
 * - 超长文本显式报错提示，不静默截断。
 */

"use client";

import { byokHost, type BYOKConfig } from "./ai-byok";
import {
  EXTRACTION_SYSTEM_PROMPT,
  extractedProfileSchema,
  fallbackRegexExtract,
  mapExtractedProfile,
} from "./resume-core";
import {
  aiBlockedMessage,
  buildAIRequestBase,
  isAIBlockedRequest,
} from "./model-settings";
import type { StudentProfile } from "./types";

export const MAX_RESUME_BYTES = 8 * 1024 * 1024;
export const MAX_RESUME_CHARS = 20000;

export type ResumeReadKind = "pdf" | "text";

/** Read the resume text locally — the file never leaves this machine (#72). */
export async function readResumeFileInBrowser(
  file: File
): Promise<{ text: string; kind: ResumeReadKind }> {
  if (file.size > MAX_RESUME_BYTES) {
    throw new Error("文件请勿超过 8MB。");
  }
  const isPdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (isPdf) {
    const text = await extractPdfTextInBrowser(file);
    return { text, kind: "pdf" };
  }
  const text = await file.text();
  return { text, kind: "text" };
}

/** PDF.js runs in a dynamic import so it only loads when a PDF is chosen. */
async function extractPdfTextInBrowser(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url
  ).toString();

  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  try {
    const doc = await loadingTask.promise;
    const chunks: string[] = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      chunks.push(
        content.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ")
      );
    }
    return chunks.join("\n");
  } catch {
    throw new Error("无法在本机读取该 PDF。请使用无密码、可复制文字的 PDF 或粘贴正文。");
  } finally {
    await loadingTask.destroy();
  }
}

export type ExtractionVia = "browser-direct" | "site-api" | "local-regex";

export interface BrowserExtractionResult {
  profile: StudentProfile;
  provider: string;
  via: ExtractionVia;
  /** Receiving hostname for the disclosure line (#72). */
  host: string | null;
}

/**
 * Mode-aware extraction. Personal mode calls the provider directly from the
 * browser; failures throw — never silently downgraded to another model,
 * path, or the regex fallback (#72).
 */
export async function extractProfileModeAware(
  text: string
): Promise<BrowserExtractionResult> {
  const cleaned = text.trim();
  if (!cleaned || cleaned.length < 20) {
    throw new Error("未读取到足够的简历文字内容，请直接粘贴文本或选择文字版 PDF。");
  }
  if (cleaned.length > MAX_RESUME_CHARS) {
    throw new Error(
      `简历文字约 ${cleaned.length} 字，超过 ${MAX_RESUME_CHARS} 字上限。请删减与申请无关的内容（如课程明细、整段实习描述）后再试，系统不会静默截断。`
    );
  }

  const aiParams = buildAIRequestBase("browser-direct");
  if (isAIBlockedRequest(aiParams)) {
    throw new Error(aiBlockedMessage(aiParams.blocked));
  }

  if (aiParams.useRemoteAI === false) {
    // Rules-only mode: pure local regex, no network at all.
    return {
      profile: fallbackRegexExtract(cleaned),
      provider: "local-regex",
      via: "local-regex",
      host: null,
    };
  }

  if ("byok" in aiParams && aiParams.byok) {
    const result = await extractViaBrowserDirect(cleaned, aiParams.byok);
    if (result) return result;
    // direct connection refused by the provider host (CORS etc.) —
    // #72 explicitly replaces site-forwarding for resume import, so fail.
    throw new Error(
      "浏览器无法直连你的模型服务（服务商未开放网页直连）。按约定简历导入不走本站转发：请到「设置 → AI 模型」更换服务商/地址，或改用其他模式。"
    );
  }

  // Default model: the confirmed text goes to this deployment's backend.
  const res = await fetch("/api/extract-profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: cleaned }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "解析失败");
  return {
    profile: data.profile,
    provider: String(data.provider ?? "site-api"),
    via: "site-api",
    host: typeof window !== "undefined" ? window.location.hostname : null,
  };
}

/**
 * Browser-direct provider call. Returns null when the connection itself is
 * blocked (CORS/unreachable) so the caller can report it distinctly from a
 * provider-level error (auth/quota/invalid model), per #72: no path retry.
 */
async function extractViaBrowserDirect(
  cleaned: string,
  byok: BYOKConfig
): Promise<BrowserExtractionResult | null> {
  const url = `${byok.baseUrl.replace(/\/$/, "")}/chat/completions`;
  let res: Response;
  try {
    res = await fetch(url, {
      redirect: "error", credentials: "omit", cache: "no-store",
      method: "POST",
      headers: {
        Authorization: `Bearer ${byok.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: byok.model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
          { role: "user", content: cleaned },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    // A network failure is not permission to resend the text.
    return null;
  }

  if (res.status === 401 || res.status === 403) {
    throw new Error("服务商拒绝了该密钥（401/403）。请到「设置 → AI 模型」核对密钥。");
  }
  if (res.status === 404) {
    throw new Error("服务商返回 404：请核对模型 ID 与接口地址。");
  }
  if (res.status === 429) {
    throw new Error("服务商返回 429（额度或限流）。请稍后重试或检查个人账户额度。");
  }
  if (!res.ok) {
    throw new Error(`服务商返回 ${res.status}，解析未完成。`);
  }

  const payload = await res.json().catch(() => null);
  const content: string | null | undefined = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("模型未返回有效内容。");
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(content);
  } catch {
    throw new Error("模型返回内容无效（不是有效 JSON）。请重试或更换模型。");
  }
  const validated = extractedProfileSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error("模型返回字段不完整或数值超出范围。请重试或更换模型。");
  }
  const parsed = validated.data as unknown as Record<string, unknown>;
  const providerLabel = `browser-direct (${byok.model})`;
  return {
    profile: mapExtractedProfile(parsed, providerLabel),
    provider: providerLabel,
    via: "browser-direct",
    host: byokHost(byok.baseUrl),
  };
}

/** Disclosure line shown next to the send/extract action (#72). */
export function extractionReceiverNotice(
  via: ExtractionVia | "pending",
  host: string | null
): string {
  switch (via) {
    case "browser-direct":
      return `将下方文字直接发送至 ${host ?? "选定的模型服务"}，本站不接收简历和密钥。`;
    case "site-api":
      return `文字将提交到本站 ${host ?? "后端"}，由部署默认模型解析，不写入磁盘。`;
    case "local-regex":
      return "在本机用规则解析，不发送任何请求。";
    default:
      return "";
  }
}

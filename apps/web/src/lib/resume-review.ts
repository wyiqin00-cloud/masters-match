/**
 * 简历复核会话（#72 评审补充）。
 *
 * 选择文件只做浏览器本地读取（零网络请求）；正文先进入可编辑预览，
 * 显示当前模式的接收方说明；用户点「确认」后才按模式发送编辑后的
 * 文本，点「取消」直接丢弃（同样零请求）。三个入口共用同一状态机，
 * 保证「选文件、预览、编辑、取消」任何一步都不会把简历发给任何人。
 *
 * 会话本身是普通可订阅对象（不依赖 React），交互契约由单测直接驱动。
 */

"use client";

import { useRef, useSyncExternalStore } from "react";
import { byokHost } from "./ai-byok";
import { getModelSettings } from "./model-settings";
import {
  extractProfileModeAware,
  extractionReceiverNotice,
  readResumeFileInBrowser,
  type ExtractionVia,
  type ResumeReadKind,
} from "./resume-client";
import type { StudentProfile } from "./types";

export type ResumeReviewStatus = "idle" | "reading" | "reviewing" | "extracting";

export interface ResumeReviewState {
  status: ResumeReviewStatus;
  fileName: string | null;
  kind: ResumeReadKind | null;
  /** Editable text — exactly what will be sent on confirm (#72). */
  text: string;
  receiverNotice: string;
  error: string | null;
}

export interface ResumeReviewSession {
  getState(): ResumeReviewState;
  subscribe(listener: () => void): () => void;
  /** Local-only read. Zero network in every mode. */
  selectFile(file: File): Promise<void>;
  /** Discard the pending review. Zero network. */
  cancel(): void;
  /** Update the editable text shown in the preview. */
  setText(text: string): void;
  /**
   * Send the edited text per the active mode and hand back the extracted
   * profile. Only this step ever leaves the machine. Returns null and
   * returns to reviewing when the extraction fails.
   */
  confirm(): Promise<StudentProfile | null>;
}

const IDLE: ResumeReviewState = {
  status: "idle",
  fileName: null,
  kind: null,
  text: "",
  receiverNotice: "",
  error: null,
};

/** Receiver line for the mode active right now (#72). */
export function currentReceiverNotice(): string {
  const settings = getModelSettings();
  if (settings.mode === "rules") {
    return extractionReceiverNotice("local-regex", null);
  }
  if (settings.mode === "personal") {
    const host = settings.baseUrl ? byokHost(settings.baseUrl) : null;
    return extractionReceiverNotice("browser-direct", host) + " 模型 " + settings.model + " · " + settings.baseUrl;
  }
  return extractionReceiverNotice(
    "site-api",
    typeof window !== "undefined" ? window.location.hostname : null
  );
}

export function createResumeReviewSession(): ResumeReviewSession {
  let state: ResumeReviewState = { ...IDLE };
  let revision = 0;
  const listeners = new Set<() => void>();

  const setState = (patch: Partial<ResumeReviewState>) => {
    state = { ...state, ...patch };
    listeners.forEach((fn) => fn());
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async selectFile(file: File) {
      const current = ++revision;
      setState({ ...IDLE, status: "reading", fileName: file.name });
      try {
        // Local read only — no fetch happens here in any mode (#72).
        const { text, kind } = await readResumeFileInBrowser(file);
        if (current !== revision) return;
        if (!text.trim() || text.trim().length < 20) {
          setState({
            ...IDLE,
            error:
              "未读取到足够的文字内容（扫描版 PDF 无法识别）。请直接粘贴文本，或改用文字版 PDF。",
          });
          return;
        }
        setState({
          status: "reviewing",
          fileName: file.name,
          kind,
          text,
          receiverNotice: currentReceiverNotice(),
          error: null,
        });
      } catch (err) {
        if (current !== revision) return;
        setState({
          ...IDLE,
          error: err instanceof Error ? err.message : "文件读取失败",
        });
      }
    },

    cancel() {
      revision++;
      setState({ ...IDLE });
    },

    setText(text: string) {
      if (state.status !== "reviewing") return;
      setState({ text });
    },

    async confirm(): Promise<StudentProfile | null> {
      if (state.status !== "reviewing") return null;
      const receiverNotice = currentReceiverNotice();
      if (receiverNotice !== state.receiverNotice) {
        setState({ receiverNotice, error: "接收方或模型已变化，请核对上方说明后再次确认。" });
        return null;
      }
      const current = ++revision;
      const text = state.text;
      setState({ status: "extracting" });
      try {
        const result = await extractProfileModeAware(text);
        if (current !== revision) return null;
        const done = { ...IDLE };
        setState(done);
        return result.profile;
      } catch (err) {
        if (current !== revision) return null;
        // Back to reviewing so the user can edit and retry (#72); the
        // receiver line stays visible with the error.
        setState({
          status: "reviewing",
          error: err instanceof Error ? err.message : "解析失败",
        });
        return null;
      }
    },
  };
}

/** React binding for the shared review session. */
export function useResumeReview(): {
  session: ResumeReviewSession;
  state: ResumeReviewState;
} {
  const ref = useRef<ResumeReviewSession | null>(null);
  if (!ref.current) ref.current = createResumeReviewSession();
  const session = ref.current;
  const state = useSyncExternalStore(session.subscribe, session.getState, () => IDLE);
  return { session, state };
}

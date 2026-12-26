import { sanitizeUserInput } from "./guardrails";
import type {
  AgentProfileState,
  AgentStage,
  AgentTurnResponse,
  ChatMessage,
} from "./types";

export interface AgentTurnRequest {
  state: AgentProfileState;
  turnCount: number;
  lastAskedSlot?: string;
  lastUserMessage: string;
  history: { role: "user" | "assistant"; content: string }[];
  action?: "ask_lifestyle" | "skip_slot";
}

/** A /api/agent/turn call that did not produce a turn: non-2xx, network drop, or a malformed body. */
export class AgentTurnError extends Error {
  constructor(
    readonly status: number,
    readonly userMessage: string,
    readonly retryAfterSec: number | null = null
  ) {
    super(userMessage);
    this.name = "AgentTurnError";
  }
}

const STAGES: readonly AgentStage[] = ["intro", "core", "goals", "lifestyle", "results", "tools"];

export function isAgentTurnResponse(value: unknown): value is AgentTurnResponse {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<AgentTurnResponse>;
  return (
    typeof v.ack === "string" &&
    typeof v.stage === "string" &&
    STAGES.includes(v.stage as AgentStage) &&
    typeof v.next_action === "string" &&
    Array.isArray(v.questions) &&
    v.updated_slots !== null &&
    typeof v.updated_slots === "object" &&
    Array.isArray(v.skipped_slots)
  );
}

/** Last 8 chat bubbles in the shape /api/agent/turn expects (insight folded into the agent text). */
export function toAgentHistory(messages: ChatMessage[]): AgentTurnRequest["history"] {
  return messages.slice(-8).map((m) => ({
    role: m.role === "user" ? "user" : "assistant",
    content: m.insight ? `${m.text}\n${m.insight}` : m.text,
  }));
}

function retryAfterSeconds(res: Response): number | null {
  const raw = res.headers.get("retry-after");
  if (!raw) return null;
  const sec = parseInt(raw, 10);
  return Number.isFinite(sec) && sec > 0 ? sec : null;
}

function defaultMessageForStatus(status: number): string {
  if (status === 429) return "消息发得太快了，请稍等一下再发。";
  return "刚才没接上服务器，请再发一次。";
}

async function serverErrorText(res: Response): Promise<string> {
  const data: unknown = await res.json().catch(() => null);
  const error = (data as { error?: unknown } | null)?.error;
  return typeof error === "string" && error.trim() ? sanitizeUserInput(error, 80) : "";
}

/**
 * POST one conversation turn and validate the reply. Always throws AgentTurnError
 * instead of returning an error body, so callers can never apply `{ error }` as turn state.
 */
export async function requestAgentTurn(
  payload: AgentTurnRequest,
  fetchImpl: typeof fetch = fetch
): Promise<AgentTurnResponse> {
  let res: Response;
  try {
    res = await fetchImpl("/api/agent/turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new AgentTurnError(0, "网络好像断开了，请检查网络后再发一次。");
  }

  const retryAfterSec = retryAfterSeconds(res);
  if (!res.ok) {
    throw new AgentTurnError(
      res.status,
      (await serverErrorText(res)) || defaultMessageForStatus(res.status),
      retryAfterSec
    );
  }

  const data: unknown = await res.json().catch(() => null);
  if (!isAgentTurnResponse(data)) {
    throw new AgentTurnError(res.status, "对话返回异常，请再发一次。");
  }
  return data;
}

/** User-facing line for a failed turn. */
export function agentTurnErrorMessage(err: unknown): string {
  if (err instanceof AgentTurnError) {
    if (err.status === 429 && err.retryAfterSec !== null) {
      return `消息发得太快了，${err.retryAfterSec} 秒后再发一次。`;
    }
    return err.userMessage;
  }
  return "刚才没接上，请再发一次。";
}

import { getData } from "../data";
import { classifyFeeStatus } from "../fee-status";
import { evaluateRulesDeterministic } from "../rule-engine";
import { slotsToStudentProfile } from "./profile-parser";
import type { SlotKey } from "./types";

export const AGENT_TOOL_DEFINITIONS = [
  {
    type: "function" as const,
    function: {
      name: "search_programs",
      description:
        "在真实 1,051 条项目库中按地区、方向、关键词和预算检索项目，返回真实 programId、学费状态和门槛摘要。",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "学校名或项目名关键词，例如 LSE、Finance、金融" },
          region: {
            type: "string",
            enum: ["北美", "欧洲", "香港", "新加坡", "澳洲", "大陆"],
          },
          discipline: { type: "string", description: "例如 金融与投资、经济学、商业分析与量化、管理与商业、会计与税务" },
          budgetMaxWan: { type: "number", description: "学费预算上限（万元人民币）" },
          limit: { type: "number", description: "最多返回条数（1-6）" },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_program_detail",
      description: "根据真实 programId 查询项目官方要求、学费、截止状态与 sourceIds。",
      parameters: {
        type: "object",
        required: ["programId"],
        properties: {
          programId: { type: "string" },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "check_eligibility",
      description: "用确定性规则引擎核对当前学生槽位与某个真实项目的硬门槛匹配情况。",
      parameters: {
        type: "object",
        required: ["programId"],
        properties: {
          programId: { type: "string" },
        },
      },
    },
  },
];

export interface ToolExecResult {
  payload: Record<string, unknown>;
  citedProgramIds: string[];
}

/** One model tool call reduced to what the read-only tools need. */
export interface AgentToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export const MAX_TOOL_CALLS_PER_ROUND = 3;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseToolArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string") return isPlainObject(raw) ? raw : {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Normalize `message.tool_calls`: drop entries without a function name, give id-less
 * calls a stable id, and never trust `arguments` to be a JSON object. At most `maxCalls`
 * survive so a single round cannot fan out into an unbounded number of tool runs.
 */
export function normalizeToolCalls(
  raw: unknown,
  maxCalls = MAX_TOOL_CALLS_PER_ROUND
): AgentToolCall[] {
  if (!Array.isArray(raw)) return [];
  const calls: AgentToolCall[] = [];
  for (const [index, tc] of raw.entries()) {
    if (calls.length >= maxCalls) break;
    if (!isPlainObject(tc) || !isPlainObject(tc.function)) continue;
    const name = tc.function.name;
    if (typeof name !== "string" || !name.trim()) continue;
    calls.push({
      id: typeof tc.id === "string" && tc.id ? tc.id : `call_${index}`,
      name: name.trim(),
      args: parseToolArgs(tc.function.arguments),
    });
  }
  return calls;
}

export interface ToolRoundMessages {
  assistant: Record<string, unknown>;
  toolMessages: Record<string, unknown>[];
  citedProgramIds: string[];
}

/**
 * Run one round of read-only tool calls and build the assistant + tool messages for the
 * next model round. Every tool_call sent back has exactly one matching tool reply, even
 * when the model sent malformed arguments or a tool throws.
 */
export function runToolCalls(
  calls: AgentToolCall[],
  assistantContent: unknown,
  slots: Partial<Record<SlotKey, string>>
): ToolRoundMessages {
  const cited = new Set<string>();
  const toolMessages = calls.map((call) => {
    let payload: Record<string, unknown>;
    try {
      const result = executeAgentTool(call.name, call.args, slots);
      result.citedProgramIds.forEach((id) => cited.add(id));
      payload = result.payload;
    } catch {
      payload = { error: `工具执行失败: ${call.name}` };
    }
    return { role: "tool", tool_call_id: call.id, content: JSON.stringify(payload) };
  });

  return {
    assistant: {
      role: "assistant",
      content: assistantContent ?? null,
      tool_calls: calls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: JSON.stringify(call.args) },
      })),
    },
    toolMessages,
    citedProgramIds: Array.from(cited),
  };
}

export function executeAgentTool(
  name: string,
  args: Record<string, unknown>,
  slots: Partial<Record<SlotKey, string>>
): ToolExecResult {
  const { listItems, programById, rulesByProgram } = getData();

  if (name === "search_programs") {
    const query = String(args.query ?? "").trim().toLowerCase();
    const region = typeof args.region === "string" ? args.region : "";
    const discipline = typeof args.discipline === "string" ? args.discipline : "";
    const budgetMax =
      typeof args.budgetMaxWan === "number" && Number.isFinite(args.budgetMaxWan)
        ? args.budgetMaxWan
        : null;
    const limit = Math.min(6, Math.max(1, Number(args.limit ?? 5) || 5));

    const matched = listItems
      .filter((item) => {
        if (region && item.region !== region) return false;
        if (discipline && !item.discipline.includes(discipline)) return false;
        if (query) {
          const hay = `${item.schoolNameEn} ${item.schoolNameZh} ${item.name} ${item.nameZh} ${item.country}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        if (budgetMax !== null && item.tuitionWan !== null && item.tuitionWan > budgetMax) {
          return false;
        }
        return true;
      })
      .slice(0, limit)
      .map((item) => {
        const fee = classifyFeeStatus({
          display: item.tuitionDisplay,
          tuitionWan: item.tuitionWan,
          kind: item.kind,
        });
        return {
          programId: item.id,
          school: item.schoolNameZh || item.schoolNameEn,
          name: item.name,
          region: item.region,
          country: item.country,
          tuition: fee.displayText,
          feeStatus: fee.kind,
          ieltsMin: item.ieltsMin,
          toeflMin: item.toeflMin,
          testPolicy: item.testPolicy,
          deadlineStatus: item.deadlineStatus,
          verificationStatus: item.verificationStatus,
          sourceIds: item.sourceIds.slice(0, 2),
        };
      });

    return {
      payload: { count: matched.length, programs: matched },
      citedProgramIds: matched.map((m) => m.programId),
    };
  }

  if (name === "get_program_detail") {
    const pid = String(args.programId ?? "").trim();
    const prog = programById.get(pid);
    if (!prog) {
      return { payload: { error: "未找到该 programId" }, citedProgramIds: [] };
    }
    const fee = classifyFeeStatus({
      display: prog.tuition.display,
      note: prog.tuition.note,
      tuitionWan: prog.tuition.minWan,
      kind: prog.kind,
    });
    return {
      payload: {
        programId: prog.id,
        school: prog.schoolNameZh || prog.schoolNameEn,
        name: prog.name,
        region: prog.region,
        country: prog.country,
        tuition: fee.displayText,
        feeStatus: fee.kind,
        duration: prog.durationText,
        gpaHard: prog.admissions.gpaHard.slice(0, 140),
        english: prog.admissions.english.slice(0, 140),
        testPolicy: prog.admissions.testPolicy,
        majorRestriction: prog.admissions.majorRestriction.slice(0, 140),
        deadlines: prog.admissions.deadlines.slice(0, 120),
        verificationStatus: prog.verificationStatus,
        sourceIds: prog.provenance.sourceIds.slice(0, 3),
      },
      citedProgramIds: [prog.id],
    };
  }

  if (name === "check_eligibility") {
    const pid = String(args.programId ?? "").trim();
    const prog = programById.get(pid);
    if (!prog) {
      return { payload: { error: "未找到该 programId" }, citedProgramIds: [] };
    }
    const profile = slotsToStudentProfile(slots);
    const rules = rulesByProgram[pid] ?? [];
    const result = evaluateRulesDeterministic(prog, rules, profile);
    return {
      payload: {
        programId: prog.id,
        school: prog.schoolNameZh || prog.schoolNameEn,
        name: prog.name,
        gates: result.hardRequirements.map((g) => ({
          label: g.label,
          status: g.status,
          nextStep: g.nextStep,
        })),
        studentMissing: result.studentMissing,
        programMissing: result.programMissing,
        sourceIds: prog.provenance.sourceIds.slice(0, 3),
      },
      citedProgramIds: [prog.id],
    };
  }

  return { payload: { error: `未知工具: ${name}` }, citedProgramIds: [] };
}

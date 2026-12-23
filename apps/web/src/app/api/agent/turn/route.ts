import { NextRequest, NextResponse } from "next/server";
import { detectUserPath, selectCandidateQuestions } from "@/lib/agent/state-machine";
import { SLOT_LABELS } from "@/lib/agent/question-bank";
import { computePersona } from "@/lib/agent/persona";
import { sanitizeAgentText, sanitizeUserInput } from "@/lib/agent/guardrails";
import { checkRateLimit } from "@/lib/agent/rate-limit";
import { AGENT_TOOL_DEFINITIONS, executeAgentTool } from "@/lib/agent/tools";
import { getData } from "@/lib/data";
import type {
  AgentProfileState,
  AgentTurnResponse,
  SlotKey,
} from "@/lib/agent/types";

const MUST_ASK_BEFORE_RESULTS: SlotKey[] = [
  "grade",
  "school",
  "major",
  "gpa",
  "language",
  "internships",
  "regions_pref",
  "target_major",
  "budget",
];

const PERSONAL_SYSTEM = `你是「寻津」的留学申请顾问（软萌但说话极有干货、真正能“指点迷津”的岭南红灰小狮子）。
对话原则：
1. 绝对不要当无聊的填表员！每一轮必须给出 1 条**极短、锋利、真有信息增量的「点拨」（insight）**，控制在 **22–45 字以内（严格 1 句话，别写小作文！）**。
2. 当用户提到具体学校、项目、预算或追问“刚才那个项目”“为什么不推荐”时，优先调用只读工具（search_programs / get_program_detail / check_eligibility）核对真实数据，绝不凭印象编造门槛或学费。
3. 严禁假温柔套话（禁用：别慌、太正常了、贴心、小手卡、抽屉、梦想之旅、开启旅程、加油哦、完全没关系、底子挺扎实的）。
4. **一次只问 1 个最关键的短问题**（优先从 candidate_questions 里挑，绝不漏掉 GPA、语言成绩、实习经历、目标地区、目标方向、预算）。
5. 若用户回复很短（如“3.6”“还没考”“没有”），对照 last_asked_slot 精准写入 updated_slots！
6. 绝不虚构录取率。绝不重复已问/已填槽位。school 问法建议提供 ["985","211","双非","海本"]（用户也可直接输入校名）。
7. 同时生成好记有趣的「申研原型」：persona_title（2–5字短称号）与 persona_roast（一句锐评，12–28字）。
8. 返回严格 JSON：
{
  "ack": "极短确认（不超过10字，如：收到，大三金融。）",
  "insight": "1句锋利干货点拨（22–45字，绝不啰嗦）",
  "updated_slots": { "slot_key": "value" },
  "skipped_slots": [],
  "question": { "id": "原id", "slot": "slot_key", "text": "单个自然追问", "options": [] },
  "persona_title": "2-5字短称号",
  "persona_roast": "一句有梗但不尬的锐评"
}`;

interface HistoryItem {
  role: "user" | "assistant";
  content: string;
}

function normalizeHistory(raw: unknown): HistoryItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-8)
    .map((m): HistoryItem | null => {
      if (!m || typeof m !== "object") return null;
      const role = (m as { role?: string }).role;
      const content = sanitizeUserInput((m as { content?: string; text?: string }).content ?? (m as { text?: string }).text, 500);
      if (!content) return null;
      if (role === "user") return { role: "user", content };
      if (role === "assistant" || role === "agent") return { role: "assistant", content };
      return null;
    })
    .filter((x): x is HistoryItem => x !== null);
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, { scope: "agent-turn", limit: 30, windowMs: 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "对话请求过于频繁，请稍后再试" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  try {
    const body = await req.json();
    const state = (body?.state ?? {
      slots: {},
      skipped: [],
      askedIds: [],
      stage: "core",
      userPath: "default",
    }) as AgentProfileState;
    const turnCount = Number(body?.turnCount ?? 1);
    const lastMessage = sanitizeUserInput(body?.lastUserMessage, 1500);
    const history = normalizeHistory(body?.history);
    const lastAskedSlot = body?.lastAskedSlot as SlotKey | undefined;
    const explicitAction = body?.action as string | undefined;

    if (explicitAction === "ask_lifestyle") {
      const nextState: AgentProfileState = { ...state, stage: "lifestyle" };
      const pick = selectCandidateQuestions(nextState, "", 1);
      const q = pick.questions[0];
      return NextResponse.json<AgentTurnResponse>({
        ack: "好，聊点生活和交通上的偏好。",
        questions: q
          ? [
              {
                id: q.id,
                slot: q.slot,
                text: q.text,
                options: q.options?.slice(0, 3),
                optional: true,
              },
            ]
          : [],
        updated_slots: {},
        skipped_slots: [],
        next_action: q ? "continue" : "show_results",
        stage: "lifestyle",
        provider: "state-machine",
        persona: computePersona(nextState.slots, turnCount),
      });
    }

    const preSlots: AgentProfileState = {
      ...state,
      userPath: detectUserPath(state.slots),
    };
    const hasDeepSeek = Boolean(process.env.DEEPSEEK_API_KEY?.trim());

    if (hasDeepSeek && lastMessage.length > 0) {
      try {
        const prePick = selectCandidateQuestions(preSlots, lastMessage, 5);
        const baseUrl = (
          process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com"
        ).replace(/\/$/, "");
        const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";

        const contextPayload = JSON.stringify({
          turn_number: turnCount,
          last_asked_slot: lastAskedSlot ?? null,
          user_profile: preSlots.slots,
          skipped_slots: preSlots.skipped,
          current_stage: prePick.stage,
          missing_must_ask_slots: MUST_ASK_BEFORE_RESULTS.filter(
            (s) => !preSlots.slots[s] && !preSlots.skipped.includes(s)
          ),
          candidate_questions: prePick.questions.map((q) => ({
            id: q.id,
            slot: q.slot,
            label: SLOT_LABELS[q.slot],
            text: q.text,
          })),
          real_db_stats: (() => {
            const { listItems } = getData();
            const p = computePersona(preSlots.slots, turnCount);
            const testReq = listItems.filter((x) => x.testPolicy === "必需").length;
            const verified = listItems.filter((x) => x.verificationStatus === "已核验").length;
            return {
              total_programs: listItems.length,
              matched_pool_now: p.poolCount,
              top_countries: p.topCities,
              verified_count: verified,
              gmat_gre_required_total: testReq,
            };
          })(),
          all_valid_slots: Object.keys(SLOT_LABELS),
          last_user_message: lastMessage,
        });

        const conversation: Record<string, unknown>[] = [
          { role: "system", content: PERSONAL_SYSTEM },
          ...history.map((h) => ({ role: h.role, content: h.content })),
          { role: "user", content: contextPayload },
        ];

        const citedIds = new Set<string>();
        let finalContent = "";

        // Bounded read-only tool-calling loop (max 2 rounds so latency stays safe).
        for (let round = 0; round < 3; round++) {
          const isFinalRound = round === 2;
          const res = await fetch(`${baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model,
              temperature: 0.35,
              messages: conversation,
              ...(isFinalRound
                ? { response_format: { type: "json_object" } }
                : { tools: AGENT_TOOL_DEFINITIONS, tool_choice: "auto" }),
            }),
            signal: AbortSignal.timeout(12000),
          });

          if (!res.ok) break;
          const data = await res.json();
          const msg = data?.choices?.[0]?.message;
          if (!msg) break;

          const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
          if (!isFinalRound && toolCalls.length > 0) {
            conversation.push({
              role: "assistant",
              content: msg.content ?? null,
              tool_calls: toolCalls,
            });
            for (const tc of toolCalls.slice(0, 3)) {
              const fnName = String(tc?.function?.name ?? "");
              let fnArgs: Record<string, unknown> = {};
              try {
                fnArgs = JSON.parse(String(tc?.function?.arguments ?? "{}"));
              } catch {
                fnArgs = {};
              }
              const result = executeAgentTool(fnName, fnArgs, preSlots.slots);
              result.citedProgramIds.forEach((id) => citedIds.add(id));
              conversation.push({
                role: "tool",
                tool_call_id: tc.id,
                content: JSON.stringify(result.payload),
              });
            }
            continue;
          }

          finalContent = String(msg.content ?? "");
          break;
        }

        if (finalContent) {
          let parsed: Record<string, unknown> = {};
          try {
            const jsonMatch = finalContent.match(/\{[\s\S]*\}/);
            parsed = JSON.parse(jsonMatch ? jsonMatch[0] : finalContent);
          } catch {
            parsed = { ack: "收到。", insight: finalContent.slice(0, 90) };
          }

          const updated: Partial<Record<SlotKey, string>> = {};
          if (parsed.updated_slots && typeof parsed.updated_slots === "object") {
            for (const [k, v] of Object.entries(parsed.updated_slots as Record<string, unknown>)) {
              if (
                k in SLOT_LABELS &&
                v !== null &&
                v !== undefined &&
                String(v).trim() &&
                String(v) !== "unknown"
              ) {
                updated[k as SlotKey] = sanitizeUserInput(v, 200);
              }
            }
          }
          const skippedArr: SlotKey[] = Array.isArray(parsed.skipped_slots)
            ? parsed.skipped_slots.filter((k: unknown): k is SlotKey => typeof k === "string" && k in SLOT_LABELS)
            : [];

          const mergedState: AgentProfileState = {
            ...preSlots,
            slots: { ...preSlots.slots, ...updated },
            skipped: Array.from(new Set([...preSlots.skipped, ...skippedArr])),
          };
          mergedState.userPath = detectUserPath(mergedState.slots);
          const nextPick = selectCandidateQuestions(mergedState, lastMessage, 1);

          const remainingMustAsk = MUST_ASK_BEFORE_RESULTS.filter(
            (s) => !mergedState.slots[s] && !mergedState.skipped.includes(s)
          );
          let nextAction: AgentTurnResponse["next_action"] = "continue";
          let finalStage = nextPick.stage;
          if (preSlots.stage !== "lifestyle" && remainingMustAsk.length === 0) {
            nextAction = "show_results";
            finalStage = "results";
          } else if (preSlots.stage === "lifestyle" && nextPick.questions.length === 0) {
            nextAction = "show_results";
            finalStage = "results";
          }

          const modelQ = parsed.question as { id?: string; slot?: string; text?: string; options?: unknown } | undefined;
          const mustFallback = selectCandidateQuestions(
            { ...mergedState, stage: "core" },
            lastMessage,
            8
          ).questions.find(
            (q) =>
              remainingMustAsk.includes(q.slot) &&
              !mergedState.slots[q.slot] &&
              !mergedState.skipped.includes(q.slot)
          );
          const fallbackQ = mustFallback ?? nextPick.questions[0];
          const modelQValid =
            modelQ?.text &&
            modelQ?.slot &&
            modelQ.slot in SLOT_LABELS &&
            !mergedState.slots[modelQ.slot as SlotKey] &&
            !mergedState.skipped.includes(modelQ.slot as SlotKey) &&
            !preSlots.askedIds.includes(String(modelQ.id));
          const chosenQ =
            nextAction === "show_results"
              ? []
              : modelQValid
                ? [
                    {
                      id: String(modelQ.id || fallbackQ?.id || `dyn-${modelQ.slot}`),
                      slot: modelQ.slot as SlotKey,
                      text: sanitizeAgentText(modelQ.text, fallbackQ?.text ?? "再补充一点你的情况？", { maxChars: 100 }),
                      options:
                        modelQ.slot === "school"
                          ? ["985", "211", "双非", "海本"]
                          : Array.isArray(modelQ.options)
                            ? modelQ.options.slice(0, 3).map(String)
                            : [],
                      optional: true,
                    },
                  ]
                : fallbackQ
                  ? [
                      {
                        id: fallbackQ.id,
                        slot: fallbackQ.slot,
                        text: fallbackQ.text,
                        options:
                          fallbackQ.slot === "school" ? ["985", "211", "双非", "海本"] : [],
                        optional: true,
                      },
                    ]
                  : [];

          const persona = computePersona(mergedState.slots, turnCount, {
            title:
              typeof parsed.persona_title === "string"
                ? sanitizeAgentText(parsed.persona_title, "", { maxChars: 12 }) || undefined
                : undefined,
            roast:
              typeof parsed.persona_roast === "string"
                ? sanitizeAgentText(parsed.persona_roast, "", { maxChars: 50 }) || undefined
                : undefined,
          });

          const safeInsight = sanitizeAgentText(parsed.insight, "", { maxChars: 100 });

          return NextResponse.json<AgentTurnResponse>({
            ack: sanitizeAgentText(parsed.ack, "收到。", { maxChars: 24 }),
            insight: safeInsight || undefined,
            questions: chosenQ,
            updated_slots: updated,
            skipped_slots: skippedArr,
            next_action: nextAction,
            stage: finalStage,
            provider: "deepseek",
            persona,
            citedProgramIds: citedIds.size > 0 ? Array.from(citedIds) : undefined,
          });
        }
      } catch (err) {
        console.warn("[/api/agent/turn] DeepSeek fallback:", err);
      }
    }

    const nextPick = selectCandidateQuestions(preSlots, lastMessage, 1);
    const q = nextPick.questions[0];
    return NextResponse.json<AgentTurnResponse>({
      ack: lastMessage ? "记下了。" : "跟我说说你的情况就行。",
      questions: q
        ? [
            {
              id: q.id,
              slot: q.slot,
              text: q.text,
              options: q.slot === "school" ? ["985", "211", "双非", "海本"] : [],
              optional: true,
            },
          ]
        : [],
      updated_slots: {},
      skipped_slots: [],
      next_action: q ? "continue" : "show_results",
      stage: q ? nextPick.stage : "results",
      provider: "state-machine",
      persona: computePersona(preSlots.slots, turnCount),
    });
  } catch (err) {
    console.error("[/api/agent/turn]", err);
    return NextResponse.json({ error: "对话调度失败，请重试" }, { status: 500 });
  }
}

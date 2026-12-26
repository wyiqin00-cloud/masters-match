import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  classifyAIError,
  generateAIObject,
  generateAIObjectWith,
  isAIConfigured,
  resolveBYOKOverride,
} from "@/lib/ai";
import { detectUserPath, selectCandidateQuestions } from "@/lib/agent/state-machine";
import { SLOT_LABELS } from "@/lib/agent/question-bank";
import { computePersona } from "@/lib/agent/persona";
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
1. 绝对不要当无聊的填表员！每一轮必须给出 1 条**极短、锋利、真有信息增量的「点拨」（insight）**，控制在 **22–40 字以内（严格 1 句话，别写小作文！）**，利用 real_db_stats 点破隐藏门槛、预算差或时间差。
2. 严禁假温柔套话（禁用：别慌、太正常了、贴心、小手卡、抽屉、梦想之旅、开启旅程、加油哦、完全没关系、底子挺扎实的）。
3. **一次只问 1 个最关键的短问题**（优先从 candidate_questions 里挑，绝不漏掉 GPA、语言成绩、实习经历、目标地区、目标方向、预算）。
4. 若用户回复很短（如“3.6”“还没考”“没有”），对照 last_asked_slot 精准写入 updated_slots！
5. 绝不虚构录取率。绝不重复已问/已填槽位。school 问法建议提供 ["985","211","双非","海本"]（用户也可直接输入校名）。
6. 同时生成好记有趣的「申研原型」：persona_title（2–5字短称号）与 persona_roast（一句锐评，12–28字）。
7. 返回严格 JSON：
{
  "ack": "极短确认（不超过10字，如：收到，大三金融。）",
  "insight": "1句锋利干货点拨（22–40字，绝不啰嗦）",
  "updated_slots": { "slot_key": "value" },
  "skipped_slots": [],
  "question": { "id": "原id", "slot": "slot_key", "text": "单个自然追问", "options": [] },
  "persona_title": "2-5字短称号",
  "persona_roast": "一句有梗但不尬的锐评"
}`;

const turnSchema = z.object({
  ack: z.string().trim().min(1),
  insight: z.string().optional(),
  updated_slots: z
    .record(z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional()
    .default({}),
  skipped_slots: z.array(z.string()).optional().default([]),
  question: z
    .object({
      id: z.string().optional(),
      slot: z.string(),
      text: z.string().trim().min(1),
      options: z.array(z.string()).optional(),
    })
    .nullable()
    .optional(),
  persona_title: z.string().optional(),
  persona_roast: z.string().optional(),
});

export async function POST(req: NextRequest) {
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
    const lastMessage = String(body?.lastUserMessage ?? "").trim();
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
    const byok = resolveBYOKOverride(body?.byok);
    const aiConfigured = isAIConfigured() || byok !== null;

    if (aiConfigured && lastMessage.length > 0) {
      try {
        const prePick = selectCandidateQuestions(preSlots, lastMessage, 5);
        const turnCommon = {
          schema: turnSchema,
          system: PERSONAL_SYSTEM,
          prompt: JSON.stringify({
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
                }),
          temperature: 0.35,
          timeoutMs: 12000,
        };
        const { object: parsed, provider, model } = byok
          ? await generateAIObjectWith(byok, turnCommon)
          : await generateAIObject(turnCommon);

        const updated: Partial<Record<SlotKey, string>> = {};
        if (parsed.updated_slots && typeof parsed.updated_slots === "object") {
          for (const [k, v] of Object.entries(parsed.updated_slots)) {
            if (
              k in SLOT_LABELS &&
              v !== null &&
              v !== undefined &&
              String(v).trim() &&
              String(v) !== "unknown"
            ) {
              updated[k as SlotKey] = String(v).trim();
            }
          }
        }
        const skippedArr: SlotKey[] = Array.isArray(parsed.skipped_slots)
          ? parsed.skipped_slots.filter((k): k is SlotKey => k in SLOT_LABELS)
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

        const modelQ = parsed.question;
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
          Boolean(modelQ?.text) &&
          Boolean(modelQ?.slot) &&
          modelQ!.slot in SLOT_LABELS &&
          !mergedState.slots[modelQ!.slot as SlotKey] &&
          !mergedState.skipped.includes(modelQ!.slot as SlotKey) &&
          !preSlots.askedIds.includes(String(modelQ!.id));
        const chosenQ =
          nextAction === "show_results"
            ? []
            : modelQValid
              ? [
                  {
                    id: String(modelQ!.id || fallbackQ?.id || `dyn-${modelQ!.slot}`),
                    slot: modelQ!.slot as SlotKey,
                    text: String(modelQ!.text),
                    options:
                      modelQ!.slot === "school"
                        ? ["985", "211", "双非", "海本"]
                        : Array.isArray(modelQ!.options)
                          ? modelQ!.options.slice(0, 3).map(String)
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
          title: parsed.persona_title,
          roast: parsed.persona_roast,
        });

        return NextResponse.json<AgentTurnResponse>({
          ack: parsed.ack.trim() || "收到。",
          insight:
            typeof parsed.insight === "string" && parsed.insight.trim()
              ? parsed.insight.trim()
              : undefined,
          questions: chosenQ,
          updated_slots: updated,
          skipped_slots: skippedArr,
          next_action: nextAction,
          stage: finalStage,
          provider,
          model,
          persona,
        });
      } catch (err) {
        if (byok) {
          // Personal-model failures never silently downgrade to the
          // deployment model or the state machine (#63).
          console.warn("[/api/agent/turn] BYOK call failed:", err);
          return NextResponse.json(
            {
              error: `个人模型调用失败：${classifyAIError(err).label}。不会自动改用其他模型，请到「设置 → AI 模型」核对配置或更换模式。`,
            },
            { status: 502 }
          );
        }
        console.warn("[/api/agent/turn] AI fallback:", err);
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

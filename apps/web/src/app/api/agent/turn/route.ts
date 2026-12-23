import { NextRequest, NextResponse } from "next/server";
import {
  detectUserPath,
  MUST_ASK_SLOTS,
  selectCandidateQuestions,
} from "@/lib/agent/state-machine";
import { SLOT_LABELS } from "@/lib/agent/question-bank";
import { computePersona, getCitedProgramsForSlots } from "@/lib/agent/persona";
import {
  buildFallbackInsight,
  extractDeterministicSlots,
} from "@/lib/agent/slot-parser";
import {
  AgentTurnRequestSchema,
  checkRateLimit,
  sanitizeSlotsRecord,
} from "@/lib/agent/schemas";
import { getData } from "@/lib/data";
import type {
  AgentProfileState,
  AgentTurnResponse,
  SlotKey,
} from "@/lib/agent/types";

const ALLOWED_SLOTS = new Set<string>(Object.keys(SLOT_LABELS));

const PERSONAL_SYSTEM = `你是「寻津」的留学申请顾问（说话直白、极有干货、真正能“指点迷津”的岭南红灰小狮子）。
对话原则：
1. 绝对不要当无聊的填表员！每一轮必须给出 1 条**极短、锋利、真有信息增量的「点拨」（insight）**，控制在 **22–45 字以内（严格 1 句话，别写小作文！）**，优先结合 real_db_stats 与 cited_programs 里的真实学校/费用/门槛点破隐藏代价。
2. 如果用户是在追问（如“为什么”“那新加坡呢”）或纠正上一句信息（如“刚才打错了，其实是3.8”），优先参考 recent_history 在 ack 或 insight 里正面回应并修正 updated_slots，不要装作没看见！
3. 严禁假温柔套话（禁用：别慌、太正常了、贴心、小手卡、抽屉、梦想之旅、开启旅程、加油哦、完全没关系、底子挺扎实的）。
4. **一次只问 1 个最关键的短问题**（优先从 candidate_questions 里挑，绝不漏掉 GPA、语言成绩、实习经历、目标地区、目标方向、预算）。
5. 若用户回复很短（如“3.6”“还没考”“没有”），对照 last_asked_slot 精准写入 updated_slots！
6. 绝不虚构录取率。绝不重复已问/已填槽位。school 问法建议提供 ["985","211","双非","海本"]（用户也可直接输入校名）。
7. 同时生成好记有趣的「申研原型」：persona_title（2–5字短称号）与 persona_roast（一句锐评，12–28字）。
8. 返回严格 JSON：
{
  "ack": "极短确认或直接回应追问（不超过28字）",
  "insight": "1句锋利干货点拨（22–45字，绝不啰嗦）",
  "updated_slots": { "slot_key": "value" },
  "skipped_slots": [],
  "question": { "id": "原id", "slot": "slot_key", "text": "单个自然追问", "options": [] },
  "persona_title": "2-5字短称号",
  "persona_roast": "一句有梗但不尬的锐评"
}`;

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, "agent-turn", 30, 60_000);
  if (limited) return limited;

  try {
    const rawBody = await req.json();
    const parsedReq = AgentTurnRequestSchema.safeParse(rawBody);
    if (!parsedReq.success) {
      return NextResponse.json(
        { error: "请求参数格式不正确", details: parsedReq.error.flatten() },
        { status: 400 }
      );
    }

    const {
      turnCount,
      lastUserMessage,
      lastAskedSlot,
      action: explicitAction,
      history,
      sandboxSummary,
    } = parsedReq.data;

    const rawState = parsedReq.data.state;
    const state: AgentProfileState = {
      slots: sanitizeSlotsRecord(rawState?.slots, ALLOWED_SLOTS),
      skipped: (rawState?.skipped ?? []) as SlotKey[],
      askedIds: rawState?.askedIds ?? [],
      stage: rawState?.stage ?? "core",
      userPath: rawState?.userPath ?? "default",
    };
    const lastMessage = lastUserMessage.trim();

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
        persona: computePersona(nextState.slots, turnCount, undefined, nextState.skipped),
        cited_programs: getCitedProgramsForSlots(nextState.slots, 3),
      });
    }

    // Explicit local skip — never wastes an LLM call!
    if (explicitAction === "skip_slot" && lastAskedSlot) {
      const nextSkipped = Array.from(new Set<SlotKey>([...state.skipped, lastAskedSlot]));
      const nextState: AgentProfileState = {
        ...state,
        skipped: nextSkipped,
        userPath: detectUserPath(state.slots),
      };
      const remainingMust = MUST_ASK_SLOTS.filter(
        (s) => !nextState.slots[s] && !nextSkipped.includes(s)
      );
      const pick = selectCandidateQuestions(nextState, "", 1);
      const q = remainingMust.length === 0 && nextState.stage !== "lifestyle" ? undefined : pick.questions[0];
      const nextAction = q ? "continue" : "show_results";
      return NextResponse.json<AgentTurnResponse>({
        ack: `先跳过「${SLOT_LABELS[lastAskedSlot]}」，换下一项。`,
        questions: q
          ? [
              {
                id: q.id,
                slot: q.slot,
                text: q.text,
                options: q.slot === "school" ? ["985", "211", "双非", "海本"] : q.options?.slice(0, 4),
                optional: true,
              },
            ]
          : [],
        updated_slots: {},
        skipped_slots: [lastAskedSlot],
        next_action: nextAction,
        stage: nextAction === "show_results" ? "results" : pick.stage,
        provider: "state-machine",
        fallback_reason: "skip_local",
        persona: computePersona(nextState.slots, turnCount, undefined, nextSkipped),
        cited_programs: getCitedProgramsForSlots(nextState.slots, 3),
      });
    }

    const preSlots: AgentProfileState = {
      ...state,
      userPath: detectUserPath(state.slots),
    };
    const hasDeepSeek = Boolean(process.env.DEEPSEEK_API_KEY?.trim());
    let fallbackReason: "no_key" | "llm_error" | undefined = hasDeepSeek ? undefined : "no_key";

    const { listItems } = getData();
    const gmatRequiredTotal = listItems.filter((x) => x.testPolicy === "必需").length;
    const verifiedCount = listItems.filter((x) => x.verificationStatus === "已核验").length;

    if (hasDeepSeek && lastMessage.length > 0) {
      try {
        const prePick = selectCandidateQuestions(preSlots, lastMessage, 5);
        const prePersona = computePersona(preSlots.slots, turnCount, undefined, preSlots.skipped);
        const citedNow = getCitedProgramsForSlots(preSlots.slots, 3);
        const baseUrl = (
          process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com"
        ).replace(/\/$/, "");
        const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";

        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            temperature: 0.35,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: PERSONAL_SYSTEM },
              {
                role: "user",
                content: JSON.stringify({
                  turn_number: turnCount,
                  last_asked_slot: lastAskedSlot ?? null,
                  recent_history: (history ?? []).slice(-6),
                  sandbox_context: sandboxSummary || null,
                  user_profile: preSlots.slots,
                  skipped_slots: preSlots.skipped,
                  current_stage: prePick.stage,
                  missing_must_ask_slots: MUST_ASK_SLOTS.filter(
                    (s) => !preSlots.slots[s] && !preSlots.skipped.includes(s)
                  ),
                  candidate_questions: prePick.questions.map((q) => ({
                    id: q.id,
                    slot: q.slot,
                    label: SLOT_LABELS[q.slot],
                    text: q.text,
                  })),
                  real_db_stats: {
                    total_programs: listItems.length,
                    matched_pool_now: prePersona.poolCount,
                    top_countries: prePersona.topCities,
                    verified_count: verifiedCount,
                    gmat_gre_required_total: gmatRequiredTotal,
                  },
                  cited_programs: citedNow.map((p) => ({
                    school: p.schoolName,
                    name: p.name,
                    tuition: p.tuitionDisplay,
                    verified: p.verificationStatus,
                  })),
                  all_valid_slots: Object.keys(SLOT_LABELS),
                  last_user_message: lastMessage,
                }),
              },
            ],
          }),
          signal: AbortSignal.timeout(12000),
        });

        if (res.ok) {
          const data = await res.json();
          const parsed = JSON.parse(data?.choices?.[0]?.message?.content ?? "{}");
          const updated: Partial<Record<SlotKey, string>> = {};
          if (parsed.updated_slots && typeof parsed.updated_slots === "object") {
            for (const [k, v] of Object.entries(parsed.updated_slots)) {
              if (
                ALLOWED_SLOTS.has(k) &&
                v !== null &&
                v !== undefined &&
                String(v).trim() &&
                String(v).trim().toLowerCase() !== "unknown"
              ) {
                updated[k as SlotKey] = String(v).trim().slice(0, 200);
              }
            }
          }
          // Backfill obvious deterministic slots if the LLM missed them
          const det = extractDeterministicSlots(lastMessage, lastAskedSlot);
          for (const [k, v] of Object.entries(det.updated_slots)) {
            const key = k as SlotKey;
            if (!updated[key] && !preSlots.slots[key] && v) {
              updated[key] = v;
            }
          }

          const skippedArr: SlotKey[] = Array.from(
            new Set([
              ...(Array.isArray(parsed.skipped_slots)
                ? parsed.skipped_slots.filter((k: string): k is SlotKey => ALLOWED_SLOTS.has(k))
                : []),
              ...det.skipped_slots,
            ])
          );

          const mergedState: AgentProfileState = {
            ...preSlots,
            slots: { ...preSlots.slots, ...updated },
            skipped: Array.from(new Set([...preSlots.skipped, ...skippedArr])),
          };
          mergedState.userPath = detectUserPath(mergedState.slots);
          const nextPick = selectCandidateQuestions(mergedState, lastMessage, 1);

          const remainingMustAsk = MUST_ASK_SLOTS.filter(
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
            modelQ?.text &&
            ALLOWED_SLOTS.has(String(modelQ?.slot ?? "")) &&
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
                      text: String(modelQ.text),
                      options:
                        modelQ.slot === "school"
                          ? ["985", "211", "双非", "海本"]
                          : Array.isArray(modelQ.options)
                            ? modelQ.options.slice(0, 4).map(String)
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
                          fallbackQ.slot === "school"
                            ? ["985", "211", "双非", "海本"]
                            : (fallbackQ.options ?? []).slice(0, 4),
                        optional: true,
                      },
                    ]
                  : [];

          const persona = computePersona(
            mergedState.slots,
            turnCount,
            {
              title: parsed.persona_title,
              roast: parsed.persona_roast,
            },
            mergedState.skipped
          );

          return NextResponse.json<AgentTurnResponse>({
            ack:
              typeof parsed.ack === "string" && parsed.ack.trim()
                ? parsed.ack.trim()
                : "收到。",
            insight:
              typeof parsed.insight === "string" && parsed.insight.trim()
                ? parsed.insight.trim()
                : undefined,
            cited_programs: getCitedProgramsForSlots(mergedState.slots, 3),
            questions: chosenQ,
            updated_slots: updated,
            skipped_slots: skippedArr,
            next_action: nextAction,
            stage: finalStage,
            provider: "deepseek",
            persona,
          });
        }
        fallbackReason = "llm_error";
      } catch (err) {
        fallbackReason = "llm_error";
        console.warn("[/api/agent/turn] DeepSeek fallback:", err);
      }
    }

    // ── Deterministic fallback (prevents infinite loops without API key / on timeout) ──
    const det = extractDeterministicSlots(lastMessage, lastAskedSlot);
    const mergedState: AgentProfileState = {
      ...preSlots,
      slots: { ...preSlots.slots, ...det.updated_slots },
      skipped: Array.from(new Set([...preSlots.skipped, ...det.skipped_slots])),
    };
    mergedState.userPath = detectUserPath(mergedState.slots);

    const remainingMustAsk = MUST_ASK_SLOTS.filter(
      (s) => !mergedState.slots[s] && !mergedState.skipped.includes(s)
    );
    const nextPick = selectCandidateQuestions(mergedState, lastMessage, 1);
    const mustFallback = selectCandidateQuestions(
      { ...mergedState, stage: "core" },
      lastMessage,
      8
    ).questions.find((q) => remainingMustAsk.includes(q.slot));
    const q =
      mergedState.stage !== "lifestyle" && remainingMustAsk.length === 0
        ? undefined
        : (mustFallback ?? nextPick.questions[0]);

    const persona = computePersona(
      mergedState.slots,
      turnCount,
      undefined,
      mergedState.skipped
    );
    const insight = buildFallbackInsight(
      det.updated_slots,
      persona.poolCount,
      persona.topCities,
      gmatRequiredTotal
    );
    const extractedLabels = Object.keys(det.updated_slots)
      .map((k) => SLOT_LABELS[k as SlotKey])
      .filter(Boolean)
      .slice(0, 2);

    return NextResponse.json<AgentTurnResponse>({
      ack: !lastMessage
        ? "跟我说说你的情况就行。"
        : extractedLabels.length > 0
          ? `记下「${extractedLabels.join("、")}」。`
          : det.skipped_slots.length > 0
            ? "这项先跳过。"
            : "记下了。",
      insight,
      cited_programs: getCitedProgramsForSlots(mergedState.slots, 3),
      questions: q
        ? [
            {
              id: q.id,
              slot: q.slot,
              text: q.text,
              options:
                q.slot === "school"
                  ? ["985", "211", "双非", "海本"]
                  : (q.options ?? []).slice(0, 4),
              optional: true,
            },
          ]
        : [],
      updated_slots: det.updated_slots,
      skipped_slots: det.skipped_slots,
      next_action: q ? "continue" : "show_results",
      stage: q ? nextPick.stage : "results",
      provider: "state-machine",
      fallback_reason: fallbackReason,
      persona,
    });
  } catch (err) {
    console.error("[/api/agent/turn]", err);
    return NextResponse.json({ error: "对话调度失败，请重试" }, { status: 500 });
  }
}

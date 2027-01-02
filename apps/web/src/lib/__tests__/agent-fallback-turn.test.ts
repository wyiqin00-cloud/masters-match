import { afterAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  buildFallbackAck,
  extractDeterministicSlots,
} from "../agent/fallback-extract";
import { POST } from "@/app/api/agent/turn/route";

const previousKey = process.env.DEEPSEEK_API_KEY;
process.env.DEEPSEEK_API_KEY = "";
afterAll(() => {
  if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY;
  else process.env.DEEPSEEK_API_KEY = previousKey;
});

describe("extractDeterministicSlots (issue #48)", () => {
  it("records 我想读商业分析 as the target major while grade stays unanswered", () => {
    const det = extractDeterministicSlots("我想读商业分析", "grade");
    expect(det.updated_slots).toEqual({ target_major: "商业分析" });
    expect(det.skipped_slots).toEqual([]);
    expect(det.updated_slots.grade).toBeUndefined();
  });

  it("extracts several conditions from one free-form sentence", () => {
    const det = extractDeterministicSlots("想申商业分析，只看新加坡，预算30万以内");
    expect(det.updated_slots).toMatchObject({
      target_major: "商业分析",
      regions_pref: "新加坡",
      budget: "30万以内",
    });
  });

  it("maps an explicit GPA denominator to a scale but keeps a bare score open", () => {
    // a 5-分制 student must not be locked into a wrong default (PR #20 review note)
    expect(extractDeterministicSlots("3.6/4.0", "gpa").updated_slots).toEqual({
      gpa: "3.6/4.0",
      gpa_scale: "4分制",
    });
    expect(extractDeterministicSlots("3.6", "gpa").updated_slots).toEqual({ gpa: "3.6" });
  });

  it("reads language results and 未考, never a date or a target score", () => {
    expect(extractDeterministicSlots("雅思 6.5，小分6.0", "language").updated_slots).toEqual({
      language: "雅思 6.5", language_score: "雅思 6.5，小分6.0",
    });
    expect(extractDeterministicSlots("还没考", "language").updated_slots).toEqual({
      language: "还没考",
    });
    expect(extractDeterministicSlots("2027年考", "language").updated_slots).toEqual({});
    expect(extractDeterministicSlots("雅思还没考，目标7分", "language").updated_slots).toEqual({
      language: "未考",
    });
  });

  it("treats a whole-message skip as a skip and nothing else", () => {
    expect(extractDeterministicSlots("这项先跳过", "gmat_gre").skipped_slots).toEqual(["gmat_gre"]);
    expect(extractDeterministicSlots("先跳过", "budget").skipped_slots).toEqual(["budget"]);
    expect(extractDeterministicSlots("先跳过", "gmat_gre").updated_slots).toEqual({});
  });

  it("writes no budget when the text carries no number", () => {
    expect(extractDeterministicSlots("预算比较灵活", "budget").updated_slots).toEqual({});
  });
});

describe("buildFallbackAck (issue #48)", () => {
  const none = { updated_slots: {}, skipped_slots: [] as never[] };

  it("names what was recorded", () => {
    expect(
      buildFallbackAck(
        { updated_slots: { target_major: "商业分析" }, skipped_slots: [] },
        "我想读商业分析"
      )
    ).toBe("记下「目标专业方向」。");
    expect(
      buildFallbackAck(
        { updated_slots: { target_major: "商业分析", regions_pref: "新加坡" }, skipped_slots: [] },
        "想申商业分析，只看新加坡"
      )
    ).toBe("记下「目标专业方向、目标地区」。");
  });

  it("admits when nothing was recorded instead of claiming 记下了", () => {
    expect(buildFallbackAck(none, "我想读商业分析")).toBe(
      "这句没记下新条件。换个说法或直接点选项告诉我。"
    );
  });

  it("keeps the skip and empty-message wordings", () => {
    expect(
      buildFallbackAck({ updated_slots: {}, skipped_slots: ["gmat_gre"] }, "这项先跳过")
    ).toBe("好，这项先跳过。");
    expect(buildFallbackAck(none, "")).toBe("跟我说说你的情况就行。");
  });
});

describe("/api/agent/turn fallback (no model key, issue #48)", () => {
  const emptyState = {
    slots: {},
    skipped: [],
    askedIds: [],
    stage: "core",
    userPath: "default",
  } as const;

  async function turn(body: Record<string, unknown>, ip: string) {
    const res = await POST(
      new NextRequest("http://localhost/api/agent/turn", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify(body),
      })
    );
    expect(res.status).toBe(200);
    return res.json();
  }

  it("records the target major without inventing a grade", async () => {
    const body = await turn(
      {
        state: emptyState,
        turnCount: 1,
        lastAskedSlot: "grade",
        lastUserMessage: "我想读商业分析",
        history: [],
      },
      "10.20.0.1"
    );

    expect(body.provider).toBe("state-machine");
    expect(body.updated_slots).toEqual({ target_major: "商业分析" });
    expect(body.ack).toContain("记下");
    expect(body.ack).toContain("目标专业");
    expect(body.questions).toHaveLength(1);
    expect(body.questions[0].slot).not.toBe("target_major");
    expect(body.updated_slots.grade).toBeUndefined();
  });

  it("tells the user when nothing was recorded", async () => {
    const body = await turn(
      {
        state: emptyState,
        turnCount: 2,
        lastAskedSlot: "grade",
        lastUserMessage: "嗯嗯好的",
        history: [],
      },
      "10.20.0.2"
    );

    expect(body.updated_slots).toEqual({});
    expect(body.ack).toContain("没记下");
    expect(body.questions).toHaveLength(1);
  });

  it("keeps the local skip working", async () => {
    const body = await turn(
      {
        state: emptyState,
        turnCount: 3,
        lastAskedSlot: "gmat_gre",
        lastUserMessage: "这项先跳过",
        history: [],
      },
      "10.20.0.3"
    );

    expect(body.skipped_slots).toEqual(["gmat_gre"]);
    expect(body.ack).toContain("跳过");
    expect(body.updated_slots).toEqual({});
  });

  it("keeps exact profile fields separate in one offline turn", async () => {
    const response = await turn({
      state: emptyState, lastAskedSlot: "grade", turnCount: 1, history: [],
      lastUserMessage: "我大三，中山大学金融，GPA 3.7/4，雅思7",
    }, "10.20.0.4");
    expect(response.provider).toBe("state-machine");
    expect(response.updated_slots).toMatchObject({
      grade: "大三", school: "中山大学", major: "金融", gpa: "3.7/4",
      gpa_scale: "4分制", language: "雅思 7", language_score: "雅思7",
    });
    expect(response.questions).toHaveLength(1);
    expect(response.updated_slots[response.questions[0].slot]).toBeUndefined();
  });
});

it("does not assign future education to current background", () => {
  expect(extractDeterministicSlots("我希望大三去英国交换，目前大二").updated_slots).toEqual({ grade: "大二" });
  expect(extractDeterministicSlots("我想去清华大学金融").updated_slots).toEqual({});
});

it("preserves explicit scale, all language subscores and the previous exam", () => {
  expect(extractDeterministicSlots("GPA 4.8/4").updated_slots).toEqual({});
  expect(extractDeterministicSlots("GPA 3.6，满分5").updated_slots.gpa_scale).toBe("5分制");
  expect(extractDeterministicSlots("GPA 4.2/4.3").updated_slots.gpa_scale).toBe("4.3分制");
  const score = "雅思7.5，听力8，阅读7，写作6，口语6.5";
  expect(extractDeterministicSlots(score).updated_slots.language_score).toBe(score);
  expect(extractDeterministicSlots("100", "language_score", { language: "托福" }).updated_slots.language_score).toBe("托福 100");
});

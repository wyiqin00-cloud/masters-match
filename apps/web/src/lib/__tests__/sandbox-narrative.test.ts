import { describe, expect, it } from "vitest";
import {
  DEFAULT_SANDBOX_STATE,
  ieltsShortfall,
  programKeyNote,
} from "../agent/sandbox-shared";
import { evaluateSandbox } from "../agent/sandbox";

describe("sandbox summary narrative helpers", () => {
  it("computes the IELTS shortfall from each program's own requirement", () => {
    expect(ieltsShortfall(7.5, "6.5")).toBe(1);
    expect(ieltsShortfall(7.0, "6.5")).toBe(0.5);
    expect(ieltsShortfall(6.5, "6.5")).toBeNull();
    expect(ieltsShortfall(7.5, "7.0+")).toBeNull();
    expect(ieltsShortfall(null, "6.5")).toBeNull();
  });

  it("uses the program-specific shortfall as the key note", () => {
    expect(
      programKeyNote(
        {
          deadlineStatus: "当届有效",
          ieltsMin: 7.5,
          testPolicy: "可选/可豁免",
          feeStatus: "known",
        },
        { language: "6.5" }
      )
    ).toBe("雅思还差 1.0 分（要求 7.5）");
    expect(
      programKeyNote(
        {
          deadlineStatus: "当届有效",
          ieltsMin: 7.0,
          testPolicy: "可选/可豁免",
          feeStatus: "known",
        },
        { language: "6.5" }
      )
    ).toBe("雅思还差 0.5 分（要求 7.0）");
    expect(
      programKeyNote(
        {
          deadlineStatus: "滚动招生",
          ieltsMin: 6.5,
          testPolicy: "可选/可豁免",
          feeStatus: "known",
        },
        { language: "6.5" }
      )
    ).toBe("截止：滚动招生");
  });

  it("lists budget exits with their exact overage and language-gap programs", () => {
    const evaluation = evaluateSandbox({
      ...DEFAULT_SANDBOX_STATE,
      language: "6.5",
      budgetWan: 45,
      rankingFloor: 999,
    });

    expect(evaluation.budgetExits.length).toBe(evaluation.overBudgetCount);
    expect(evaluation.budgetExits.length).toBeGreaterThan(0);
    for (const exit of evaluation.budgetExits) {
      expect(exit.overByWan).toBeGreaterThan(0);
      expect(Math.round((exit.costWan - 45) * 10) / 10).toBe(exit.overByWan);
    }

    const langGap = evaluation.hardGaps.find((gap) => gap.id === "lang-7");
    expect(langGap?.items?.length).toBeGreaterThan(0);
    expect(langGap!.items!.every((item) => item.note.includes("还差"))).toBe(true);
    const sevenFive = langGap!.items!.find((item) => item.note.includes("要求 7.5"));
    expect(sevenFive?.note).toContain("还差 1.0 分");
  });
});

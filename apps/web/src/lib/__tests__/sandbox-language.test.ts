import { it, expect } from "vitest";
import { getData } from "../data";
import { applyAgentSlotsToSandbox } from "../profile-sync";
import { DEFAULT_SANDBOX_STATE as defaults, languageCheck, evaluateSandbox } from "../agent/sandbox";

it("keeps IELTS deficits out of safety, with conditional waiver instructions", () => {
  const item = { ...getData().listItems[0], ieltsMin: 7, toeflMin: 100, englishSummary: "可申请豁免" };
  const state = { ...defaults, language: "6.5" as const };
  expect(languageCheck(item, state).languageNote).toContain("还差 0.5 分");
  expect(languageCheck(item, state).languageNote).toContain("豁免");
  expect(languageCheck(item, { ...defaults, language: "7.0+" })).toEqual({});
  const toefl = applyAgentSlotsToSandbox(defaults, { language: "托福 95" }).state;
  expect(languageCheck(item, toefl).languageNote).toContain("还差 5 分");
  const results = evaluateSandbox({ ...state, rankingFloor: 999, budgetWan: 999, discipline: "全部" });
  expect(results.buckets.find(b => b.label === "保底")!.items.some(i => i.languageGap)).toBe(false);
  const exact = applyAgentSlotsToSandbox(defaults, { language: "雅思 7.5，写作5.5" }).state;
  const withSub = getData().listItems.find(i => i.ieltsMin === 7 && getData().programById.get(i.id)?.admissions.ieltsSubMin === 6)!;
  expect(languageCheck(withSub, exact).languageGap).toBe(true);
  const subOnly = getData().listItems.find(i => getData().programById.get(i.id)?.admissions.ieltsSubMin === 6.5)!;
  const lowBand = applyAgentSlotsToSandbox(defaults, { language: "雅思 7.5，写作6.0" }).state;
  expect(languageCheck({ ...subOnly, ieltsMin: null }, lowBand)).toMatchObject({
    languageGap: true, languageNote: expect.stringContaining("最低单项 6，要求 6.5"),
  });
});

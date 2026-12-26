import { it, expect } from "vitest";
import { computePersona } from "../agent/persona";
import { evaluateSandbox } from "../agent/sandbox";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";

it.each([30, 33, 35, 50, 80, 100])("respects the same Singapore BA tuition limit at %i 万", budgetWan => {
  const actual = computePersona({ regions_pref: "新加坡", target_major: "商业分析与量化",
    budget: budgetWan + "万", budget_scope: "仅学费", ranking_floor: "不限" }, 1);
  const list = evaluateSandbox({ ...DEFAULT_SANDBOX_STATE, regionFilter: "新加坡",
    discipline: "商业分析与量化", budgetWan, includeLiving: false, rankingFloor: 999 });
  expect(actual.poolCount).toBe(list.matchedCount);
  expect(actual.unknownFeeCount).toBe(list.unknownFeeCount);
  expect(actual.overBudgetCount).toBe(list.overBudgetCount);
  if (budgetWan === 30) expect(actual.poolCount).toBe(0);
});

it.each([33, 100, 999])("only admits projects within the exact %i 万 ceiling", budgetWan => {
  for (const includeLiving of [false, true]) {
    const budget = budgetWan === 999 ? "不限" : budgetWan + "万";
    const actual = computePersona({ budget, budget_scope: includeLiving ? "含生活费" : "仅学费", ranking_floor: "不限" }, 1);
    const result = evaluateSandbox({ ...DEFAULT_SANDBOX_STATE, discipline: "全部", regionFilter: "全球",
      budgetWan, includeLiving, rankingFloor: 999 });
    expect(actual.poolCount).toBe(result.matchedCount);
    const items = result.buckets.flatMap(b => b.items);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      const cost = includeLiving ? item.estimatedTotalWan ?? item.tuitionWan : item.tuitionWan;
      if (budgetWan !== 999) expect(cost!).toBeLessThanOrEqual(budgetWan);
    }
    if (budgetWan === 999) expect(result.overBudgetCount).toBe(0);
  }
});

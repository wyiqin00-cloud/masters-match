import { it, expect } from "vitest";
import { computePersona } from "../agent/persona";
import { evaluateSandbox } from "../agent/sandbox";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";

it.each([30, 35, 50, 80])("respects the same Singapore BA tuition limit at %i 万", budgetWan => {
  const actual = computePersona({ regions_pref: "新加坡", target_major: "商业分析与量化",
    budget: budgetWan + "万", budget_scope: "仅学费", ranking_floor: "不限" }, 1);
  const list = evaluateSandbox({ ...DEFAULT_SANDBOX_STATE, regionFilter: "新加坡",
    discipline: "商业分析与量化", budgetWan, includeLiving: false, rankingFloor: 999 });
  expect(actual.poolCount).toBe(list.matchedCount);
  expect(actual.unknownFeeCount).toBe(list.unknownFeeCount);
  expect(actual.overBudgetCount).toBe(list.overBudgetCount);
  if (budgetWan === 30) expect(actual.poolCount).toBe(0);
});

import { expect, it } from "vitest";
import { DEFAULT_SANDBOX_STATE as empty, toggleRegion, selectedRegions, evaluateSandbox } from "../agent/sandbox";
import { applyAgentSlotsToSandbox } from "../profile-sync";

it("combines three distinct markets without admitting continental Europe", () => {
  const start = { ...empty, discipline: "全部", budgetWan: 999, rankingFloor: 999 };
  const combined = toggleRegion(toggleRegion(toggleRegion(start, "英国"), "香港"), "新加坡");
  const result = evaluateSandbox(combined);
  expect(Object.keys(result.countryCounts).sort()).toEqual(["英国", "中国香港", "新加坡"].sort());
  expect(selectedRegions(toggleRegion(combined, "香港"))).toEqual(["英国", "新加坡"]);
  expect(selectedRegions(toggleRegion(combined, "全球"))).toEqual([]);
  expect(selectedRegions({ regionFilter: "欧洲" })).toEqual(["英国", "欧陆"]);
  expect(applyAgentSlotsToSandbox(start, { regions_pref: "英国、香港、新加坡" }).state.regionFilters).toEqual(combined.regionFilters);
});

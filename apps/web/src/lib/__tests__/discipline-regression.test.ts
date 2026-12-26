import { expect, it } from "vitest";
import { getData, queryPrograms } from "../data";

it("keeps MiM in management and adjacent specializations out of BA", () => {
  const byId = getData().programById;
  for (const id of ["masters.reczz28lQgITsURn", "masters.reczz28lQgITsUsn"]) {
    expect(byId.get(id)?.discipline).toBe("管理与商业");
  }
  const ba = queryPrograms({ discipline: "商业分析与量化", limit: 2000 });
  expect(ba.items.some(p => /Management in Retailing|MPS in Real Estate/.test(p.name))).toBe(false);
  expect(ba.items.some(p => /Business Analytics/.test(p.name))).toBe(true);
});

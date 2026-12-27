import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { diagnoseProgram } from "../match-engine";

describe("international tuition used for cards and budget filtering", () => {
  it("uses UBC MBAN international tuition (CAD 75,436 at 4.67 CNY/CAD) in tuition fields and list items", () => {
    const { programById, listItems } = getData();
    const id = "masters.reczz28mcDEnP4Ky";
    const program = programById.get(id)!;
    const listItem = listItems.find((i) => i.id === id)!;
    expect(program.tuition.minWan).toBeCloseTo(35.2, 1);
    expect(program.tuition.maxWan).toBeCloseTo(35.2, 1);
    expect(program.tuition.display).toContain("CAD $75,436");
    expect(program.tuition.note).toContain("CAD $46,322");
    expect(program.tuition.note).toContain("4.67");
    expect(program.tuition.note).toContain("2026-12-24");
    expect(listItem.tuitionWan).toBeCloseTo(35.2, 1);
    expect(listItem.tuitionDisplay).toContain("75,436");
  });

  it("tuition budget check passes a 45 万 budget and flags a 30 万 budget", async () => {
    const id = "masters.reczz28mcDEnP4Ky";
    const budget45 = createEmptyProfile();
    budget45.preferences.budgetMaxWan = 45;
    const budget30 = createEmptyProfile();
    budget30.preferences.budgetMaxWan = 30;

    const r45 = await diagnoseProgram(id, budget45, { useRemoteAI: false });
    const r30 = await diagnoseProgram(id, budget30, { useRemoteAI: false });
    const dim = (r: typeof r45) =>
      r?.goalFit.dimensions.find((d) => d.label === "学费预算")?.status;
    expect(dim(r45)).toBe("契合");
    expect(dim(r30)).toBe("权衡");
  });
});

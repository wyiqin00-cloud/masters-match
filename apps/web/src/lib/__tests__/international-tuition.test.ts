import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { diagnoseProgram } from "../match-engine";

describe("international tuition used for cards and budget filtering", () => {
  it("uses UBC MBAN international tuition (CAD 75,436) in tuition fields and list items", () => {
    const { programById, listItems } = getData();
    const id = "masters.reczz28mcDEnP4Ky";
    const program = programById.get(id)!;
    const listItem = listItems.find((i) => i.id === id)!;
    expect(program.tuition.minWan).toBeCloseTo(54.3, 1);
    expect(program.tuition.maxWan).toBeCloseTo(54.3, 1);
    expect(program.tuition.display).toContain("75,436");
    expect(program.tuition.note).toContain("46,322");
    expect(listItem.tuitionWan).toBeCloseTo(54.3, 1);
    expect(listItem.tuitionDisplay).toContain("75,436");
  });

  it("tuition budget check compares against international tuition", async () => {
    const id = "masters.reczz28mcDEnP4Ky";
    const below = createEmptyProfile();
    below.preferences.budgetMaxWan = 45;
    const above = createEmptyProfile();
    above.preferences.budgetMaxWan = 60;

    const lowReport = await diagnoseProgram(id, below, { useRemoteAI: false });
    const highReport = await diagnoseProgram(id, above, { useRemoteAI: false });
    const dim = (r: typeof lowReport) =>
      r?.goalFit.dimensions.find((d) => d.label === "学费预算")?.status;
    expect(dim(lowReport)).toBe("权衡");
    expect(dim(highReport)).toBe("契合");
  });
});

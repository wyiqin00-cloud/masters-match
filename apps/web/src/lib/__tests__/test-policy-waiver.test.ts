import { describe, it, expect } from "vitest";
import { getData, queryPrograms } from "../data";
import { evaluateRulesDeterministic } from "../rule-engine";
import { createEmptyProfile } from "../client-profile";

const RICE_ID = "masters.reczz28lQgITsWr7";
const GATECH_ID = "masters.reczz28lQgITsZhW";
const UCSD_ID = "masters.reczz28lQgITsZpG";

describe("Standardized test policy negation and voluntary submission (#140)", () => {
  it("excludes non-waivable programs from testWaivedOnly and marks voluntary UCSD as waivable/optional", () => {
    const { programById } = getData();
    expect(programById.get(RICE_ID)?.admissions.testPolicy).toBe("必需");
    expect(programById.get(GATECH_ID)?.admissions.testPolicy).toBe("必需");
    expect(programById.get(UCSD_ID)?.admissions.testPolicy).toBe("可选/可豁免");

    const waivedIds = new Set(
      queryPrograms({ testWaivedOnly: true, limit: 2000 }).items.map((p) => p.id)
    );
    expect(waivedIds.has(RICE_ID)).toBe(false);
    expect(waivedIds.has(GATECH_ID)).toBe(false);
    expect(waivedIds.has(UCSD_ID)).toBe(true);
  });

  it("does not force test prep on a student without scores for voluntary submission programs", () => {
    const { programById, rulesByProgram } = getData();
    const program = programById.get(UCSD_ID)!;
    const profile = createEmptyProfile();
    profile.eligibility.gmatScore = null;
    profile.eligibility.greScore = null;

    const result = evaluateRulesDeterministic(program, rulesByProgram[program.id] ?? [], profile);
    const gate = result.hardRequirements.find((g) => g.id === "test-gate")
      ?? result.mustImprove.find((g) => g.id === "test-gate");

    expect(gate?.status).not.toBe("不符合");
    expect(result.studentMissing).not.toContain("GMAT 或 GRE 成绩");
    expect(gate?.nextStep ?? "").not.toContain("需尽早安排备考");
  });
});

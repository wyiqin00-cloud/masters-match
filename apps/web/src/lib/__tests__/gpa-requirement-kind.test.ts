import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { evaluateRulesDeterministic } from "../rule-engine";
import type { CanonicalProgram, StudentProfile } from "../types";

function evalGpa(programId: string, gpa: number) {
  const { programById, rulesByProgram } = getData();
  const program: CanonicalProgram | undefined = programById.get(programId);
  expect(program, `canonical program ${programId}`).toBeDefined();
  const profile: StudentProfile = createEmptyProfile();
  profile.competitiveness.gpa = gpa;
  profile.competitiveness.gpaScale = 4.0;
  const result = evaluateRulesDeterministic(
    program!,
    rulesByProgram[programId] ?? [],
    profile
  );
  const gate = result.hardRequirements.find((g) => g.id === "gpa-gate");
  expect(gate).toBeDefined();
  return { gate: gate!, result };
}

describe("GPA requirement kind and multi-condition handling (#142)", () => {
  it("treats graduation GPA (Cornell MPS-AEM 2.5/4.0) as 待核 instead of admission failure", () => {
    const { gate } = evalGpa("masters.reczz28lQgITsW2w", 2.4);
    expect(gate.status).toBe("待核");
    expect(gate.nextStep).toContain("毕业要求");
    expect(gate.nextStep).toContain("官网");
  });

  it("requires recent-semester GPAs for AND conditions (Cornell MEM cumulative 2.8 + terms 2.5)", () => {
    const passCum = evalGpa("masters.reczz28lQgITsW19", 2.8);
    expect(passCum.gate.status).toBe("待核");
    const hints = `${passCum.gate.nextStep ?? ""} ${passCum.result.studentMissing.join(" ")}`;
    expect(hints).toContain("学期");

    const failCum = evalGpa("masters.reczz28lQgITsW19", 2.6);
    expect(failCum.gate.status).toBe("不符合");
  });

  it("treats OR alternatives (McGill CGPA 3.0 or last-two-years 3.2) without false rejection", () => {
    const lowCum = evalGpa("masters.reczz28mcAI1U38T", 2.9);
    expect(lowCum.gate.status).toBe("待核");
    expect(lowCum.gate.nextStep).toContain("最后两年");

    const okCum = evalGpa("masters.reczz28mcAI1U38T", 3.1);
    expect(okCum.gate.status).toBe("符合");
  });

  it("does not fail applicants on preferred/reference GPA scores", () => {
    const { gate } = evalGpa("masters.reczz28lQgITsUPr", 2.5);
    expect(gate.status).not.toBe("不符合");
    expect(gate.alternativeNote).toContain("竞争参考");
  });

  it("keeps ordinary single-line admission GPA hard minimum behavior unchanged", () => {
    const low = evalGpa("masters.reczz28lQgITsaVM", 2.4);
    expect(low.gate.status).toBe("不符合");
    expect(low.gate.nextStep).toContain("3");

    const high = evalGpa("masters.reczz28lQgITsaVM", 3.2);
    expect(high.gate.status).toBe("符合");
    expect(high.gate.nextStep).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getProgramDetail } from "../data";
import { evaluateRulesDeterministic } from "../rule-engine";

function getMajorGate(programId: string, major: string | null, prerequisites: string[]) {
  const detail = getProgramDetail(programId);
  expect(detail).not.toBeNull();
  const profile = createEmptyProfile();
  profile.eligibility.major = major;
  profile.eligibility.prerequisites = prerequisites;
  const result = evaluateRulesDeterministic(detail!.program, detail!.rules, profile);
  const gate = result.hardRequirements.find((g) => g.id === "major-gate");
  expect(gate).toBeDefined();
  return { gate: gate!, studentMissing: result.studentMissing };
}

describe("rule engine major and prerequisite gates", () => {
  it("keeps TAMU MIS with an unrelated major and no prerequisites at 待核 and explains makeup scope", () => {
    const detail = getProgramDetail("masters.reczz28lQgITsh0f")!;
    const { gate, studentMissing } = getMajorGate(
      "masters.reczz28lQgITsh0f",
      "历史学",
      []
    );

    expect(gate.status).toBe("待核");
    expect(gate.status).not.toBe("不符合");
    expect(gate.alternativeNote).toMatch(/本科专业不限/);
    expect(gate.nextStep).toContain("至少 1 门（4 门范围内）");
    expect(gate.nextStep).toContain("可入学前补修");
    expect(gate.nextStep).toContain("先修");
    expect(gate.projectBasis).toContain(detail.program.admissions.prerequisites);
    expect(studentMissing.some((item) => item.includes("先修课程"))).toBe(true);
  });

  it("keeps TAMU MIS with one completed prerequisite at 待核 for manual relevance review", () => {
    const { gate, studentMissing } = getMajorGate(
      "masters.reczz28lQgITsh0f",
      "历史学",
      ["Database Management"]
    );

    expect(gate.status).toBe("待核");
    expect(gate.status).not.toBe("不符合");
    expect(gate.studentFact).toContain("Database Management");
    expect(gate.nextStep).toContain("至少 1 门（4 门范围内）");
    expect(gate.nextStep).toContain("可入学前补修");
    expect(gate.nextStep).toMatch(/核对|相关性/);
    expect(studentMissing.some((item) => item === "相关先修课程")).toBe(false);
  });

  it("keeps an any-major canonical program without prerequisite text at 符合", () => {
    const { gate } = getMajorGate("ao.6a859d95cb92", "历史学", []);

    expect(gate.status).toBe("符合");
    expect(gate.alternativeNote).toBe("官网明确不限本科专业");
    expect(gate.nextStep).toBeNull();
  });

  it("leaves non-anyMajor branch behavior unchanged", () => {
    const programId = "masters.reczz28lQgITsXvS";
    const withMajor = getMajorGate(programId, "历史学", []);
    expect(withMajor.gate.status).toBe("待核");
    expect(withMajor.gate.alternativeNote).toBeNull();
    expect(withMajor.gate.nextStep).toBe("由语义层进一步核对专业相关性与先修学分");
    expect(withMajor.gate.changeable).toBe(true);

    const withoutMajor = getMajorGate(programId, null, []);
    expect(withoutMajor.gate.status).toBe("待核");
    expect(withoutMajor.gate.nextStep).toBe("填写本科专业及已修数理/经管核心课");
    expect(withoutMajor.studentMissing).toContain("本科专业与先修课程清单");
  });
});

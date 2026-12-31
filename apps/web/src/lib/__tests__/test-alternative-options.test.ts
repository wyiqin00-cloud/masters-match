import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { evaluateRulesDeterministic, parseTestOptionGroup } from "../rule-engine";
import type { CanonicalProgram } from "../types";

describe("standardized test alternative option groups (OR semantics)", () => {
  const mscfId = "masters.reczz28lQgITsVdS";

  function runMscf(mutate?: (p: CanonicalProgram, profile: ReturnType<typeof createEmptyProfile>) => void) {
    const { programById, rulesByProgram } = getData();
    const program = structuredClone(programById.get(mscfId)!);
    const profile = createEmptyProfile();
    mutate?.(program, profile);
    const result = evaluateRulesDeterministic(program, rulesByProgram[mscfId] ?? [], profile);
    const gate = result.hardRequirements.find((g) => g.id === "test-gate")!;
    return { gate, result };
  }

  it("structures MSCF Quantitative Assessment and GRE/GMAT as an OR option group", () => {
    const { programById } = getData();
    const admissions = programById.get(mscfId)!.admissions;
    expect(admissions.testPolicy).toBe("必需");
    const options = parseTestOptionGroup(admissions);
    expect(options.map((o) => o.optionType)).toEqual(["assessment", "exam"]);
    expect(options[0].label).toContain("Quantitative Assessment");
    expect(options[1].label).toMatch(/GRE|GMAT/);
  });

  it("is 待核 (not 不符合) with a combined OR missing item when neither path is confirmed", () => {
    const { gate, result } = runMscf();
    expect(gate.status).toBe("待核");
    expect(result.mustImprove.some((g) => g.id === "test-gate")).toBe(false);
    const testMissing = result.studentMissing.filter((m) => /Assessment|GRE|GMAT/.test(m));
    expect(testMissing).toHaveLength(1);
    expect(testMissing[0]).toContain("Quantitative Assessment");
    expect(testMissing[0]).toContain("或");
    expect(testMissing[0]).not.toBe("GRE/GMAT 成绩");
    expect(gate.nextStep).toContain("或");
    expect(gate.nextStep).toContain("任意一项");
  });

  it("satisfies test-gate via completed Quantitative Assessment without requiring GRE/GMAT", () => {
    const { gate, result } = runMscf((_, profile) => {
      profile.eligibility.quantAssessmentCompleted = true;
    });
    expect(gate.status).toBe("符合");
    expect(result.studentMissing.filter((m) => /Assessment|GRE|GMAT/.test(m))).toEqual([]);
    expect(gate.nextStep).toContain("无需再考");
    expect(gate.studentFact).toContain("Quantitative Assessment");
  });

  it("satisfies test-gate via GRE score alone without requiring Quantitative Assessment", () => {
    const { gate, result } = runMscf((_, profile) => {
      profile.eligibility.greScore = 325;
      profile.eligibility.standardizedTest = "GRE";
    });
    expect(gate.status).toBe("符合");
    expect(result.studentMissing.filter((m) => /Assessment/.test(m))).toEqual([]);
    expect(gate.nextStep).toContain("无需再完成");
  });

  it("keeps OR gate 待核 with assessment alternative when submitted score is below explicit minimum", () => {
    const { programById } = getData();
    const program = structuredClone(programById.get(mscfId)!);
    program.admissions.standardizedTests =
      "必须完成免费MSCF Quantitative Assessment或提交GRE成绩（GRE 总分至少 325）二选一";
    const profile = createEmptyProfile();
    profile.eligibility.greScore = 310;
    profile.eligibility.standardizedTest = "GRE";
    const result = evaluateRulesDeterministic(program, [], profile);
    const gate = result.hardRequirements.find((g) => g.id === "test-gate")!;
    expect(gate.status).toBe("待核");
    expect(gate.nextStep).toContain("Quantitative Assessment");
    expect(result.mustImprove.some((g) => g.id === "test-gate")).toBe(false);
  });

  it("honors explicit admissions.testOptions and keeps non-alternative programs on single-exam logic", () => {
    const explicit = parseTestOptionGroup({
      standardizedTests: "GRE required",
      testOptions: [
        { optionType: "exam", label: "GRE/GMAT" },
        { optionType: "assessment", label: "定量能力测评" },
      ],
    });
    expect(explicit.map((o) => o.optionType)).toEqual(["exam", "assessment"]);
    expect(parseTestOptionGroup({ standardizedTests: "仅接受 GMAT，不接受 GRE" }).map((o) => o.optionType)).toEqual(["exam"]);

    const { programById, rulesByProgram } = getData();
    const bonn = programById.get("phd.eu-c45b4e38d8c4")!;
    const profile = createEmptyProfile();
    const result = evaluateRulesDeterministic(bonn, rulesByProgram[bonn.id] ?? [], profile);
    const gate = result.hardRequirements.find((g) => g.id === "test-gate")!;
    expect(gate.status).toBe("待核");
    expect(gate.nextStep).toContain("正式申请前必须补交");
  });
});

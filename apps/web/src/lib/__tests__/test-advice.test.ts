import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { evaluateRulesDeterministic, parseAcceptedExamTypes } from "../rule-engine";
import type { StudentProfile } from "../types";

function gateFor(testText: string, patch: Partial<StudentProfile["eligibility"]> = {}) {
  const base = getData().programs[0];
  const program = {
    ...base,
    admissions: {
      ...base.admissions,
      testPolicy: "必需",
      standardizedTests: testText,
    },
  };
  const profile = createEmptyProfile();
  Object.assign(profile.eligibility, patch);
  const result = evaluateRulesDeterministic(program, [], profile);
  const gate = result.hardRequirements.find((g) => g.id === "test-gate")!;
  return { gate, studentMissing: result.studentMissing };
}

describe("standardized test acceptance drives gate status, missing items and advice", () => {
  it("recommends only GRE General for Duke and GRE for Bonn", () => {
    const { programById, rulesByProgram } = getData();
    const profile = createEmptyProfile();
    profile.eligibility.gmatScore = null;
    profile.eligibility.greScore = null;

    const cases = [
      { id: "phd.reczz28mcTelvyFi", exam: "GRE General" },
      { id: "phd.eu-c45b4e38d8c4", exam: "GRE" },
    ];
    for (const { id, exam } of cases) {
      const program = programById.get(id)!;
      const result = evaluateRulesDeterministic(
        program,
        rulesByProgram[id] ?? [],
        profile
      );
      const gate = result.hardRequirements.find((g) => g.id === "test-gate")!;
      expect(gate.nextStep).toBe(
        `该项目要求提交 ${exam}，当前未填写（信息待补而非已不达标）；正式申请前必须补交，请尽早安排备考与出分`
      );
      expect(gate.status).toBe("待核");
      expect(result.studentMissing).toContain(`${exam} 成绩`);
    }
  });

  it("does not satisfy Duke or Bonn with only a GMAT score", () => {
    const { programById, rulesByProgram } = getData();
    for (const id of ["phd.reczz28mcTelvyFi", "phd.eu-c45b4e38d8c4"]) {
      const profile = createEmptyProfile();
      profile.eligibility.gmatScore = 650;
      profile.eligibility.greScore = null;
      const result = evaluateRulesDeterministic(
        programById.get(id)!,
        rulesByProgram[id] ?? [],
        profile
      );
      const gate = result.hardRequirements.find((g) => g.id === "test-gate")!;
      expect(gate.status).not.toBe("符合");
      expect(gate.status).toBe("待核");
      expect(result.studentMissing.some((s) => s.includes("GRE"))).toBe(true);
      expect(gate.nextStep).not.toBe("核对成绩有效期及官方送分要求");
    }
  });

  it("parses negation scope per clause without confusing GRE General and GRE Subject", () => {
    for (const text of [
      "接受 GRE General 或 GMAT，不接受 GRE Subject",
      "不接受 GRE Subject，接受 GMAT 和 GRE General",
    ]) {
      const parsed = parseAcceptedExamTypes(text);
      expect(parsed.greGeneral).toBe(true);
      expect(parsed.gmat).toBe(true);
      expect(parsed.label).toBe("GMAT 或 GRE General");

      // GRE General score satisfies even though GRE Subject is rejected
      const { gate } = gateFor(text, { greScore: 325, gmatScore: null });
      expect(gate.status).toBe("符合");
      // GMAT score also satisfies
      expect(gateFor(text, { greScore: null, gmatScore: 660 }).gate.status).toBe("符合");
    }
  });

  it("handles GMAT-only, GRE-only, both-accepted and Duke cases for status and todos", () => {
    const onlyGmat = "仅接受 GMAT，不接受 GRE";
    expect(gateFor(onlyGmat, { gmatScore: 650 }).gate.status).toBe("符合");
    const gmatMissing = gateFor(onlyGmat, { gmatScore: null, greScore: 325 });
    expect(gmatMissing.gate.status).toBe("待核");
    expect(gmatMissing.studentMissing.some((s) => s.includes("GMAT"))).toBe(true);
    expect(gmatMissing.studentMissing.some((s) => s.includes("GRE") && !s.includes("GMAT"))).toBe(false);

    const onlyGre = "必须提交 GRE General（不接受 GMAT 替代）";
    expect(gateFor(onlyGre, { gmatScore: 700 }).gate.status).toBe("待核");
    expect(gateFor(onlyGre, { greScore: 320 }).gate.status).toBe("符合");

    const both = "必需：GMAT 或 GRE 均可。";
    expect(gateFor(both, { greScore: 315 }).gate.status).toBe("符合");
    expect(gateFor(both, { gmatScore: 600 }).gate.status).toBe("符合");
    const bothMissing = gateFor(both, { greScore: null, gmatScore: null });
    expect(bothMissing.gate.status).toBe("待核");
    expect(bothMissing.gate.nextStep).toContain("GMAT 或 GRE");

    // Duke text with GMAT-only student does not clear the GRE todo
    const dukeText = "必须提交 GRE General（不接受 GRE Subject 或 GMAT 替代）";
    expect(parseAcceptedExamTypes(dukeText).label).toBe("GRE General");
    const dukeGmatOnly = gateFor(dukeText, { gmatScore: 650, greScore: null });
    expect(dukeGmatOnly.gate.status).toBe("待核");
    expect(dukeGmatOnly.studentMissing).toContain("GRE General 成绩");
  });
  it("does not accept exams marked 未列 or n/a in real canonical texts", () => {
    const { programById } = getData();
    const uw = programById.get("phd.reczz28mcRoXXKPP")!;
    expect(uw.admissions.testPolicy).toBe("必需");
    const p1 = parseAcceptedExamTypes(uw.admissions.standardizedTests);
    expect(p1.gmat).toBe(false);
    const g1 = evaluateRulesDeterministic(uw, getData().rulesByProgram[uw.id] ?? [], (() => {
      const prof = createEmptyProfile();
      prof.eligibility.gmatScore = 650;
      prof.eligibility.greScore = null;
      return prof;
    })()).hardRequirements.find((g) => g.id === "test-gate")!;
    expect(g1.status).not.toBe("符合");

    const scqs = programById.get("masters.reczz28lQgITscqs")!;
    expect(scqs.admissions.standardizedTests).toMatch(/GMAT\s*n\/a/i);
    expect(parseAcceptedExamTypes(scqs.admissions.standardizedTests).gmat).toBe(false);
  });

  it("handles English post-negation and period-separated clauses", () => {
    for (const text of [
      "GRE General required; GMAT not accepted",
      "GRE General required; GMAT scores are not accepted",
      "GMAT (not accepted); GRE General required",
    ]) {
      const p = parseAcceptedExamTypes(text);
      expect(p.greGeneral).toBe(true);
      expect(p.gmat).toBe(false);
      expect(gateFor(text, { gmatScore: 650, greScore: null }).gate.status).not.toBe("符合");
    }
    const gmatOnly = parseAcceptedExamTypes("GMAT required. GRE not accepted.");
    expect(gmatOnly.gmat).toBe(true);
    expect(gmatOnly.greGeneral).toBe(false);
    expect(gateFor("GMAT required. GRE not accepted.", { greScore: 325, gmatScore: null }).gate.status).not.toBe("符合");
  });

  it("invariant: clearly excluded GMAT/GRE never satisfies required gate", () => {
    const { programs } = getData();
    const gmatExcl = /GMAT\s+(?:scores?\s+)?(?:is\s+|are\s+)?not\s+accepted|未列\s*GMAT|GMAT\s*n\/a/i;
    let checkedGmat = 0;
    for (const prog of programs) {
      if (prog.admissions.testPolicy !== "必需") continue;
      const text = prog.admissions.standardizedTests || "";
      if (gmatExcl.test(text)) {
        const parsed = parseAcceptedExamTypes(text);
        if (!parsed.gmat) {
          checkedGmat += 1;
          expect(gateFor(text, { gmatScore: 650, greScore: null }).gate.status).not.toBe("符合");
        }
      }
    }
    expect(checkedGmat).toBeGreaterThan(0);
  });
});

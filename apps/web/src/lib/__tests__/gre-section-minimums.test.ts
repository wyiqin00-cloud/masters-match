import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { evaluateRulesDeterministic } from "../rule-engine";

const UBC_MBAN_ID = "masters.reczz28mcDEnP4Ky";
const NO_MIN_REQUIRED_ID = "masters.reczz28lQgITsZGx";
const GMAT_MIN_ID = "masters.eu-6d4921979af0";

function evaluate(programId: string, scores: Record<string, unknown>, overrideText?: string) {
  const { programs, rulesByProgram } = getData();
  const base = programs.find((p) => p.id === programId);
  expect(base, `canonical program ${programId}`).toBeDefined();
  const program = overrideText === undefined
    ? base!
    : { ...base!, admissions: { ...base!.admissions, standardizedTests: overrideText } };
  const profile = createEmptyProfile();
  Object.assign(profile.eligibility, scores);
  const result = evaluateRulesDeterministic(
    program,
    rulesByProgram[programId] ?? [],
    profile
  );
  const gate = result.hardRequirements.find((g) => g.id === "test-gate")!;
  expect(gate).toBeDefined();
  return { gate, result };
}

describe("required GRE/GMAT explicit minimums", () => {
  it("fails UBC MBAN GRE 310 Q150 and reports the 5-point quant gap", () => {
    const { gate } = evaluate(UBC_MBAN_ID, {
      standardizedTest: "GRE",
      greScore: 310,
      greQuant: 150,
    });
    expect(gate.status).toBe("不符合");
    expect(gate.nextStep).toContain("数学 150 < 155，差 5 分");
    expect(gate.nextStep).not.toBe("核对成绩有效期及官方送分要求");
  });

  it("marks UBC MBAN pending when quant reaches 155 but verbal is missing", () => {
    const { gate, result } = evaluate(UBC_MBAN_ID, {
      standardizedTest: "GRE",
      greScore: 315,
      greQuant: 155,
    });
    expect(gate.status).toBe("待核");
    expect(gate.nextStep).toMatch(/补充.*语文|语文.*补充/);
    expect(gate.nextStep).toContain("155");
    expect(result.studentMissing).toContain("GRE 语文成绩");
  });

  it("passes UBC MBAN when GRE total, quant, and verbal meet minimums", () => {
    const { gate, result } = evaluate(UBC_MBAN_ID, {
      standardizedTest: "GRE",
      greScore: 320,
      greQuant: 160,
      greVerbal: 158,
    });
    expect(gate.status).toBe("符合");
    expect(gate.nextStep).toBe("核对成绩有效期及官方送分要求");
    expect(result.studentMissing).not.toContain("GRE 语文成绩");
  });

  it("keeps total-only pass for a required program without minimum scores", () => {
    const { gate } = evaluate(NO_MIN_REQUIRED_ID, {
      standardizedTest: "GRE",
      greScore: 290,
      greQuant: 140,
      greVerbal: 140,
    });
    expect(gate.status).toBe("符合");
    expect(gate.nextStep).toBe("核对成绩有效期及官方送分要求");
  });

  it("enforces canonical GMAT minimum and ignores GMAT minimum for a GRE-only submission", () => {
    const lowGmat = evaluate(GMAT_MIN_ID, {
      standardizedTest: "GMAT",
      gmatScore: 510,
    }).gate;
    expect(lowGmat.status).toBe("不符合");
    expect(lowGmat.nextStep).toContain("510 < 525");
    const okGmat = evaluate(GMAT_MIN_ID, {
      standardizedTest: "GMAT",
      gmatScore: 530,
    }).gate;
    expect(okGmat.status).toBe("符合");

    const ubcGmat = evaluate(UBC_MBAN_ID, {
      standardizedTest: "GMAT",
      gmatScore: 520,
    }).gate;
    expect(ubcGmat.status).toBe("符合");
  });

  it("supports Chinese, code, and English GRE section minimum phrasing", () => {
    for (const text of [
      "GRE 数学至少155、语文至少155",
      "GRE Q155, V155",
      "GRE Quantitative 155, Verbal 155",
    ]) {
      const { gate } = evaluate(UBC_MBAN_ID, {
        standardizedTest: "GRE",
        greScore: 310,
        greQuant: 150,
        greVerbal: 160,
      }, text);
      expect(gate.status, text).toBe("不符合");
      expect(gate.nextStep, text).toContain("数学 150 < 155，差 5 分");
    }
  });

  it("routes explicit waiver conditions to pending review when minimums are missed", () => {
    const { gate } = evaluate(
      UBC_MBAN_ID,
      { standardizedTest: "GRE", greScore: 310, greQuant: 150, greVerbal: 156 },
      "必需：GRE 数学至少155、语文至少155；本科 GPA 3.5 以上可申请豁免。"
    );
    expect(gate.status).toBe("待核");
    expect(gate.nextStep).toContain("豁免");
    expect(gate.nextStep).toContain("数学 150 < 155，差 5 分");
  });

  it("routes to pending review for another qualifying score instead of vetoing it", () => {
    const { gate } = evaluate(UBC_MBAN_ID, {
      standardizedTest: "GRE",
      greScore: 310,
      greQuant: 150,
      greVerbal: 156,
      gmatScore: 520,
    });
    expect(gate.status).toBe("待核");
    expect(gate.nextStep).toContain("数学 150 < 155，差 5 分");
    expect(gate.nextStep).toContain("其他合格考试");
  });

  it("initializes and merges greVerbal defaults without losing saved values", async () => {
    const { mergeProfileWithDefaults } = await import("../client-profile");
    expect(createEmptyProfile().eligibility.greVerbal).toBeNull();
    const legacy = JSON.parse(JSON.stringify(createEmptyProfile()));
    delete legacy.eligibility.greVerbal;
    expect(mergeProfileWithDefaults(legacy).eligibility.greVerbal).toBeNull();
    legacy.eligibility.greVerbal = 156;
    expect(mergeProfileWithDefaults(legacy).eligibility.greVerbal).toBe(156);
  });

  it("does not apply GRE minimums to a GMAT-only submission and vice versa", () => {
    const { gate } = evaluate(
      UBC_MBAN_ID,
      { standardizedTest: "GMAT", gmatScore: 520 },
      "必需：GRE 数学至少155、语文至少155。"
    );
    expect(gate.status).toBe("符合");
  });
});

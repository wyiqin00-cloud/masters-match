import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { computeLocalHeuristic } from "../decision-provider";
import { evaluateRulesDeterministic } from "../rule-engine";
import type { GateCheckItem, StudentProfile } from "../types";

const FORDHAM_MSBA_ID = "masters.reczz28lQgITsg96";
const IELTS_SUBSCORE_ID = "masters.reczz28lQgITsb22";

function makeProfile(
  ielts: number | null,
  toefl: number | null,
  englishTest: StudentProfile["eligibility"]["englishTest"] = null
): StudentProfile {
  const profile = createEmptyProfile();
  profile.eligibility.ieltsOverall = ielts;
  profile.eligibility.toeflOverall = toefl;
  profile.eligibility.englishTest = englishTest;
  return profile;
}

function evaluateLanguage(programId: string, profile: StudentProfile) {
  const { programById, rulesByProgram } = getData();
  const program = programById.get(programId);
  expect(program).toBeDefined();
  const result = evaluateRulesDeterministic(
    program!,
    rulesByProgram[programId] ?? [],
    profile
  );
  const gate = result.hardRequirements.find((g) => g.id === "english-gate");
  expect(gate).toBeDefined();
  const tier = computeLocalHeuristic(program!, profile, result.hardRequirements).tier;
  return {
    gate: gate as GateCheckItem,
    studentMissing: result.studentMissing,
    tier,
  };
}

describe("IELTS / TOEFL alternative routes (issue #135)", () => {
  it("keeps TOEFL 105 passing after adding IELTS 6.5 on Fordham MSBA", () => {
    const { gate, studentMissing, tier } = evaluateLanguage(
      FORDHAM_MSBA_ID,
      makeProfile(6.5, 105, "TOEFL")
    );
    expect(gate.status).toBe("符合");
    expect(gate.nextStep).toBeNull();
    expect(gate.studentFact).toContain("TOEFL 105");
    expect(studentMissing).not.toContain("雅思四个单项成绩");
    expect(tier).toBe("值得争取");
  });

  it("gives the same verdict regardless of score entry order", () => {
    const ieltsThenToefl = makeProfile(6.5, null, "IELTS");
    ieltsThenToefl.eligibility.toeflOverall = 105;
    ieltsThenToefl.eligibility.englishTest = "TOEFL";

    const toeflThenIelts = makeProfile(null, 105, "TOEFL");
    toeflThenIelts.eligibility.ieltsOverall = 6.5;

    const first = evaluateLanguage(FORDHAM_MSBA_ID, ieltsThenToefl);
    const second = evaluateLanguage(FORDHAM_MSBA_ID, toeflThenIelts);

    expect(first.gate.status).toBe("符合");
    expect(second.gate.status).toBe("符合");
    expect(first.gate.studentFact).toBe(second.gate.studentFact);
    expect(first.gate.nextStep).toBe(second.gate.nextStep);
    expect(first.tier).toBe(second.tier);
  });

  it("still passes with TOEFL 105 alone on Fordham MSBA", () => {
    const { gate } = evaluateLanguage(FORDHAM_MSBA_ID, makeProfile(null, 105, "TOEFL"));
    expect(gate.status).toBe("符合");
    expect(gate.studentFact).toBe("TOEFL 105");
  });

  it("still fails with IELTS 6.5 alone on Fordham MSBA", () => {
    const { gate } = evaluateLanguage(FORDHAM_MSBA_ID, makeProfile(6.5, null, "IELTS"));
    expect(gate.status).toBe("不符合");
    expect(gate.nextStep).toContain("6.5");
    expect(gate.nextStep).toContain("7");
  });

  it("lists both score gaps when TOEFL 95 and IELTS 6.5 both fall short", () => {
    const { gate, tier } = evaluateLanguage(FORDHAM_MSBA_ID, makeProfile(6.5, 95));
    expect(gate.status).toBe("不符合");
    expect(gate.nextStep).toContain("雅思");
    expect(gate.nextStep).toContain("6.5");
    expect(gate.nextStep).toContain("托福");
    expect(gate.nextStep).toContain("95");
    expect(tier).toBe("需补硬项");
  });

  it("passes via TOEFL without requesting IELTS subscores when IELTS overall meets the line", () => {
    const { gate, studentMissing } = evaluateLanguage(
      IELTS_SUBSCORE_ID,
      makeProfile(6.5, 95)
    );
    expect(gate.status).toBe("符合");
    expect(gate.nextStep).toBeNull();
    expect(studentMissing).not.toContain("雅思四个单项成绩");
    expect(gate.nextStep ?? "").not.toContain("单项");
  });

  it("keeps overall status pending when IELTS subscores are missing and TOEFL also falls short", () => {
    const { gate, studentMissing } = evaluateLanguage(
      IELTS_SUBSCORE_ID,
      makeProfile(6.5, 80)
    );
    expect(gate.status).toBe("待核");
    expect(studentMissing).toContain("雅思四个单项成绩");
  });
});

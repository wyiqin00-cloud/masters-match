import { describe, expect, it } from "vitest";
import * as clientProfile from "../client-profile";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { evaluateRulesDeterministic } from "../rule-engine";

const UBC_ECON_ID = "masters.reczz28mcDEnOnoE";
const NO_SUB_SCORE_ID = "masters.reczz28lQgITsgbf";

function evaluate(programId: string, scores: {
  toeflOverall: number | null;
  toeflReading?: number | null;
  toeflListening?: number | null;
  toeflWriting?: number | null;
  toeflSpeaking?: number | null;
}) {
  const { programs, rulesByProgram } = getData();
  const program = programs.find((p) => p.id === programId);
  expect(program, `canonical program ${programId}`).toBeDefined();
  const profile = createEmptyProfile();
  profile.eligibility.englishTest = "TOEFL";
  Object.assign(profile.eligibility, scores);
  const result = evaluateRulesDeterministic(
    program!,
    rulesByProgram[programId] ?? [],
    profile
  );
  const gate = result.hardRequirements.find((g) => g.id === "english-gate");
  expect(gate).toBeDefined();
  return { gate: gate!, result };
}

describe("TOEFL section minimums", () => {
  it("marks overall-only UBC Economics scores as pending and lists all four minimums", () => {
    const { gate, result } = evaluate(UBC_ECON_ID, { toeflOverall: 92 });
    expect(gate.status).toBe("待核");
    expect(gate.nextStep).toContain("总分已达标");
    for (const part of ["22", "21"]) expect(gate.nextStep).toContain(part);
    expect(gate.nextStep).toMatch(/22[\s\S]*22[\s\S]*21[\s\S]*21/);
    expect(result.studentMissing).toContain("托福四个单项成绩");
  });

  it("fails UBC Economics when writing is 20 against minimum 21", () => {
    const { gate } = evaluate(UBC_ECON_ID, {
      toeflOverall: 92,
      toeflReading: 22,
      toeflListening: 22,
      toeflWriting: 20,
      toeflSpeaking: 21,
    });
    expect(gate.status).toBe("不符合");
    expect(gate.nextStep).toContain("写作 20 < 21，差 1 分");
  });

  it("passes UBC Economics when overall and all four sections meet minimums", () => {
    const { gate, result } = evaluate(UBC_ECON_ID, {
      toeflOverall: 92,
      toeflReading: 22,
      toeflListening: 22,
      toeflWriting: 21,
      toeflSpeaking: 21,
    });
    expect(gate.status).toBe("符合");
    expect(result.studentMissing).not.toContain("托福四个单项成绩");
  });

  it("keeps total-only pass for a program without TOEFL section minimums", () => {
    const { gate } = evaluate(NO_SUB_SCORE_ID, { toeflOverall: 105 });
    expect(gate.status).toBe("符合");
  });

  it("parses Chinese individual and English R/L/W/S section minimums", () => {
    const { programs } = getData();
    const base = programs.find((p) => p.id === UBC_ECON_ID)!;
    for (const english of [
      "托福总分90，阅读22、听力22、写作21、口语21",
      "TOEFL iBT 90, R22 L22 W21 S21",
      "TOEFL 90 (Reading 22, Listening 22, Writing 21, Speaking 21)",
    ]) {
      const program = { ...base, admissions: { ...base.admissions, english } };
      const profile = createEmptyProfile();
      profile.eligibility.toeflOverall = 95;
      profile.eligibility.toeflReading = 22;
      profile.eligibility.toeflListening = 22;
      profile.eligibility.toeflWriting = 20;
      profile.eligibility.toeflSpeaking = 21;
      const result = evaluateRulesDeterministic(program, [], profile);
      const gate = result.hardRequirements.find((g) => g.id === "english-gate")!;
      expect(gate.status, english).toBe("不符合");
      expect(gate.nextStep, english).toContain("写作 20 < 21，差 1 分");
    }
  });

  it("keeps total-only failure when TOEFL overall is below minimum", () => {
    const { gate } = evaluate(UBC_ECON_ID, { toeflOverall: 89 });
    expect(gate.status).toBe("不符合");
    expect(gate.nextStep).toContain("89 < 90");
  });
});

describe("TOEFL profile defaults and persistence merge", () => {
  it("initializes all four TOEFL section fields to null", () => {
    const empty = createEmptyProfile().eligibility as Record<string, unknown>;
    for (const key of ["toeflReading", "toeflListening", "toeflWriting", "toeflSpeaking"]) {
      expect(empty[key]).toBeNull();
    }
  });

  it("merges legacy saved profiles with null defaults and preserves saved TOEFL sections", () => {
    const mod = clientProfile as unknown as Record<string, unknown>;
    const merge = mod.mergeProfileWithDefaults;
    expect(merge).toBeTypeOf("function");
    if (typeof merge !== "function") return;
    const legacy = JSON.parse(JSON.stringify(createEmptyProfile())) as Record<string, unknown>;
    delete (legacy.eligibility as Record<string, unknown>).toeflReading;
    const merged = merge(legacy);
    expect(merged.eligibility.toeflReading).toBeNull();

    const legacyElig = legacy.eligibility as Record<string, unknown>;
    legacyElig.toeflReading = 24;
    legacyElig.toeflListening = 23;
    legacyElig.toeflWriting = 22;
    legacyElig.toeflSpeaking = 21;
    const restored = merge(JSON.parse(JSON.stringify(legacy))) as ReturnType<typeof createEmptyProfile>;
    expect(restored.eligibility).toMatchObject({
      toeflReading: 24,
      toeflListening: 23,
      toeflWriting: 22,
      toeflSpeaking: 21,
    });
  });
  it("does not turn class-average or Policy subscore targets into hard minima", () => {
    const { programById, rulesByProgram } = getData();
    const profile = createEmptyProfile();
    profile.eligibility.englishTest = "TOEFL";
    profile.eligibility.toeflOverall = 110;
    profile.eligibility.toeflReading = 26;
    profile.eligibility.toeflListening = 26;
    profile.eligibility.toeflWriting = 25;
    profile.eligibility.toeflSpeaking = 25;
    for (const id of ["phd.reczz28mcLX3HJoL", "phd.reczz28mcLZPEdgi", "phd.reczz28mcLcXOy6z"]) {
      const res = evaluateRulesDeterministic(programById.get(id)!, rulesByProgram[id] ?? [], profile);
      const gate = res.hardRequirements.find((g) => g.id === "english-gate")!;
      expect(gate.status, id).not.toBe("不符合");
      expect(gate.nextStep ?? "").not.toContain("单项未达标");
    }

    const base = programById.get("phd.reczz28mcLX3HJoL")!;
    for (const english of [
      "官网未设最低分数；2026年秋季入学博士生平均TOEFL总分110（阅读28.2/听力27.4/口语26.6/写作27.8）",
      "TOEFL 90 且单项最低 阅读28.2，听力27.4",
    ]) {
      const program = { ...base, admissions: { ...base.admissions, english, toeflMin: 90, ieltsMin: null } };
      const res = evaluateRulesDeterministic(program, [], profile);
      const gate = res.hardRequirements.find((g) => g.id === "english-gate")!;
      expect(gate.nextStep ?? "", english).not.toContain("单项未达标");
    }
  });

  it("full-library invariant: no-min programs never emit section-min failure", () => {
    const { programs } = getData();
    const profile = createEmptyProfile();
    profile.eligibility.englishTest = "TOEFL";
    profile.eligibility.toeflOverall = 110;
    profile.eligibility.toeflReading = 26;
    profile.eligibility.toeflListening = 26;
    profile.eligibility.toeflWriting = 25;
    profile.eligibility.toeflSpeaking = 25;
    for (const program of programs) {
      const text = program.admissions.english || "";
      if (!/未设最低|无最低分|不设最低|无硬性最低/.test(text)) continue;
      const res = evaluateRulesDeterministic(program, [], profile);
      const gate = res.hardRequirements.find((g) => g.id === "english-gate");
      if (gate) expect(gate.nextStep ?? "").not.toContain("单项未达标");
    }
  });
});

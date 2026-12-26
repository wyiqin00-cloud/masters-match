import { describe, expect, it } from "vitest";
import { createEmptyProfile, normalizeProfile } from "../client-profile";
import { getData } from "../data";
import { mergeSandboxIntoProfile } from "../profile-sync";
import { evaluateRulesDeterministic, parseToeflNewScaleMin } from "../rule-engine";
import type { StudentProfile } from "../types";

function withToefl(
  patch: Partial<StudentProfile["eligibility"]>
): StudentProfile {
  const base = createEmptyProfile();
  return {
    ...base,
    eligibility: {
      ...base.eligibility,
      englishTest: "TOEFL",
      ...patch,
    },
  };
}

function englishGate(programId: string, profile: StudentProfile) {
  const { programs, rulesByProgram } = getData();
  const program = programs.find((p) => p.id === programId);
  expect(program, `program ${programId} should exist in canonical`).toBeTruthy();
  const res = evaluateRulesDeterministic(
    program!,
    rulesByProgram[programId] ?? [],
    profile
  );
  const gate = res.hardRequirements.find((g) => g.id === "english-gate");
  expect(gate).toBeTruthy();
  return { gate: gate!, res };
}

describe("TOEFL scale-aware threshold parsing (#138)", () => {
  it("parses new-scale overall minimum from canonical english text without picking up scale bounds or sub-scores", () => {
    expect(
      parseToeflNewScaleMin(
        "托福 iBT 最低 100（旧制）或 5（2026-01-21 起新制），或雅思最低 7.0"
      )
    ).toBe(5);
    expect(
      parseToeflNewScaleMin(
        "需TOEFL iBT 100 / IELTS Academic 7.0 / Duolingo 130 / PTE 61"
      )
    ).toBeNull();
    expect(
      parseToeflNewScaleMin(
        "TOEFL iBT 至少 4.5（按新托福 1–6 分制，旧 120 分制对应分数以 ETS 换算为准）"
      )
    ).toBe(4.5);
    expect(
      parseToeflNewScaleMin(
        "TOEFL iBT单项最低——新制：Speaking 4.5、Reading 4.5、Listening 5.0、Writing 5.0"
      )
    ).toBeNull();
  });
});

describe("TOEFL scale-aware rule engine on real canonical programs (#138)", () => {
  const GEORGETOWN = "masters.reczz28lQgITsY63";
  const LEGACY_ONLY = "masters.reczz28lQgITsgbf";
  const NEW_ONLY_STRUCT = "masters.reczz28lQgITsVJP";

  it("Georgetown: new-scale 5 meets new-scale minimum 5", () => {
    const { gate } = englishGate(
      GEORGETOWN,
      withToefl({ toeflOverall: 5, toeflScale: "new" })
    );
    expect(gate.status).toBe("符合");
  });

  it("Georgetown: legacy 100 meets legacy minimum 100", () => {
    const { gate } = englishGate(
      GEORGETOWN,
      withToefl({ toeflOverall: 100, toeflScale: "legacy" })
    );
    expect(gate.status).toBe("符合");
  });

  it("Georgetown: new-scale 4 fails against new-scale 5, never against legacy 100", () => {
    const { gate } = englishGate(
      GEORGETOWN,
      withToefl({ toeflOverall: 4, toeflScale: "new" })
    );
    expect(gate.status).toBe("不符合");
    expect(gate.nextStep).toContain("4");
    expect(gate.nextStep).toContain("5");
    expect(gate.nextStep).not.toContain("100");
    expect(gate.nextStep).not.toContain("< 100");
  });

  it("project only has legacy line and student reports new scale -> 待核 without cross-scale diff or retake advice", () => {
    const { gate, res } = englishGate(
      LEGACY_ONLY,
      withToefl({ toeflOverall: 5, toeflScale: "new" })
    );
    expect(gate.status).toBe("待核");
    expect(gate.nextStep).toMatch(/分制|换算/);
    expect(gate.nextStep).not.toContain("<");
    expect(gate.nextStep).not.toMatch(/刷分|重考|补考/);
    expect(res.mustImprove.some((g) => g.id === "english-gate")).toBe(false);
  });

  it("project lacks legacy structured line and student reports legacy score -> 待核 prompting scale check", () => {
    const { gate } = englishGate(
      NEW_ONLY_STRUCT,
      withToefl({ toeflOverall: 105, toeflScale: "legacy" })
    );
    expect(gate.status).toBe("待核");
    expect(gate.nextStep).toMatch(/分制|换算|确认/);
    expect(gate.nextStep).not.toContain("<");
  });

  it("unknown student TOEFL scale -> 待核 asking to confirm scale, no numeric comparison", () => {
    const { gate } = englishGate(
      GEORGETOWN,
      withToefl({
        toeflOverall: 5,
        toeflScale: "unknown" as unknown as StudentProfile["eligibility"]["toeflScale"],
      })
    );
    expect(gate.status).toBe("待核");
    expect(gate.nextStep).toMatch(/确认.*分制|分制.*确认/);
    expect(gate.nextStep).not.toContain("<");
  });

  it("legacy-only program keeps legacy behavior unchanged, including default legacy scale", () => {
    const pass = englishGate(
      LEGACY_ONLY,
      withToefl({ toeflOverall: 105, toeflScale: "legacy" })
    ).gate;
    const fail = englishGate(
      LEGACY_ONLY,
      withToefl({ toeflOverall: 98, toeflScale: "legacy" })
    ).gate;
    const defaultScale = withToefl({ toeflOverall: 105 });
    delete defaultScale.eligibility.toeflScale;
    const defaultGate = englishGate(LEGACY_ONLY, defaultScale).gate;

    expect(pass.status).toBe("符合");
    expect(fail.status).toBe("不符合");
    expect(fail.nextStep).toContain("98");
    expect(fail.nextStep).toContain("100");
    expect(defaultGate.status).toBe("符合");
  });
});

describe("toeflScale default persistence and merge (#138)", () => {
  it("createEmptyProfile defaults toeflScale to legacy", () => {
    expect(createEmptyProfile().eligibility.toeflScale).toBe("legacy");
  });

  it("normalizeProfile backfills legacy scale on old archives missing toeflScale and preserves new", () => {
    const oldSaved = createEmptyProfile() as StudentProfile & {
      eligibility: StudentProfile["eligibility"] & { toeflScale?: string };
    };
    delete oldSaved.eligibility.toeflScale;
    oldSaved.eligibility.toeflOverall = 102;

    const restored = normalizeProfile(oldSaved);
    expect(restored.eligibility.toeflScale).toBe("legacy");
    expect(restored.eligibility.toeflOverall).toBe(102);

    const newSaved = createEmptyProfile();
    newSaved.eligibility.toeflScale = "new";
    expect(normalizeProfile(newSaved).eligibility.toeflScale).toBe("new");
  });

  it("profile merges keep existing toeflScale instead of dropping it", () => {
    const base = createEmptyProfile();
    base.eligibility.toeflScale = "new";
    base.eligibility.toeflOverall = 5;
    const merged = mergeSandboxIntoProfile(base, {
      school: "中山大学",
      customSchool: "",
      gpaBand: "85-90",
      language: "7.0+",
      regionFilter: "全球",
      discipline: "全部",
      hasInternship: false,
      budgetWan: 50,
    } as Parameters<typeof mergeSandboxIntoProfile>[1]);
    expect(merged.eligibility.toeflScale).toBe("new");
    expect(merged.eligibility.toeflOverall).toBe(5);
  });
});

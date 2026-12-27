import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getProgramDetail } from "../data";
import { evaluateRulesDeterministic } from "../rule-engine";

const RSM_ID = "masters.eu-6d28a1ac5fc6";
const LANGUAGE_SOURCE_ID = "src.5322ba4a7c38";

describe("rule engine gate evidence sources", () => {
  it("prioritizes the dedicated language page for RSM IELTS evidence and keeps rule sources verifiable", () => {
    const detail = getProgramDetail(RSM_ID)!;
    const profile = createEmptyProfile();
    profile.eligibility.ieltsOverall = 6.5;
    profile.eligibility.ieltsListening = 6.5;
    profile.eligibility.ieltsReading = 6.5;
    profile.eligibility.ieltsWriting = 6.5;
    profile.eligibility.ieltsSpeaking = 6.5;

    const result = evaluateRulesDeterministic(detail.program, detail.rules, profile);
    const englishGate = result.hardRequirements.find((g) => g.id === "english-gate")!;

    expect(englishGate.status).toBe("不符合");
    expect(englishGate.evidenceKind).toBe("规则");
    expect(englishGate.sourceIds[0]).toBe(LANGUAGE_SOURCE_ID);
    expect(englishGate.sourceIds).toContain(LANGUAGE_SOURCE_ID);
    expect(englishGate.sourceIds.length).toBeLessThanOrEqual(3);
    expect(detail.sources[LANGUAGE_SOURCE_ID]?.url).toContain("standardized-english-tests");

    const languageRules = detail.rules.filter((r) => r.category === "语言");
    expect(languageRules.length).toBe(5);
    expect(languageRules.every((r) => r.sourceIds.includes(LANGUAGE_SOURCE_ID))).toBe(true);
    const titles = languageRules.map((r) => r.title);
    expect(titles.some((t) => t.includes("总分"))).toBe(true);
    for (const part of ["阅读", "听力", "写作", "口语"]) {
      expect(titles.some((t) => t.includes(part))).toBe(true);
    }
    expect(languageRules.find((r) => r.title.includes("总分"))?.thresholdNumber).toBe(7);
    expect(languageRules.filter((r) => !r.title.includes("总分")).map((r) => r.thresholdNumber)).toEqual([
      6.5, 6.5, 6.5, 6.5,
    ]);
  });

  it("uses category-matched sources for GPA and standardized test gates without leaking language sources", () => {
    const detail = getProgramDetail(RSM_ID)!;
    const result = evaluateRulesDeterministic(detail.program, detail.rules, createEmptyProfile());
    const gates = result.hardRequirements;

    for (const gate of gates) {
      expect(gate.sourceIds.length).toBeLessThanOrEqual(3);
    }

    const gpaGate = gates.find((g) => g.id === "gpa-gate")!;
    expect(gpaGate.sourceIds).not.toContain(LANGUAGE_SOURCE_ID);
    const degreeSourceIds = new Set(
      detail.rules.filter((r) => r.category === "学历").flatMap((r) => r.sourceIds)
    );
    expect(degreeSourceIds.has(gpaGate.sourceIds[0])).toBe(true);

    const testGate = gates.find((g) => g.id === "test-gate")!;
    expect(testGate.sourceIds).not.toContain(LANGUAGE_SOURCE_ID);
    const testSourceIds = new Set(
      detail.rules.filter((r) => r.category === "标化").flatMap((r) => r.sourceIds)
    );
    expect(testSourceIds.has(testGate.sourceIds[0])).toBe(true);
  });

  it("falls back to generic provenance sources and keeps evidenceKind when a category has no rules", () => {
    const detail = getProgramDetail(RSM_ID)!;
    const nonLanguageRules = detail.rules.filter((r) => r.category !== "语言");
    const result = evaluateRulesDeterministic(detail.program, nonLanguageRules, createEmptyProfile());
    const englishGate = result.hardRequirements.find((g) => g.id === "english-gate")!;

    expect(englishGate.sourceIds).toEqual(detail.program.provenance.sourceIds.slice(0, 3));
    expect(englishGate.evidenceKind).toBe("官网");

    const noTestDetail = getProgramDetail("masters.eu-4e5d9c781133")!;
    expect(noTestDetail.rules.some((r) => r.category === "标化")).toBe(false);
    const noTestResult = evaluateRulesDeterministic(
      noTestDetail.program,
      noTestDetail.rules,
      createEmptyProfile()
    );
    const fallbackTestGate = noTestResult.hardRequirements.find((g) => g.id === "test-gate")!;
    expect(fallbackTestGate.sourceIds).toEqual(noTestDetail.program.provenance.sourceIds.slice(0, 3));
    expect(fallbackTestGate.evidenceKind).toBe("待核");
  });
});

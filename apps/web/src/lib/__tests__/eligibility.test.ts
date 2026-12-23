import { describe, expect, it } from "vitest";
import { createDemoLingnanProfile } from "../client-profile";
import { assessEligibility, deriveCompetitiveness } from "../eligibility";
import { discoverPrograms, diagnoseProgram } from "../match-engine";
import type { GateCheckItem } from "../types";

function gate(status: GateCheckItem["status"], label: string): GateCheckItem {
  return {
    id: label,
    label,
    studentFact: "",
    projectBasis: "",
    status,
    alternativeNote: null,
    evidenceKind: "待核",
    sourceIds: [],
    changeable: true,
    nextStep: null,
  };
}

describe("eligibility and competitiveness are separate", () => {
  it("derives 符合 / 不符合 / 待核验 from hard gates and lists requirements", () => {
    expect(
      assessEligibility([
        gate("符合", "GPA"),
        gate("待核", "语言成绩"),
        gate("待核", "先修课"),
      ])
    ).toEqual({ status: "待核验", unmet: [], pending: ["语言成绩", "先修课"] });

    expect(assessEligibility([gate("不符合", "语言成绩")])).toEqual({
      status: "不符合",
      unmet: ["语言成绩"],
      pending: [],
    });
    expect(assessEligibility([gate("符合", "GPA")])).toEqual({
      status: "符合",
      unmet: [],
      pending: [],
    });
  });

  it("never calls an unresolved hard-gate profile 相对稳妥", () => {
    const signals = {
      eligibilityCertainty: 0.95,
      experienceFit: 0.95,
      preferenceFit: 0.95,
    };
    expect(deriveCompetitiveness(signals, "符合")).toBe("相对稳妥");
    expect(deriveCompetitiveness(signals, "待核验")).toBe("匹配");
    expect(deriveCompetitiveness(signals, "不符合")).toBe("匹配");
  });

  it("shows pending requirements on highly-fit discover items and matches detail", async () => {
    const profile = createDemoLingnanProfile();
    const { active } = discoverPrograms(profile, { limit: 120 });
    const sample = active.find(
      (item) => item.tier === "高度适配" && item.pendingGates > 0
    );
    expect(sample).toBeTruthy();
    expect(sample!.eligibility.status).toBe("待核验");
    expect(sample!.eligibility.pending.length).toBe(sample!.pendingGates);
    expect(sample!.competitiveness).not.toBe("相对稳妥");

    for (const item of active) {
      if (item.eligibility.status !== "符合") {
        expect(item.competitiveness).not.toBe("相对稳妥");
      }
    }

    const report = await diagnoseProgram(sample!.program.id, profile, {
      useRemoteAI: false,
    });
    expect(report!.eligibility).toEqual(sample!.eligibility);
    expect(report!.competitiveness).toBe(sample!.competitiveness);
  });
});

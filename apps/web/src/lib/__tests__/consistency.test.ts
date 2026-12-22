import { describe, it, expect } from "vitest";
import { createDemoLingnanProfile, createEmptyProfile } from "../client-profile";
import { discoverPrograms, diagnoseProgram } from "../match-engine";
import { getData } from "../data";

describe("Match engine consistency invariant", () => {
  it("produces identical tier and gate counts between discover() and diagnoseProgram()", async () => {
    const profile = createDemoLingnanProfile();
    const { active } = discoverPrograms(profile, { limit: 10 });
    expect(active.length).toBeGreaterThan(0);

    for (const item of active.slice(0, 5)) {
      const report = await diagnoseProgram(item.program.id, profile, {
        useRemoteAI: false,
      });
      expect(report).not.toBeNull();
      expect(report!.signals.tier).toBe(item.tier);
      expect(report!.signals.eligibilityCertainty).toBe(
        item.signals.eligibilityCertainty
      );
      expect(report!.signals.experienceFit).toBe(item.signals.experienceFit);
    }
  });

  it("never penalizes unknown/empty preferences as inferred preferences", async () => {
    const empty = createEmptyProfile();
    const { programs } = getData();
    const sample = programs[0];
    const report = await diagnoseProgram(sample.id, empty, {
      useRemoteAI: false,
    });
    expect(report).not.toBeNull();
    expect(report!.goalFit.hasPreferences).toBe(false);
    expect(report!.signals.preferenceFit).toBeNull();
  });
});

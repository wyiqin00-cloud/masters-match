import { expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { discoverPrograms } from "../match-engine";

it("scopes discovery, folded groups and counts to the current target regions (#173)", () => {
  const profile = createEmptyProfile();
  const { programs } = getData();
  for (const regions of [["大陆"], ["香港", "新加坡"], ["香港"], []]) {
    profile.preferences.targetRegions = regions;
    const expected = programs.filter(p => !regions.length || regions.includes(p.region));
    const result = discoverPrograms(profile, { limit: programs.length });
    const rows = [...result.active, ...result.foldedClosed, ...result.foldedIncomplete];
    expect(result.totalEvaluated).toBe(expected.length);
    expect(rows.map(x => x.program.id).sort()).toEqual(expected.map(p => p.id).sort());
    expect(result.active.length).toBeGreaterThan(0);
    for (const [tier, count] of Object.entries(result.tierCounts)) {
      expect(count).toBe(result.active.filter(x => x.tier === tier).length);
    }
  }
});

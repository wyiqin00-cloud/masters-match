import { expect, it } from "vitest";
import { DEFAULT_SANDBOX_STATE as empty, evaluateSandbox } from "../agent/sandbox";
import { mergeSandboxIntoProfile } from "../profile-sync";
import { createEmptyProfile } from "../client-profile";

it("does not turn blank fields into a student, scores or negative claims", () => {
  const profile = mergeSandboxIntoProfile(createEmptyProfile(), empty);
  expect(profile.eligibility.undergradSchool).toBeNull();
  expect(profile.eligibility.englishTest).toBeNull();
  expect(profile.competitiveness.gpa).toBeNull();
  expect(profile.preferences.budgetMaxWan).toBeNull();
  expect(profile.preferences.careerDirections).toEqual([]);
  expect(evaluateSandbox(empty).hardGaps.some(g => ["lang","intern"].includes(g.id))).toBe(false);
});

import { expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { restoreSandboxProfile, mergeSandboxChanges } from "../profile-sync";
import { DEFAULT_SANDBOX_STATE as initial } from "../agent/sandbox-shared";

it("restores facts and only commits explicitly changed filters", () => {
  const profile = createEmptyProfile();
  Object.assign(profile.eligibility, { undergradSchool: "复旦大学", englishTest: "IELTS", ieltsOverall: 6 });
  const state = restoreSandboxProfile(initial, profile);
  expect(state.customSchool).toBe("复旦大学");
  const next = mergeSandboxChanges(profile, state, { ...state, language: "7.0+", budgetWan: 30 });
  expect(next.eligibility.ieltsOverall).toBe(6);
  expect(next.preferences.budgetMaxWan).toBe(30);
  expect(profile.preferences.budgetMaxWan).not.toBe(30);
});

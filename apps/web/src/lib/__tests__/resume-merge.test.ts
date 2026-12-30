import { expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { mergeExtractedProfile } from "../profile-sync";

it("merges original scores without inventing a school or reusing an unrelated scale", () => {
  const base = createEmptyProfile();
  const draft = createEmptyProfile();
  base.competitiveness.gpa = 88;
  base.competitiveness.gpaScale = 100;
  expect(mergeExtractedProfile(base, draft).competitiveness).toMatchObject({ gpa: 88, gpaScale: 100 });
  draft.competitiveness.gpa = 3.5;
  draft.competitiveness.gpaScale = null;
  draft.eligibility.ieltsOverall = 6;
  const result = mergeExtractedProfile(base, draft);
  expect(result.competitiveness).toMatchObject({ gpa: 3.5, gpaScale: null });
  expect(result.eligibility.ieltsOverall).toBe(6);
  expect(result.eligibility.undergradSchool).toBeFalsy();
  expect(result.confirmed).toBe(false);
});

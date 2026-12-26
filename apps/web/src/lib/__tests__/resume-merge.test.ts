import { expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { mergeExtractedProfile } from "../profile-sync";

it("merges original scores without inventing a school or erasing a verified scale", () => {
  const base = createEmptyProfile();
  const draft = createEmptyProfile();
  base.competitiveness.gpaScale = 5;
  draft.competitiveness.gpa = 3.5;
  draft.competitiveness.gpaScale = null;
  draft.eligibility.ieltsOverall = 6;
  const result = mergeExtractedProfile(base, draft);
  expect(result.competitiveness).toMatchObject({ gpa: 3.5, gpaScale: 5 });
  expect(result.eligibility.ieltsOverall).toBe(6);
  expect(result.eligibility.undergradSchool).toBeFalsy();
  expect(result.confirmed).toBe(false);
});

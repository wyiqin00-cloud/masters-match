import { expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { mergeExtractedProfile, profileAnswers, resumeSlots } from "../profile-sync";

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

it("returns original scores and unknown fields for the next question", () => {
  const p = createEmptyProfile();
  Object.assign(p.competitiveness, { gpa: 3.5, gpaScale: 5 });
  Object.assign(p.eligibility, { englishTest: "IELTS", ieltsOverall: 6, ieltsWriting: 5.5 });
  expect(profileAnswers(p)).toMatchObject({ gpa: "3.5/5", gpa_scale: "5分制", language_score: "雅思 6.0 W5.5" });
  expect(profileAnswers(p).school).toBeUndefined();
  p.eligibility.englishTest = "未考";
  expect(profileAnswers(p).language_score).toBeUndefined();
});

it("asks for the scale again when the next resume only supplies the numerator", () => {
  const previous = { gpa: "88/100", gpa_scale: "100分制" };
  const next = createEmptyProfile();
  expect(resumeSlots(previous, {})).toEqual(previous);
  next.competitiveness.gpa = 3.5;
  next.competitiveness.gpaScale = null;
  expect(resumeSlots(previous, profileAnswers(next))).toMatchObject({ gpa: "3.5" });
  expect(resumeSlots(previous, profileAnswers(next)).gpa_scale).toBeUndefined();
  next.competitiveness.gpaScale = 5;
  expect(resumeSlots(previous, profileAnswers(next))).toMatchObject({ gpa: "3.5/5", gpa_scale: "5分制" });
});

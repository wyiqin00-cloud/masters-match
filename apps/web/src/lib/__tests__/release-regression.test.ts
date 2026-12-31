import { expect, it } from "vitest";
import { extractDeterministicSlots as extract } from "../agent/fallback-extract";

it("does not invert a lower budget bound", () => {
  expect(extract("预算30万元及以上").updated_slots.budget).toBeUndefined();
  expect(extract("预算最多30万元").updated_slots.budget).toContain("30");
});

it.each(["目前雅思6.5，雅思7分是目标", "雅思7分是目标，目前雅思6.5"])("preserves actual score in %s", text => {
  expect(extract(text).updated_slots.language).toBe("雅思 6.5");
});

import { fallbackRegexExtract } from "../resume-rules";
it("does not turn a resume goal into an exam result", () => {
  expect(fallbackRegexExtract("雅思7分是目标").eligibility.ieltsOverall).toBeNull();
  expect(fallbackRegexExtract("雅思7分是目标，目前雅思6.5").eligibility.ieltsOverall).toBe(6.5);
});

import { restoreSandboxProfile } from "../profile-sync";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";
it("keeps exact IELTS and never infers a band for an unscaled resume GPA", () => {
  const draft = fallbackRegexExtract("GPA 4.50 IELTS 6.0");
  const restored = restoreSandboxProfile(DEFAULT_SANDBOX_STATE, draft);
  expect(restored.gpaBand).toBe("未知");
  expect(restored.languageScore).toEqual({ exam: "IELTS", overall: 6 });
});

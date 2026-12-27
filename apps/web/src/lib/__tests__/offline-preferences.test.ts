import { expect, it } from "vitest";
import { extractDeterministicSlots } from "../agent/fallback-extract";

it.each([
  ["我不想读商业分析", {}],
  ["本科在英国，打算去新加坡", { regions_pref: "新加坡" }],
  ["不要欧洲，我只想去新加坡", { regions_pref: "新加坡" }],
  ["实习工资30万，预算还没想好", {}],
  ["预算30万以上", {}],
  ["不只算学费，要含生活费", { budget_scope: "含生活费总计" }],
  ["预算8万以内", { budget: "8万以内" }],
  ["预算8.5万", { budget: "8.5万以内" }],
] as const)("only records confirmed preferences for %s", (text, expected) => {
  expect(extractDeterministicSlots(text).updated_slots).toEqual(expected);
});

it.each([
  ["不考虑英国、美国，只想去新加坡", { regions_pref: "新加坡" }],
  ["不考虑英国和美国", {}],
  ["不考虑英国、美国", {}],
  ["英国、美国", { regions_pref: "北美、欧洲" }],
] as const)("preserves the scope of enumerated preferences in %s", (message, expected) => {
  expect(extractDeterministicSlots(message, "regions_pref").updated_slots).toEqual(expected);
});
it.each(["预算30万左右", "预算30万上下"])("does not turn %s into a ceiling", text => {
  expect(extractDeterministicSlots(text, "budget").updated_slots.budget).toBeUndefined();
});

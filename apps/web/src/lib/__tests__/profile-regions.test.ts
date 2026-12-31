import { it, expect } from "vitest";
import { profileRegions, matchesRegions } from "../regions";

it.each([
  [["英国"], ["英国"]],
  [["英国", "欧陆"], ["英国", "欧陆"]],
  [["欧洲"], ["英国", "欧陆"]],
  [["欧洲", "英国"], ["英国", "欧陆"]],
])("round-trips the selected regions %j", (saved, expected) => {
  const selected = profileRegions(saved);
  expect(profileRegions(selected)).toEqual(expected);
  for (const country of ["英国", "法国", "新加坡"]) {
    const item = { country, region: country === "新加坡" ? country : "欧洲" };
    expect(matchesRegions(selected, item)).toBe(matchesRegions(saved, item));
  }
});

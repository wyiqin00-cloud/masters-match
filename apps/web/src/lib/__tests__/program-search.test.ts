import { describe, expect, it } from "vitest";
import { queryPrograms } from "../data";

describe("program search", () => {
  it.each([
    ["北大", "北京大学"],
    ["哥大", "哥伦比亚大学"],
  ])("resolves %s as a whole school token", (alias, school) => {
    const matches = queryPrograms({ q: alias }).items;
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.every((p) => p.schoolNameZh === school)).toBe(true);
    expect(matches).toEqual(queryPrograms({ q: school }).items);
  });

  it.each(["西北大学", "芝加哥大学", "不列颠哥伦比亚大学"])("preserves %s", (school) => {
    expect(queryPrograms({ q: school }).items.some((p) => p.schoolNameZh === school)).toBe(true);
  });

  it("combines school and track terms", () => {
    expect(queryPrograms({ q: "新南威尔士大学 战略与创新" }).items)
      .toContainEqual(expect.objectContaining({ id: "ao.20281d6609d4" }));
    expect(queryPrograms({ q: "北大 战略与创新" }).total).toBe(0);
  });
});

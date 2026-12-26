import { expect, it } from "vitest";
import { createDemoLingnanProfile } from "../client-profile";
import { queryPrograms } from "../data";
import { discoverPrograms } from "../match-engine";

it("counts the same active pool before tier filtering and pagination", () => {
  const profile = createDemoLingnanProfile();
  const full = discoverPrograms(profile, { limit: 10000 });
  expect(Object.values(full.tierCounts).reduce((a,b) => a+b, 0)).toBe(full.active.length);
  const tier = "值得争取";
  const expected = full.active.filter(x => x.tier === tier).map(x => x.program.id);
  expect(expected.length).toBeGreaterThan(40);
  for (const offset of [0, 40]) {
    const page = discoverPrograms(profile, { tier, limit: 40, offset });
    expect(page.tierCounts).toEqual(full.tierCounts);
    expect(page.active.map(x => x.program.id)).toEqual(expected.slice(offset, offset + 40));
  }
});

it.each(["full", "shell"] as const)("paginates the %s catalogue without duplicates", pool => {
  const full = queryPrograms({ pool, limit: 20 });
  expect(full.items.length).toBeGreaterThan(10);
  expect(queryPrograms({ pool, limit: 10, offset: 10 }).items).toEqual(full.items.slice(10));
});

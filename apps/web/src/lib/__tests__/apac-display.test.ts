import { describe, expect, it } from "vitest";
import { getData, isShellProgram, queryPrograms } from "../data";

describe("APAC display scope", () => {
  it("keeps APAC paths without total prices searchable in the default pool", () => {
    const rows = getData().programs.filter(p => p.hasApacDetails && p.tuition.minWan === null);
    const ids = new Set(queryPrograms({ limit: 5000 }).items.map(p => p.id));
    expect(rows.some(p => !p.tuitionRaw)).toBe(true);
    expect(rows.some(p => p.tuitionRaw.includes("/年"))).toBe(true);
    for (const row of rows) expect(ids.has(row.id)).toBe(true);
    expect(queryPrograms({ q: "新加坡国立大学 MSc in Management" }).items.length).toBeGreaterThan(0);
  });

  it("keeps Fudan recommendation rank out of exam and general requirements", () => {
    const rows = getData().programs.filter(p => p.schoolNameZh.includes("复旦") &&
      p.routeRequirements?.some(s => s.label === "推免" && s.lines.join("").includes("前20%")) &&
      p.routeRequirements.some(s => s.label === "统考"));
    expect(rows).toHaveLength(5);
    for (const p of rows) {
      expect(isShellProgram(p)).toBe(false);
      expect(p.admissions.gpaHard).not.toContain("20%");
      expect(p.routeRequirements!.find(s => s.label === "统考")!.lines.join("")).not.toContain("20%");
    }
  });

  it("uses CityU project tuition and never budgets an EFTSL as the whole degree", () => {
    const { programs } = getData();
    const city = programs.find(p => p.name === "MSc Professional Accounting and Corporate Governance")!;
    expect(city.tuitionRaw).toContain("348,000");
    const unitPrices = programs.filter(p => p.tuitionRaw.includes("/EFTSL"));
    expect(unitPrices.length).toBeGreaterThan(0);
    for (const p of unitPrices) {
      expect(p.tuition.minWan).toBeNull();
      expect(isShellProgram(p)).toBe(false);
    }
  });

  it("finds NTU optional-GMAT programs with testWaivedOnly without leaking scoped or non-optional ones", () => {
    const result = queryPrograms({ country: "新加坡", testWaivedOnly: true, limit: 5000 });
    const ids = new Set(result.items.map(p => p.id));
    for (const id of ["ao.6a859d95cb92", "ao.4655b8405d85", "ao.95a1c309ec19", "ao.47e15c1e0af9"]) {
      expect(ids.has(id)).toBe(true);
    }
    expect(ids.has("ao.9a0821156109")).toBe(false);

    const nusFin = getData().programs.find(p => p.id === "ao.89f006538485")!;
    expect(nusFin.admissions.standardizedTests).toBe("GMAT/GRE可选，限单学位");
  });
});

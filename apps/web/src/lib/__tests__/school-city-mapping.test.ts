import { describe, expect, it } from "vitest";
import { CITY_LIFESTYLE_DATA, findCityForSchool } from "../agent/cities";
import { evaluateSandbox } from "../agent/sandbox";
import {
  DEFAULT_SANDBOX_STATE,
  estimateAnnualLivingWan,
  estimateLivingCostWan,
} from "../agent/sandbox-shared";
import { CITIES, SCHOOL_CITY } from "../geo";
import { getData } from "../data";

const SIX_SCHOOLS = [
  { schoolId: "s14", country: "新加坡", city: "新加坡", region: "新加坡" },
  { schoolId: "s15", country: "新加坡", city: "新加坡", region: "新加坡" },
  { schoolId: "s16", country: "新加坡", city: "新加坡", region: "新加坡" },
  { schoolId: "s17", country: "澳大利亚", city: "悉尼", region: "澳洲" },
  { schoolId: "s26", country: "中国大陆", city: "北京", region: "大陆" },
  { schoolId: "s27", country: "中国大陆", city: "上海", region: "大陆" },
];

describe("school city mapping consistency between map and living cost", () => {
  it("maps the six affected schools to their real city and region", () => {
    for (const item of SIX_SCHOOLS) {
      const info = findCityForSchool(item.schoolId, item.country);
      expect(info, item.schoolId).not.toBeNull();
      expect(info!.city, item.schoolId).toBe(item.city);
      expect(info!.country, item.schoolId).toBe(item.country);
      expect(info!.region, item.schoolId).toBe(item.region);

      const mapCityKey = SCHOOL_CITY[item.schoolId];
      expect(mapCityKey, item.schoolId).toBeTruthy();
      expect(CITIES[mapCityKey].name, item.schoolId).toBe(info!.city);
      expect(CITIES[mapCityKey].country, item.schoolId).toBe(info!.country);
    }
  });

  it("never assigns a lifestyle city from a different country than SCHOOL_CITY", () => {
    for (const entry of CITY_LIFESTYLE_DATA) {
      for (const schoolId of entry.schoolIds) {
        const mapKey = SCHOOL_CITY[schoolId];
        if (!mapKey) continue;
        expect(CITIES[mapKey].country, schoolId).toBe(entry.country);
      }
    }
  });

  it("matches map city names for all APAC-coded schools that have a lifestyle entry", () => {
    for (const [schoolId, mapKey] of Object.entries(SCHOOL_CITY)) {
      if (!/^[sy]\d+$/.test(schoolId)) continue;
      const mapCity = CITIES[mapKey];
      if (!mapCity) continue;
      const info = findCityForSchool(schoolId, mapCity.country);
      if (!info) continue;
      expect(info.city, schoolId).toContain(mapCity.name);
      expect(info.country, schoolId).toBe(mapCity.country);
    }
  });

  it("leaves previously correct school mappings unchanged", () => {
    const samples: [string, string, string][] = [
      ["london-school-of-economics-and-political-science", "英国", "伦敦"],
      ["university-of-oxford", "英国", "牛津 / 剑桥"],
      ["new-york-university", "美国", "纽约"],
      ["s01", "中国大陆", "北京"],
      ["s02", "中国大陆", "北京"],
      ["s05", "中国大陆", "北京"],
      ["s03", "中国大陆", "上海"],
      ["s04", "中国大陆", "上海"],
      ["s34", "中国大陆", "广州 / 深圳"],
      ["s11", "中国香港", "香港"],
      ["y01", "中国香港", "香港"],
    ];
    for (const [schoolId, country, expectedCity] of samples) {
      expect(findCityForSchool(schoolId, country)?.city, schoolId).toBe(expectedCity);
    }
  });
});

describe("NUS MSc in Finance budget estimate with living cost", () => {
  it("uses Singapore living cost instead of Beijing and exceeds a 500k budget", () => {
    const item = getData().listItems.find((p) => p.id === "ao.89f006538485");
    expect(item).toBeTruthy();
    expect(item!.schoolId).toBe("s14");

    const cityInfo = findCityForSchool(item!.schoolId, item!.country);
    expect(cityInfo?.city).toBe("新加坡");
    expect(cityInfo?.country).toBe("新加坡");

    const annualLiving = estimateAnnualLivingWan(cityInfo, item!.country);
    const livingWan = estimateLivingCostWan(annualLiving, item!.durationMonths);
    expect(item!.tuitionWan).toBeCloseTo(41.9, 5);
    expect(livingWan).not.toBeNull();
    expect(item!.tuitionWan! + livingWan!).toBeGreaterThan(50);

    const result = evaluateSandbox({
      ...DEFAULT_SANDBOX_STATE,
      discipline: "全部",
      regionFilter: "新加坡",
      rankingFloor: 999,
      budgetWan: 50,
      includeLiving: true,
    });
    const exit = result.budgetExits.find((e) => e.id === "ao.89f006538485");
    expect(exit).toBeTruthy();
    expect(exit!.costWan).toBeGreaterThan(50);
    const matchedIds = result.buckets.flatMap((b) => b.items.map((c) => c.id));
    expect(matchedIds).not.toContain("ao.89f006538485");
  });
});

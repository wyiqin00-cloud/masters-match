import { describe, expect, it } from "vitest";
import { getAtlasSchools, queryPrograms } from "../data";
import { filterAtlasSchools } from "../atlas-school-search";

const schools = getAtlasSchools();
const inCountry = (country: string) => schools.filter((school) => school.country === country);
const names = (country: string, query: string) =>
  filterAtlasSchools(inCountry(country), query).map((school) => school.nameZh);

describe("atlas school search (#126)", () => {
  it("keeps 北大 in mainland China and never substitutes Northwestern", () => {
    expect(names("美国", "北大")).toEqual([]);
    const [pku] = filterAtlasSchools(inCountry("中国大陆"), " 北大 ");
    expect(pku.nameZh).toBe("北京大学");
    expect(queryPrograms({ schoolId: pku.id }).total).toBe(15);
    expect(names("美国", "西北大学")).toContain("西北大学");
  });

  it("matches Columbia without Chicago, Glasgow or British Columbia", () => {
    expect(names("美国", "哥大")).toEqual(["哥伦比亚大学"]);
    expect(names("英国", "哥大")).toEqual([]);
    expect(names("加拿大", "哥伦比亚大学")).toEqual([]);
    expect(names("加拿大", "不列颠哥伦比亚大学")).toContain("不列颠哥伦比亚大学");
    expect(names("美国", "芝加哥大学")).toContain("芝加哥大学");
  });

  it("never widens a city selection and preserves ordinary substring searches", () => {
    const chicago = schools.filter((school) => school.nameZh === "芝加哥大学");
    expect(chicago).toHaveLength(1);
    expect(filterAtlasSchools(chicago, "哥大")).toEqual([]);
    expect(filterAtlasSchools(chicago, "  cHiCaGo ")).toEqual(chicago);
    expect(filterAtlasSchools(chicago, "芝加")).toEqual(chicago);
    expect(filterAtlasSchools(chicago, "   ")).toEqual(chicago);
  });
});

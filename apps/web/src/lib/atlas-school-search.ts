import type { AtlasSchoolItem } from "./geo";

// Match whole queries only: 西北大学 contains 北大, and 芝加哥大学 contains 哥大.
// Keep this lookup client-side; the atlas must not import the server-side catalog.
const exactNames = new Map([
  ["北大", "北京大学"],
  ["哥大", "哥伦比亚大学"],
  ["哥伦比亚大学", "哥伦比亚大学"],
]);

export function filterAtlasSchools(schools: AtlasSchoolItem[], query: string): AtlasSchoolItem[] {
  const term = query.trim().toLowerCase();
  if (!term) return schools;
  const exact = exactNames.get(term);
  if (exact) return schools.filter((school) => school.nameZh === exact);
  return schools.filter(
    (school) => school.nameZh.toLowerCase().includes(term) || school.nameEn.toLowerCase().includes(term)
  );
}

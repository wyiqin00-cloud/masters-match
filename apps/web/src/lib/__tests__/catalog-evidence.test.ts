import { expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData, getProgramDetail, queryPrograms } from "../data";
import { diagnoseProgram } from "../match-engine";

it("keeps published links and every source independently addressable", () => {
  expect(getProgramDetail("masters.eu-090bfbc46a81")).toBeTruthy();
  const nus = getProgramDetail("ao.89f006538485")!;
  expect(nus.program.provenance.sourceUrl).toMatch(/admission-requirements\/$/);
  expect(Object.values(nus.sources).some(s => s.url.endsWith("/application-process/"))).toBe(true);
  const { programs, sources } = getData();
  for (const p of programs) {
    const { sourceUrl, sourceIds } = p.provenance;
    if (sourceUrl) expect(sources[sourceIds[0]].url).toBe(sourceUrl);
    expect(sourceIds.every(id => !!sources[id])).toBe(true);
  }
  for (const s of Object.values(sources)) {
    expect(s.url.match(/https?:\/\//g)).toHaveLength(1);
    expect(s.url).not.toMatch(/\s/);
  }
});

it("excludes candidate links from filters and preserves references", () => {
  const id = "masters.eu-dfb273a7094d";
  const d = getProgramDetail(id)!;
  expect(d.programCases).toHaveLength(0);
  expect(d.schoolCases.filter(c => c.candidateProgramId === id)).toHaveLength(3);
  expect(queryPrograms({hasCasesOnly: true, limit: 5000}).items.some(p => p.id === id)).toBe(false);
  for (const p of getData().listItems) {
    const d = getProgramDetail(p.id)!;
    expect(p.caseCount).toBe(d.program.provenance.caseCount);
    expect(d.programCases.every(c => c.isProgramCase && c.programId === p.id)).toBe(true);
    if (d.program.lingnan?.evidenceStatus.startsWith("未核实")) expect(p.hasLingnan).toBe(false);
  }
  const filtered = queryPrograms({region: "欧洲", lingnanOnly: true, limit: 5000}).items;
  expect(filtered.length).toBeGreaterThan(0);
  expect(filtered.some(p => p.id === "masters.eu-c184b9a79ad1")).toBe(false);
});

it("separates third-party accounts from admission pages", () => {
  const { sources } = getProgramDetail("masters.eu-0211f8952309")!;
  expect(sources["src.0b6d35845ade"].evidenceClass).toBe("third_party");
  expect(Object.values(sources).some(s => s.evidenceClass === "official")).toBe(true);
});

it("retains scoped APAC notes without assuming a mandatory score", () => {
  const rows = getData().programs;
  expect(rows.filter(p => p.admissions.english.includes("英语路径 · 来源")).length).toBeGreaterThanOrEqual(13);
  const a = getProgramDetail("ao.c073883727a6")!.program.admissions;
  expect(a.english).toMatch(/商学院.*待核验.*雅思 6.5/);
  expect(a.ieltsMin).toBeNull();
  expect(getProgramDetail("ao.070dce5ac6ec")!.program.admissions.deadlines)
    .toMatch(/10-07.*01-13.*03-04.*04-13.*国际生/);
  expect(rows.filter(p => p.curriculum.overview.includes("· 课程 · 来源")).length).toBeGreaterThanOrEqual(37);
});

it("does not compare a maximum completion period with the preferred duration", async () => {
  const profile = createEmptyProfile();
  profile.preferences.preferredDurationMaxMonths = 12;
  const report = await diagnoseProgram("masters.reczz28lQgITsasT", profile, {useRemoteAI: false});
  const d = report!.goalFit.dimensions.find(x => x.label === "学制长度");
  expect(d?.status).toBe("项目待核");
  expect(d?.detail).toMatch(/1学年.*最长3年/);
});

it("labels applicant and agency records individually and keeps school links out of ranking", () => {
  const { cases, listItems } = getData();
  const disclosures = cases.filter(c => c.isProgramCase && /公开自报|公开披露/.test(c.verificationStatus));
  expect(disclosures.length).toBeGreaterThan(0);
  expect(disclosures.every(c => c.thirdParty)).toBe(true);
  const order = () => queryPrograms({ limit: 5000 }).items.map(p => p.id);
  const before = order();
  const saved = listItems.map(p => p.hasLingnan);
  try {
    for (const p of listItems) p.hasLingnan = !p.hasLingnan;
    expect(order()).toEqual(before);
  } finally {
    listItems.forEach((p, i) => { p.hasLingnan = saved[i]; });
  }
});

it("does not enforce school-wide alternatives against a low IELTS score", async () => {
  const profile = createEmptyProfile();
  profile.eligibility.ieltsOverall = 5;
  const report = await diagnoseProgram("ao.c073883727a6", profile, { useRemoteAI: false });
  expect(report?.hardRequirements.find(g => g.id === "english-gate")?.status).toBe("待核");
});

import fs from "node:fs";
import path from "node:path";
import type {
  AlumniCase,
  AtomicRule,
  CanonicalProgram,
  DatasetStats,
  ProgramListItem,
  School,
  SourceRecord,
} from "./types";
import type { AtlasSchoolItem } from "./geo";

const PENDING_TEXT = /^(待核|待核验|官网未公开|未知|不适用|尚未公布)/;

function hasLanguageLine(p: CanonicalProgram): boolean {
  return p.admissions.ieltsMin !== null || p.admissions.toeflMin !== null;
}

/**
 * How much of a program's official record is filled in:
 * verification 35, fee 25, language line 15, rules or deadlines 15, duration 10.
 */
export function completenessOf(p: CanonicalProgram, ruleCount: number): number {
  const deadlines = p.admissions.deadlines.trim();
  return (
    (p.verificationStatus === "已核验" ? 35 : 0) +
    (p.tuition.minWan !== null && p.tuition.minWan > 0 ? 25 : 0) +
    (hasLanguageLine(p) ? 15 : 0) +
    (ruleCount > 0 || (deadlines !== "" && !PENDING_TEXT.test(deadlines)) ? 15 : 0) +
    (p.durationMonths !== null ? 10 : 0)
  );
}

/** Upstream has not collected anything usable yet: unverified, no fee number, no language line. */
export function isShellProgram(p: CanonicalProgram): boolean {
  if (p.hasApacDetails) return false;
  // A scoped requirement or a unit price is useful even without an overall budget.
  if (p.routeRequirements?.some(section => section.lines.length > 0)) return false;
  if (["asia-oceania", "asia_oceania"].includes(p.branch) && p.tuitionRaw && !PENDING_TEXT.test(p.tuitionRaw)) return false;
  return (
    p.verificationStatus !== "已核验" &&
    !(p.tuition.minWan !== null && p.tuition.minWan > 0) &&
    !hasLanguageLine(p)
  );
}

interface DataCache {
  schools: School[];
  schoolById: Map<string, School>;
  programs: CanonicalProgram[];
  programById: Map<string, CanonicalProgram>;
  listItems: ProgramListItem[];
  rulesByProgram: Record<string, AtomicRule[]>;
  cases: AlumniCase[];
  casesByProgram: Map<string, AlumniCase[]>;
  casesBySchool: Map<string, AlumniCase[]>;
  sources: Record<string, SourceRecord>;
  stats: DatasetStats;
}

let cache: DataCache | null = null;
let snapshotTime = 0;
let cacheDay = "";

function hongKongDay(now: Date): string {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}

function readJson<T>(filename: string): T {
  const dir = path.join(process.cwd(), "src", "data", "canonical");
  const raw = fs.readFileSync(path.join(dir, filename), "utf-8");
  return JSON.parse(raw) as T;
}

const WINDOW_INTERVAL_RE =
  /(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?\s*至\s*(?:(\d{4})-)?(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/g;
const FULL_DATE_RE = /(\d{4})-(\d{1,2})-(\d{1,2})/g;

function parseUtc8Ms(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): number | null {
  if (month < 1 || month > 12 || hour > 23 || minute > 59) return null;
  const utcNaive = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    utcNaive.getUTCFullYear() !== year ||
    utcNaive.getUTCMonth() !== month - 1 ||
    utcNaive.getUTCDate() !== day
  ) {
    return null;
  }
  // Window times are China time (UTC+8), independent of server timezone.
  return utcNaive.getTime() - 8 * 60 * 60 * 1000;
}

function extractWindowIntervals(text: string): {
  ends: number[];
  ranges: Array<[number, number]>;
} {
  const ends: number[] = [];
  const ranges: Array<[number, number]> = [];
  for (const m of text.matchAll(WINDOW_INTERVAL_RE)) {
    const t = parseUtc8Ms(
      m[6] ? Number(m[6]) : Number(m[1]),
      Number(m[7]),
      Number(m[8]),
      m[9] ? Number(m[9]) : 23,
      m[10] ? Number(m[10]) : 59
    );
    if (t !== null) {
      ends.push(t);
      if (m.index !== undefined) {
        ranges.push([m.index, m.index + m[0].length]);
      }
    }
  }
  return { ends, ranges };
}

function singleRouteWindowsClosed(text: string, nowMs: number): boolean {
  const { ends, ranges } = extractWindowIntervals(text);
  if (ends.length === 0 || ends.some((t) => t > nowMs)) return false;
  // A later round mentioned by full date keeps the program from closing early.
  for (const m of text.matchAll(FULL_DATE_RE)) {
    const idx = m.index ?? -1;
    if (ranges.some(([start, end]) => idx >= start && idx < end)) continue;
    const t = parseUtc8Ms(Number(m[1]), Number(m[2]), Number(m[3]), 23, 59);
    if (t !== null && t > nowMs) return false;
  }
  return true;
}

// HKU Business School lists noon without a zone. The site calendar only
// controls the reminder date, never an inferred cutoff instant.
function unverifiedFinanceRound(program: CanonicalProgram) {
  return program.id === "ao.acd97dfe51b1" && program.nextRoundDate &&
    program.events.some(e => e.date === program.nextRoundDate && e.zone === "未核");
}

export function resolveDeadlineStatus(
  program: CanonicalProgram,
  now: Date = new Date()
): string {
  const status = program.deadlineStatus;
  if (program.finalDeadline || program.nextRoundDate) {
    const today = hongKongDay(now);
    if (program.finalDeadline && today > program.finalDeadline) return "已截止";
    if (program.nextRoundDate && (today > program.nextRoundDate ||
        (today === program.nextRoundDate && unverifiedFinanceRound(program)))) return "待核";
    return status;
  }
  if (status === "已截止" || status === "滚动招生") return status;
  const nowMs = now.getTime();
  const sections = program.routeRequirements;
  if (!sections || sections.length === 0) {
    return singleRouteWindowsClosed(program.admissions.deadlines, nowMs)
      ? "已截止"
      : status;
  }

  const allClosed = sections.every((section) => {
    const text = section.lines.join(" ");
    const { ends } = extractWindowIntervals(text);

    if (ends.some((t) => t > nowMs)) return false;
    return ends.length > 0 || /已结束|已截止/.test(text);
  });

  return allClosed ? "已截止" : status;
}

export function getData(): DataCache {
  // The generator writes stats last. Next dev does not track JSON read via fs.
  if (process.env.NODE_ENV === "development") {
    const stamp = fs.statSync(path.join(process.cwd(), "src/data/canonical/stats.json")).mtimeMs;
    if (stamp !== snapshotTime) cache = null;
    snapshotTime = stamp;
  }
  const now = new Date();
  const today = hongKongDay(now);
  if (cache && cacheDay === today) return cache;
  cacheDay = today;
  const schools = readJson<School[]>("schools.json");
  const schoolById = new Map(schools.map((s) => [s.id, s]));
  const programs = readJson<CanonicalProgram[]>("programs.json").map((p) => {
    const deadlineStatus = resolveDeadlineStatus(p, now);
    if (p.nextRoundDate && unverifiedFinanceRound(p)) {
      const hint = today === p.nextRoundDate ? "请核对本轮截止时刻"
        : today > p.nextRoundDate ? "请核对下一轮安排" : "时区待核";
      const events = p.events.map(e => e.date === p.nextRoundDate && e.zone === "未核"
        ? { ...e, label: e.label + "（时区待核）" } : e);
      return { ...p, deadlineStatus, events,
        admissions: { ...p.admissions, deadlines: p.admissions.deadlines + "；" + hint } };
    }
    return deadlineStatus === p.deadlineStatus ? p : { ...p, deadlineStatus };
  });
  const programById = new Map(programs.map((p) => [p.id, p]));
  const rulesByProgram = readJson<Record<string, AtomicRule[]>>("rules.json");
  const cases = readJson<AlumniCase[]>("cases.json");
  const sources = readJson<Record<string, SourceRecord>>("sources.json");
  const stats = readJson<DatasetStats>("stats.json");

  const casesByProgram = new Map<string, AlumniCase[]>();
  const casesBySchool = new Map<string, AlumniCase[]>();
  for (const c of cases) {
    if (c.programId && c.isProgramCase) {
      const arr = casesByProgram.get(c.programId) ?? [];
      arr.push(c);
      casesByProgram.set(c.programId, arr);
    }
    if (c.schoolId) {
      const arr = casesBySchool.get(c.schoolId) ?? [];
      arr.push(c);
      casesBySchool.set(c.schoolId, arr);
    }
  }

  const listItems: ProgramListItem[] = programs.map((p) => {
    const sch = schoolById.get(p.schoolId);
    const ruleCount = (rulesByProgram[p.id] ?? []).length;
    return {
      id: p.id,
      schoolId: p.schoolId,
      schoolNameEn: p.schoolNameEn,
      schoolNameZh: p.schoolNameZh,
      region: p.region,
      country: p.country,
      branch: p.branch,
      kind: p.kind,
      name: p.name,
      nameZh: p.nameZh,
      discipline: p.discipline,
      degreeType: p.degreeType,
      route: p.route,
      unit: p.unit,
      trackCount: p.tracks.length,
      verificationStatus: p.verificationStatus,
      focusLevel: p.focusLevel,
      deadlineStatus: p.deadlineStatus,
      durationText: p.durationText,
      durationMonths: p.durationMonths,
      teachingLanguage: p.teachingLanguage,
      tuitionDisplay: p.tuition.display,
      tuitionWan: p.tuition.minWan,
      ieltsMin: p.admissions.ieltsMin,
      toeflMin: p.admissions.toeflMin,
      testPolicy: p.admissions.testPolicy,
      ruleCount,
      caseCount: (casesByProgram.get(p.id) ?? []).length,
      hasLingnan: p.lingnan?.supported === true,
      checkedAt: p.provenance.checkedAt,
      sourceUrl: p.provenance.sourceUrl,
      sourceIds: p.provenance.sourceIds,
      englishSummary: p.admissions.english.slice(0, 120),
      gpaHardSummary: p.admissions.gpaHard.slice(0, 120),
      deadlinesSummary: p.admissions.deadlines.slice(0, 140),
      qsRank: sch?.rankings.qs2027 ?? "待核",
      completeness: completenessOf(p, ruleCount),
      isShell: isShellProgram(p),
    };
  });

  // Deadline status is computed once when the cache is first built; restarting or
  // rebuilding is required to refresh it across an application window close time.
  cache = {
    schools,
    schoolById,
    programs,
    programById,
    listItems,
    rulesByProgram,
    cases,
    casesByProgram,
    casesBySchool,
    sources,
    stats,
  };
  return cache;
}

export function getProgramDetail(id: string) {
  const data = getData();
  const program = data.programById.get(id);
  if (!program) return null;
  const school = data.schoolById.get(program.schoolId) ?? null;
  const rules = data.rulesByProgram[id] ?? [];
  const programCases = data.casesByProgram.get(id) ?? [];
  // Candidate links can point across institutions. Keep them out of case counts.
  const schoolCases = data.cases.filter((c) =>
    !c.isProgramCase && (c.candidateProgramId === id || c.programId === id ||
      (!c.candidateProgramId && !c.programId && c.schoolId === program.schoolId))
  );

  const sourceIdSet = new Set<string>(program.provenance.sourceIds);
  for (const r of rules) for (const sid of r.sourceIds) sourceIdSet.add(sid);
  for (const c of [...programCases, ...schoolCases])
    for (const sid of c.sourceIds) sourceIdSet.add(sid);

  const sources: Record<string, SourceRecord> = {};
  for (const sid of sourceIdSet) {
    if (data.sources[sid]) sources[sid] = data.sources[sid];
  }

  return {
    program,
    school,
    rules,
    programCases,
    schoolCases,
    sources,
  };
}

export interface ProgramQueryParams {
  q?: string;
  region?: string;
  country?: string;
  schoolId?: string;
  discipline?: string;
  kind?: string;
  verifiedOnly?: boolean;
  testWaivedOnly?: boolean;
  hasCasesOnly?: boolean;
  lingnanOnly?: boolean;
  openOnly?: boolean;
  /** "full" (default) hides records with nothing collected yet; "shell" lists only those. */
  pool?: "full" | "shell";
  limit?: number;
  offset?: number;
}

// Only resolve whole search tokens, so 西北大学 and 芝加哥大学 stay intact.
const exactSchoolTerms = new Map([
  ["北大", "北京大学"],
  ["哥大", "哥伦比亚大学"],
  ["哥伦比亚大学", "哥伦比亚大学"], // Also a substring of 不列颠哥伦比亚大学.
]);

export function queryPrograms(params: ProgramQueryParams) {
  const { listItems, programById } = getData();
  const q = (params.q ?? "").trim().toLowerCase();

  const tokens = q.split(/\s+/).filter(Boolean);
  const filtered = listItems.filter((item) => {
    if (params.region && params.region !== "全部" && item.region !== params.region)
      return false;
    if (params.country && params.country !== "全部" && item.country !== params.country)
      return false;
    if (params.schoolId && item.schoolId !== params.schoolId) return false;
    if (
      params.discipline &&
      params.discipline !== "全部" &&
      item.discipline !== params.discipline
    )
      return false;
    if (params.kind && params.kind !== "全部" && item.kind !== params.kind)
      return false;
    if (params.verifiedOnly && item.verificationStatus !== "已核验") return false;
    if (
      params.testWaivedOnly &&
      !["可选/可豁免", "免除/不要求"].includes(item.testPolicy)
    )
      return false;
    if (params.hasCasesOnly && item.caseCount === 0) return false;
    if (params.lingnanOnly && !item.hasLingnan) return false;
    if (params.openOnly && item.deadlineStatus === "已截止") return false;
    if (q) {
      const full = programById.get(item.id);
      const hay = [
        item.name,
        item.nameZh,
        item.schoolNameEn,
        item.schoolNameZh,
        item.unit,
        item.route,
        item.discipline,
        item.country,
        ...(full?.aliases ?? []),
        ...(full?.tracks ?? []),
      ]
        .join(" ")
        .toLowerCase();
      // Match all whitespace-separated tokens
      if (!tokens.every((token) => {
        const school = exactSchoolTerms.get(token);
        return school ? item.schoolNameZh === school : hay.includes(token);
      })) return false;
    }
    return true;
  });

  // School partnerships are reference material only and never affect ranking.
  const focusScore: Record<string, number> = {
    重点关注: 3,
    有条件关注: 2,
    待核验: 1,
  };
  const rank = (i: ProgramListItem) =>
    i.completeness * 1000 +
    (i.caseCount > 0 ? 200 : 0) +
    (i.ruleCount > 0 ? 200 : 0) +
    (focusScore[i.focusLevel] ?? 0);
  filtered.sort((a, b) => rank(b) - rank(a) || a.schoolNameEn.localeCompare(b.schoolNameEn) || a.id.localeCompare(b.id));

  // Records with nothing collected yet sit in a separate pool so they never bury complete ones.
  const full = filtered.filter((i) => !i.isShell);
  const shells = filtered.filter((i) => i.isShell);
  const pool = params.pool === "shell" ? shells : full;

  const offset = params.offset ?? 0;
  const limit = params.limit ?? 80;
  return {
    total: pool.length,
    fullTotal: full.length,
    shellTotal: shells.length,
    items: pool.slice(offset, offset + limit),
  };
}

/** Per-school counts for the world map: programs, verified programs, cases and rules. */
export function getAtlasSchools(): AtlasSchoolItem[] {
  const { schools, listItems } = getData();
  const agg = new Map<string, { prog: number; verified: number; cases: number; rules: number }>();
  for (const item of listItems) {
    const cur = agg.get(item.schoolId) ?? { prog: 0, verified: 0, cases: 0, rules: 0 };
    cur.prog += 1;
    if (item.verificationStatus === "已核验") cur.verified += 1;
    cur.cases += item.caseCount;
    cur.rules += item.ruleCount;
    agg.set(item.schoolId, cur);
  }
  return schools.map((s) => {
    const st = agg.get(s.id) ?? { prog: 0, verified: 0, cases: 0, rules: 0 };
    return {
      id: s.id,
      nameEn: s.nameEn,
      nameZh: s.nameZh,
      region: s.region,
      country: s.country,
      qs2027: s.rankings.qs2027,
      programCount: st.prog,
      verifiedCount: st.verified,
      caseCount: st.cases,
      ruleCount: st.rules,
    };
  });
}

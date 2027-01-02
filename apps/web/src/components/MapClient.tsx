"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Search,
  CheckCircle2,
  Clock,
  Scale,
  ArrowUpRight,
  ExternalLink,
  BookOpen,
  Sparkles,
  ChevronRight,
  ChevronDown,
  Filter,
  Archive,
} from "lucide-react";
import { DISCIPLINES, REGIONS } from "@/lib/config";
import { shouldFallbackToShell, type Pool } from "@/lib/program-pool";
import type { DatasetStats, ProgramListItem } from "@/lib/types";
import { useApp } from "./AppContext";
import { cn, extractSourceUrls } from "@/lib/utils";

interface CompactSchool {
  id: string;
  nameEn: string;
  nameZh: string;
  region: string;
  country: string;
}

interface QueryResult {
  total: number;
  fullTotal: number;
  shellTotal: number;
  items: ProgramListItem[];
}

/** How much of the record upstream has actually collected, in words a reader can act on. */
function recordBadge(item: ProgramListItem) {
  if (item.completeness >= 80)
    return { label: "资料齐全", cls: "bg-sage-soft text-sage border-sage/25" };
  if (item.completeness >= 50)
    return { label: "资料较全", cls: "bg-oxford-soft text-oxford border-oxford-border" };
  if (item.completeness >= 25 || (!item.isShell && item.branch.startsWith("asia")))
    return { label: "资料不全", cls: "bg-brass-soft text-brass border-brass-border/60" };
  return { label: "仅有条目", cls: "bg-paper-well text-ink-muted border-rule" };
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[11px] tracking-[0.08em] text-ink-secondary mb-1">{children}</div>
  );
}

export function MapClient({
  stats,
  schools,
}: {
  stats: DatasetStats;
  schools: CompactSchool[];
  sourceCount: number;
}) {
  const searchParams = useSearchParams();
  const { compareIds, toggleCompare, hasSavedProfile } = useApp();

  const [region, setRegion] = useState(searchParams.get("region") ?? "全部");
  const [discipline, setDiscipline] = useState("全部");
  const [kind, setKind] = useState("全部");
  const [schoolId, setSchoolId] = useState(searchParams.get("schoolId") ?? "");
  const [q, setQ] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [testWaivedOnly, setTestWaivedOnly] = useState(false);
  const [hasCasesOnly, setHasCasesOnly] = useState(false);
  const [lingnanOnly, setLingnanOnly] = useState(false);
  /** "full" lists records with collected details; "shell" the entries upstream has not filled in yet. */
  const [pool, setPool] = useState<Pool>("full");
  /** School the list was last entered through; allows one fallback to the shell pool, spent on the first response. */
  const shellFallbackSchool = useRef<string | null>(null);

  const [items, setItems] = useState<ProgramListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [fullTotal, setFullTotal] = useState(0);
  const [shellTotal, setShellTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ProgramListItem | null>(null);

  const queryKey = JSON.stringify([q, region, discipline, kind, schoolId, verifiedOnly, testWaivedOnly, hasCasesOnly, lingnanOnly, pool]);
  const [page, setPage] = useState({ key: queryKey, offset: 0 });
  const offset = page.key === queryKey ? page.offset : 0;
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const goTo = (next: number) => {
    setPage({ key: queryKey, offset: next });
    document.getElementById("program-ledger")?.focus();
  };

  const [preview, setPreview] = useState<string | null>(null);
  const [returnId, setReturnId] = useState<string | null>(null);
  const restoredQuery = useRef<string | null>(null);
  const saveOrigin = (id: string) => {
    const hash = "#map-row-" + encodeURIComponent(id);
    try {
      sessionStorage.setItem(hash, JSON.stringify({
        region, discipline, kind, schoolId, q, verifiedOnly, testWaivedOnly,
        hasCasesOnly, lingnanOnly, pool, offset, scroll: window.scrollY,
      }));
    } catch { /* Navigation is still available without storage. */ }
    history.replaceState(history.state, "", hash);
  };
  useEffect(() => {
    if (!location.hash.startsWith("#map-row-")) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(location.hash) ?? "null");
      if (!saved || !["full", "shell"].includes(saved.pool)
        || !["全部", "master", "doctoral"].includes(saved.kind)
        || ![saved.region, saved.discipline, saved.schoolId, saved.q].every(v => typeof v === "string")
        || ![saved.verifiedOnly, saved.testWaivedOnly, saved.hasCasesOnly, saved.lingnanOnly]
          .every(v => typeof v === "boolean")) return;
      restoredQuery.current = window.location.search;
      shellFallbackSchool.current = null;
      setReturnId(decodeURIComponent(location.hash.slice("#map-row-".length)));
      setRegion(saved.region);
      setDiscipline(saved.discipline);
      setKind(saved.kind);
      setSchoolId(saved.schoolId);
      setQ(saved.q);
      setVerifiedOnly(saved.verifiedOnly);
      setTestWaivedOnly(saved.testWaivedOnly);
      setHasCasesOnly(saved.hasCasesOnly);
      setLingnanOnly(saved.lingnanOnly);
      setPool(saved.pool);
      const key = JSON.stringify([saved.q, saved.region, saved.discipline, saved.kind, saved.schoolId,
        saved.verifiedOnly, saved.testWaivedOnly, saved.hasCasesOnly, saved.lingnanOnly, saved.pool]);
      setPage({ key, offset: Number.isSafeInteger(saved.offset) && saved.offset > 0 ? saved.offset : 0 });
    } catch { /* Fall back to the URL filters. */ }
  }, []);
  useEffect(() => {
    if (!returnId || loading) return;
    const item = items.find((candidate) => candidate.id === returnId);
    if (!item) return;
    setSelected(item);
    const trigger = document.getElementById("map-row-" + encodeURIComponent(item.id));
    trigger?.focus({ preventScroll: true });
    try {
      const saved = JSON.parse(sessionStorage.getItem(location.hash) ?? "{}");
      if (Number.isFinite(saved.scroll)) window.scrollTo({ top: saved.scroll, behavior: "instant" });
    } catch { /* Restore by row when the saved position is unavailable. */ }
    trigger?.scrollIntoView({ block: "nearest", behavior: "instant" });
    setReturnId(null);
  }, [returnId, items, loading]);

  const visibleSchools = schools.filter(
    (s) => region === "全部" || s.region === region
  );

  /** Entering a school (URL, dropdown, region tab) starts from the full pool and re-arms the shell fallback. */
  const enterSchool = (next: string) => {
    setSchoolId(next);
    setPool("full");
    shellFallbackSchool.current = next || null;
  };

  // Sync URL query params when navigating between schools from WorldAtlas or links
  useEffect(() => {
    // The detail link only returns a row hash. A second effect must not reset
    // the restored school or shell pool to the empty query on the same mount.
    if (restoredQuery.current === window.location.search && location.hash.startsWith("#map-row-")) return;
    restoredQuery.current = null;
    setRegion(searchParams.get("region") ?? "全部");
    enterSchool(searchParams.get("schoolId") ?? "");
  }, [searchParams]);

  useEffect(() => {
    setPreview(null);
    if (page.key !== queryKey) setPage({ key: queryKey, offset: 0 });
    setLoadError(false);
    setLoading(true);
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      if (region !== "全部") sp.set("region", region);
      if (discipline !== "全部") sp.set("discipline", discipline);
      if (kind !== "全部") sp.set("kind", kind);
      if (schoolId) sp.set("schoolId", schoolId);
      if (verifiedOnly) sp.set("verifiedOnly", "1");
      if (testWaivedOnly) sp.set("testWaivedOnly", "1");
      if (hasCasesOnly) sp.set("hasCasesOnly", "1");
      if (lingnanOnly) sp.set("lingnanOnly", "1");
      sp.set("pool", pool);
      sp.set("limit", "100");
      sp.set("offset", String(offset));
      let switchingPool = false;
      try {
        const res = await fetch(`/api/programs?${sp.toString()}`, {
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error();
        const data: QueryResult = await res.json();
        if (ctrl.signal.aborted) return;
        const fTotal = data.fullTotal ?? 0;
        const sTotal = data.shellTotal ?? 0;
        // Whatever it says, this is the one response of the current school entry allowed to switch pools.
        const entrySchoolId = shellFallbackSchool.current;
        shellFallbackSchool.current = null;
        // Clicking a school from WorldAtlas whose records are all in the shell pool
        // (e.g. pending verification) should show them instead of an empty screen.
        if (
          shouldFallbackToShell({
            pool,
            schoolId,
            entrySchoolId,
            fullTotal: fTotal,
            shellTotal: sTotal,
          })
        ) {
          // The pool change re-runs this effect and that run owns loading; clearing it here would
          // flash the empty state before the shell list arrives.
          switchingPool = true;
          setPool("shell");
          return;
        }
        const list: ProgramListItem[] = data.items ?? [];
        setItems(list);
        setTotal(data.total ?? 0);
        setFullTotal(fTotal);
        setShellTotal(sTotal);
        setSelected((prev) =>
          prev && list.some((x) => x.id === prev.id) ? prev : list[0] ?? null
        );
      } catch {
        if (!ctrl.signal.aborted) setLoadError(true);
      } finally {
        if (!ctrl.signal.aborted && !switchingPool) setLoading(false);
      }
    }, 100);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [
    offset, retry, queryKey,
    q,
    region,
    discipline,
    kind,
    schoolId,
    verifiedOnly,
    testWaivedOnly,
    hasCasesOnly,
    lingnanOnly,
    pool,
  ]);

  const activeSchool = schools.find((s) => s.id === schoolId);

  const renderRow = (item: ProgramListItem, inShellPool: boolean) => {
    const isSel = selected?.id === item.id;
    const inCompare = compareIds.includes(item.id);
    const badge = recordBadge(item);
    return (
      <div
        key={item.id}
        className={cn(
          "px-4 py-3.5 rounded-[20px] cursor-pointer transition-all relative group border",
          isSel
            ? "bg-paper-card border-oxford/30 shadow-glow"
            : "bg-white/70 border-white/90 hover:bg-paper-card hover:shadow-paper"
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-ink-muted">
              <span className="font-medium text-ink-secondary">
                {item.schoolNameZh || item.schoolNameEn}
              </span>
              <span className="text-rule-strong">·</span>
              <span>{item.country}</span>
              {item.unit && (
                <>
                  <span className="text-rule-strong hidden sm:inline">·</span>
                  <span className="truncate max-w-[180px] hidden sm:inline">
                    {item.unit}
                  </span>
                </>
              )}
            </div>
            <h3 className="font-display text-[17.5px] text-ink leading-snug mt-0.5 group-hover:text-oxford transition-colors">
              <button
                type="button"
                aria-label={`速览 ${item.schoolNameZh || item.schoolNameEn} ${item.name}`}
                aria-pressed={isSel}
                id={"map-row-" + encodeURIComponent(item.id)}
                onClick={() => {
                  setSelected(item);
                  if (window.matchMedia("(max-width: 1023px)").matches) {
                    setPreview(item.id);
                    requestAnimationFrame(() => {
                      document.getElementById("preview-" + item.id)?.scrollIntoView({ block: "nearest" });
                    });
                  }
                }}
                className="text-left after:absolute after:inset-0 after:rounded-[20px] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-oxford focus-visible:after:ring-offset-2"
              >
                {item.name}
              </button>
              {item.nameZh && item.nameZh !== item.name && (
                <span className="text-[13px] text-ink-muted ml-2 font-normal">
                  {item.nameZh}
                </span>
              )}
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="px-2 py-[1px] bg-paper-well border border-rule rounded-full text-ink-secondary">
                {item.route}
              </span>
              <span className="px-2 py-[1px] bg-paper-light border border-rule rounded-full text-ink-muted">
                {item.discipline}
              </span>
              {item.verificationStatus === "已核验" ? (
                <span className="inline-flex items-center gap-0.5 px-2 py-[1px] bg-status-passBg text-status-pass rounded-full">
                  <CheckCircle2 className="w-2.5 h-2.5" />
                  已核验
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 px-2 py-[1px] bg-status-pendingBg text-status-pending rounded-full">
                  <Clock className="w-2.5 h-2.5" />
                  待核验
                </span>
              )}
              <span className={cn("px-2 py-[1px] border rounded-full", badge.cls)}>
                {badge.label}
              </span>
              {item.ruleCount > 0 && (
                <span className="px-2 py-[1px] bg-brass-soft text-brass border border-brass-border/60 rounded-full">
                  {item.ruleCount} 条规则
                </span>
              )}
              {item.caseCount > 0 && (
                <span className="px-2 py-[1px] bg-status-passBg text-status-pass border border-status-pass/20 rounded-full">
                  {item.caseCount} 案例
                </span>
              )}
            </div>
          </div>

          <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
            <div className="text-[12.5px] text-ink tabular-nums whitespace-nowrap">
              {item.tuitionDisplay.split("(")[0].trim() || "待核"}
            </div>
            <div className="text-[11px] text-ink-faint">
              {item.durationMonths ? `${item.durationMonths}个月` : item.durationText.slice(0, 8)}
            </div>
            <button
              aria-label={`${inCompare ? "取消对比" : "加入对比"} ${item.schoolNameZh || item.schoolNameEn} ${item.name}`}
              aria-pressed={inCompare}
              onClick={(e) => {
                e.stopPropagation();
                toggleCompare(item.id);
              }}
              className={cn(
                "relative z-10 mt-0.5 px-2.5 py-0.5 rounded-full text-[10.5px] border transition-colors flex items-center gap-1",
                inCompare
                  ? "bg-oxford text-paper-light border-oxford"
                  : "border-rule text-ink-muted hover:border-oxford hover:text-oxford"
              )}
            >
              <Scale className="w-2.5 h-2.5" />
              <span>{inCompare ? "已选" : "对比"}</span>
            </button>
          </div>
        </div>
        {preview === item.id && (
          <div id={"preview-" + item.id} role="region" aria-label="项目速览"
            className="lg:hidden relative z-10 mt-3 pt-3 border-t border-rule space-y-2 text-sm text-ink-secondary">
            <div className="flex justify-between items-center">
              <strong>项目速览 · {item.deadlineStatus}</strong>
              <button type="button" className="p-2 text-oxford" onClick={() => {
                setPreview(null);
                document.getElementById("map-row-" + encodeURIComponent(item.id))?.focus();
              }}>收起速览</button>
            </div>
            <p>{item.durationText || "学制待核"} · {item.tuitionDisplay || "学费待核"}</p>
            <p>{item.englishSummary || "语言要求待核"}</p>
            <Link href={`/programs/${encodeURIComponent(item.id)}?from=map`} onNavigate={() => saveOrigin(item.id)}
              className="inline-flex items-center rounded-full px-4 h-10 bg-oxford text-paper-light">
              完整档案 <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>
        )}
      </div>
    );
  };

  const resetAll = () => {
    setRegion("全部");
    setDiscipline("全部");
    setKind("全部");
    setQ("");
    setVerifiedOnly(false);
    setTestWaivedOnly(false);
    setHasCasesOnly(false);
    setLingnanOnly(false);
    enterSchool("");
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-14">
      {/* Header & Hierarchical Breadcrumb */}
      <div className="pt-8 pb-5 border-b border-rule">
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] tracking-[0.08em] text-ink-muted mb-2">
          <span>项目库</span>
          <ChevronRight className="w-3 h-3" />
          <span className={region !== "全部" ? "text-oxford" : ""}>
            {region}
          </span>
          {activeSchool && (
            <>
              <ChevronRight className="w-3 h-3" />
              <span className="text-oxford">
                {activeSchool.nameZh || activeSchool.nameEn}
              </span>
            </>
          )}
          {selected && (
            <>
              <ChevronRight className="w-3 h-3" />
              <span className="text-ink truncate max-w-[260px]">
                {selected.name}
              </span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[32px] leading-tight text-ink">项目库</h1>
            <p className="text-[13.5px] text-ink-secondary mt-1">
              浏览无需填写个人资料 · 共收录{" "}
              <span className="tabular-nums text-ink font-medium">
                {stats.programCount}
              </span>{" "}
              项，资料较全的排在前面
              {!loading && (
                <>
                  ：当前条件下{" "}
                  <span className="tabular-nums text-oxford font-medium">
                    {fullTotal}
                  </span>{" "}
                  项
                  {shellTotal > 0 && (
                    <>
                      ，另有{" "}
                      <span className="tabular-nums text-brass font-medium">
                        {shellTotal}
                      </span>{" "}
                      项待核验
                    </>
                  )}
                </>
              )}
            </p>
          </div>

          {/* Region Tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-paper-well/70 border border-rule rounded-full">
            {REGIONS.map((r) => (
              <button
                key={r}
                onClick={() => {
                  setRegion(r);
                  enterSchool("");
                }}
                className={cn(
                  "px-3.5 py-1 text-[12.5px] rounded-full transition-all",
                  region === r
                    ? "bg-paper-card text-oxford font-medium shadow-paper"
                    : "text-ink-secondary hover:text-ink"
                )}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Filter Control Bar */}
      <div className="py-3.5 border-b border-rule flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-[340px]">
          <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索项目名、英文简称、院校或方向..."
            className="w-full h-9 pl-8 pr-3 bg-paper-card border border-rule rounded-full text-[13px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-oxford"
          />
        </div>

        <select
          value={schoolId}
          onChange={(e) => enterSchool(e.target.value)}
          className="h-9 px-3 bg-white/85 border border-rule rounded-full text-[12.5px] text-ink focus:outline-none focus:border-oxford max-w-[220px] truncate"
        >
          <option value="">全部院校（{visibleSchools.length}）</option>
          {visibleSchools.map((s) => (
            <option key={s.id} value={s.id}>
              {s.nameZh || s.nameEn}
            </option>
          ))}
        </select>

        <select
          value={discipline}
          onChange={(e) => setDiscipline(e.target.value)}
          className="h-9 px-3 bg-paper-card border border-rule rounded-full text-[12.5px] text-ink focus:outline-none focus:border-oxford"
        >
          {DISCIPLINES.map((d) => (
            <option key={d} value={d}>
              {d === "全部" ? "全部学科方向" : d}
            </option>
          ))}
        </select>

        <select
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          className="h-9 px-3 bg-paper-card border border-rule rounded-full text-[12.5px] text-ink focus:outline-none focus:border-oxford"
        >
          <option value="全部">硕士 + 直博</option>
          <option value="master">仅硕士项目</option>
          <option value="doctoral">仅本科直博 / 硕博</option>
        </select>

        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
          <Filter className="w-3.5 h-3.5 text-ink-faint mr-0.5 hidden sm:block" />
          {[
            { label: "仅已核验", active: verifiedOnly, toggle: () => setVerifiedOnly(!verifiedOnly) },
            { label: "免/可选标化", active: testWaivedOnly, toggle: () => setTestWaivedOnly(!testWaivedOnly) },
            { label: "含公开项目案例", active: hasCasesOnly, toggle: () => setHasCasesOnly(!hasCasesOnly) },
            { label: "岭院校级或项目关联", active: lingnanOnly, toggle: () => setLingnanOnly(!lingnanOnly) },
          ].map((chip) => (
            <button
              key={chip.label}
              onClick={chip.toggle}
              className={cn(
                "h-8 px-3 text-[11.5px] rounded-full border transition-colors",
                chip.active
                  ? "bg-oxford text-paper-light border-oxford"
                  : "bg-paper-card text-ink-secondary border-rule hover:border-rule-strong"
              )}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Split-View: program list (7 cols) + Quick-Look card (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 lg:gap-8 mt-5 items-start">
        {/* Left Ledger */}
        <div id="program-ledger" tabIndex={-1} className="lg:col-span-7 space-y-2.5 scroll-mt-24">
          {loadError ? (
            <button onClick={() => setRetry((v) => v + 1)}>项目暂时加载失败，点击重试</button>
          ) : loading ? (
            <div className="py-16 text-center text-[13px] text-ink-muted">
              正在检索项目档案...
            </div>
          ) : items.length === 0 ? (
            <div className="vellum-card py-14 px-4 text-center">
              {pool === "full" && shellTotal > 0 ? (
                <>
                  <p className="font-display text-[20px] font-bold text-ink-secondary mb-2">
                    这个条件下还没有资料较全的项目
                  </p>
                  <p className="text-[13px] text-ink-muted mb-4">
                    上游已登记 {shellTotal} 条路径，但学费、语言等明细还没收集，先看条目还是放宽条件？
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      onClick={() => setPool("shell")}
                      className="px-4 py-1.5 text-[12.5px] rounded-full bg-oxford text-paper-light hover:bg-oxford-hover"
                    >
                      查看这 {shellTotal} 条待核验条目
                    </button>
                    <button
                      onClick={resetAll}
                      className="px-4 py-1.5 text-[12.5px] border border-oxford text-oxford rounded-full hover:bg-oxford-soft"
                    >
                      重置全部筛选
                    </button>
                  </div>
                </>
              ) : pool === "shell" && fullTotal > 0 ? (
                <>
                  <p className="font-display text-[20px] font-bold text-ink-secondary mb-2">
                    当前条件下没有匹配的待核验条目
                  </p>
                  <p className="text-[13px] text-ink-muted mb-4">
                    可尝试放宽搜索或筛选条件，或回到资料较全的项目。
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      onClick={() => setPool("full")}
                      className="px-4 py-1.5 text-[12.5px] rounded-full bg-oxford text-paper-light hover:bg-oxford-hover"
                    >
                      回到资料较全的项目
                    </button>
                    <button
                      onClick={resetAll}
                      className="px-4 py-1.5 text-[12.5px] border border-oxford text-oxford rounded-full hover:bg-oxford-soft"
                    >
                      重置全部筛选
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="font-display text-[20px] font-bold text-ink-secondary mb-2">
                    当前条件下暂无匹配项目
                  </p>
                  <p className="text-[13px] text-ink-muted mb-4">
                    可尝试放宽地区、学科或取消「仅已核验 / 含公开项目案例」筛选条件。
                  </p>
                  <button
                    onClick={resetAll}
                    className="px-4 py-1.5 text-[12.5px] border border-oxford text-oxford rounded-full hover:bg-oxford-soft"
                  >
                    重置全部筛选
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {pool === "shell" && (
                <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-[16px] bg-brass-soft/70 border border-brass-border/60 text-[12.5px] text-ink-secondary">
                  <span className="flex items-center gap-2">
                    <Archive className="w-4 h-4 text-brass shrink-0" />
                    待核验补充池：这些条目上游还没收集到学费、语言等明细
                  </span>
                  {fullTotal > 0 ? (
                    <button
                      onClick={() => setPool("full")}
                      className="shrink-0 text-oxford hover:underline underline-offset-4"
                    >
                      收起
                    </button>
                  ) : (
                    <span className="shrink-0 text-ink-faint">当前条件下没有资料较全的项目</span>
                  )}
                </div>
              )}
              {items.map((item) => renderRow(item, pool === "shell"))}

              {pool === "full" && shellTotal > 0 && (
                <button
                  onClick={() => setPool("shell")}
                  className="w-full px-4 py-3 rounded-[16px] border border-dashed border-rule-strong text-[13px] text-ink-secondary hover:text-oxford hover:border-oxford flex items-center justify-center gap-2 transition-colors"
                >
                  <Archive className="w-4 h-4" />
                  <span>
                    还有 {shellTotal} 项只有条目、明细待核验
                  </span>
                  <ChevronDown className="w-4 h-4" />
                </button>
              )}
              {total > 100 && (
                <nav aria-label="项目翻页" className="flex items-center justify-between gap-2 py-4 text-sm">
                  <button disabled={!offset} onClick={() => goTo(Math.max(0, offset - 100))}
                    className="px-3 py-2 text-oxford disabled:opacity-40">上一页</button>
                  <span>{offset + 1}–{offset + items.length} / {total}</span>
                  <button disabled={offset + items.length >= total} onClick={() => goTo(offset + 100)}
                    className="px-3 py-2 text-oxford disabled:opacity-40">下一页</button>
                </nav>
              )}
            </div>
          )}
        </div>

        {/* Right Sticky Quick-Look */}
        <div className="hidden lg:block lg:col-span-5 lg:sticky lg:top-[84px] mt-8 lg:mt-0">
          {selected ? (
            <div className="vellum-card overflow-hidden">
              <div className="px-6 py-5 bg-paper-light border-b border-rule">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] tracking-[0.1em] text-brass font-medium">
                    速览 · {selected.region}
                  </span>
                  <span className="text-[11px] text-ink-muted">
                    {selected.checkedAt ? `核验 ${selected.checkedAt}` : "核验日期待补"}
                  </span>
                </div>
                <div className="text-[13px] font-medium text-oxford">
                  {selected.schoolNameZh
                    ? `${selected.schoolNameZh} · ${selected.schoolNameEn}`
                    : selected.schoolNameEn}
                </div>
                <h2 className="font-display text-[25px] leading-snug text-ink mt-1">
                  {selected.name}
                </h2>
                {selected.nameZh && selected.nameZh !== selected.name && (
                  <p className="text-[13.5px] text-ink-muted mt-0.5">{selected.nameZh}</p>
                )}
              </div>

              {/* Bento Specs Sheet */}
              <div className="grid grid-cols-2 divide-x divide-y divide-rule border-b border-rule text-[13px]">
                <div className="p-4">
                  <FieldLabel>培养路径 / 学位</FieldLabel>
                  <div className="text-ink font-medium">{selected.route}</div>
                  <div className="text-[11.5px] text-ink-muted mt-0.5">
                    {selected.degreeType}
                  </div>
                </div>
                <div className="p-4">
                  <FieldLabel>{selected.tuitionWan === null ? "学费口径（总额待核）" : "估算学费（折算）"}</FieldLabel>
                  <div className="text-ink font-medium tabular-nums">
                    {selected.tuitionDisplay || "待核"}
                  </div>
                  <div className="text-[11.5px] text-ink-muted mt-0.5">
                    学制：{selected.durationText || "待核"}
                  </div>
                </div>
                <div className="p-4">
                  <FieldLabel>语言门槛快照</FieldLabel>
                  <div className="text-ink font-medium tabular-nums">
                    {selected.ieltsMin
                      ? `IELTS ${selected.ieltsMin}`
                      : selected.toeflMin
                        ? `TOEFL ${selected.toeflMin}`
                        : selected.teachingLanguage.includes("中文")
                          ? "中文授课为主"
                          : "待核"}
                  </div>
                  <div className="text-[11.5px] text-ink-muted mt-0.5 line-clamp-1">
                    {selected.englishSummary || "详见专页原文"}
                  </div>
                </div>
                <div className="p-4">
                  <FieldLabel>标化政策 & 截止状态</FieldLabel>
                  <div className="text-ink font-medium">{selected.testPolicy}</div>
                  <div className="text-[11.5px] text-ink-muted mt-0.5">
                    {selected.deadlineStatus}
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 space-y-3 text-[13px]">
                <div>
                  <FieldLabel>学历 / GPA 硬性条款摘录</FieldLabel>
                  <p className="text-ink-secondary leading-relaxed line-clamp-3">
                    {selected.gpaHardSummary || "官网未明确公布最低线，请打开专页核查。"}
                  </p>
                </div>
                {selected.deadlinesSummary && (
                  <div>
                    <FieldLabel>轮次 / 截点快照</FieldLabel>
                    <p className="text-ink-secondary leading-relaxed line-clamp-2">
                      {selected.deadlinesSummary}
                    </p>
                  </div>
                )}
              </div>

              {/* Action Dock */}
              <div className="px-6 py-4 bg-paper-light border-t border-rule flex flex-col gap-2.5">
                <Link
                  onNavigate={() => saveOrigin(selected.id)}
                  href={`/programs/${encodeURIComponent(selected.id)}?from=map#diagnosis`}
                  className="w-full h-10 bg-oxford text-paper-light rounded-full flex items-center justify-center gap-2 text-[13.5px] font-medium hover:bg-oxford-hover transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {hasSavedProfile ? "用我的档案分析匹配情况" : "分析匹配情况 / 填写背景"}
                  </span>
                </Link>
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    onNavigate={() => saveOrigin(selected.id)}
                    href={`/programs/${encodeURIComponent(selected.id)}?from=map`}
                    className="h-9 bg-paper-card border border-rule rounded-full flex items-center justify-center gap-1.5 text-[12.5px] text-ink hover:border-oxford hover:text-oxford transition-colors"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>完整档案</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </Link>
                  {selected.sourceUrl ? (
                    <a
                      href={extractSourceUrls(selected.sourceUrl)[0]}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 bg-paper-card border border-rule rounded-full flex items-center justify-center gap-1.5 text-[12.5px] text-ink-secondary hover:border-rule-strong hover:text-ink transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>访问官网原文</span>
                    </a>
                  ) : (
                    <button
                      onClick={() => toggleCompare(selected.id)}
                      className="h-9 bg-paper-card border border-rule rounded-full flex items-center justify-center gap-1.5 text-[12.5px] text-ink-secondary hover:border-oxford"
                    >
                      <Scale className="w-3.5 h-3.5" />
                      <span>{compareIds.includes(selected.id) ? "已在对比栏" : "加入对比"}</span>
                    </button>
                  )}
                </div>
                {selected.sourceUrl &&
                  extractSourceUrls(selected.sourceUrl).length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {extractSourceUrls(selected.sourceUrl)
                        .slice(1)
                        .map((url, idx) => (
                          <a
                            key={`${url}-${idx}`}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={url}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-rule bg-paper-card text-[11.5px] text-ink-secondary hover:border-oxford hover:text-oxford transition-colors"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>来源 {idx + 2}</span>
                          </a>
                        ))}
                    </div>
                  )}
              </div>
            </div>
          ) : (
            <div className="vellum-card p-10 text-center text-ink-muted text-[13px]">
              在左侧列表中点选任意项目，即可在此查看速览。
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import { simulateProfile, type Simulation, type PoolChange } from "@/lib/simulation";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ExternalLink,
  Scale,
  Sparkles,
  CheckCircle2,
  XCircle,
  HelpCircle,
  MinusCircle,
  SlidersHorizontal,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";
import { useApp } from "./AppContext";
import { EvidenceStamp } from "./EvidenceStamp";
import {
  createDemoLingnanProfile,
  toOutboundProfile,
} from "@/lib/client-profile";
import type {
  AlumniCase,
  AtomicRule,
  CanonicalProgram,
  DiagnosisReport,
  GateStatus,
  School,
  SourceRecord,
  StudentProfile,
} from "@/lib/types";
import { cn, extractSourceUrls } from "@/lib/utils";
import {
  aiBlockedMessage,
  isAIBlockedRequest,
  buildAIRequestBase,
  useModelSettings,
} from "@/lib/model-settings";

interface Props {
  program: CanonicalProgram;
  school: School | null;
  rules: AtomicRule[];
  programCases: AlumniCase[];
  schoolCases: AlumniCase[];
  sources: Record<string, SourceRecord>;
  aiStatus?: {
    available: boolean;
    displayName: string | null;
  };
}

const STATUS_BADGE: Record<
  GateStatus,
  { cls: string; icon: React.ReactNode }
> = {
  符合: {
    cls: "bg-status-passBg text-status-pass border-status-pass/25",
    icon: <CheckCircle2 className="w-3 h-3" />,
  },
  不符合: {
    cls: "bg-status-failBg text-status-fail border-status-fail/25",
    icon: <XCircle className="w-3 h-3" />,
  },
  待核: {
    cls: "bg-status-pendingBg text-status-pending border-status-pending/30",
    icon: <HelpCircle className="w-3 h-3" />,
  },
  不适用: {
    cls: "bg-status-naBg text-status-na border-rule-strong",
    icon: <MinusCircle className="w-3 h-3" />,
  },
};

/** The archive groups of the official record, named compactly when listing what is still missing. */
const ARCHIVE_GROUPS = [
  { code: "A", short: "项目身份" },
  { code: "B", short: "申请资格与硬门槛" },
  { code: "C", short: "选拔偏好" },
  { code: "D", short: "培养方案" },
  { code: "E", short: "就业去向" },
  { code: "F–G", short: "申请流程与费用" },
  { code: "H", short: "来源与可信度" },
];

export function ProgramDetailClient({
  program,
  school,
  rules,
  programCases,
  schoolCases,
  sources,
  aiStatus,
}: Props) {
  const { profile, setProfile, hasSavedProfile, compareIds, toggleCompare } =
    useApp();
  const [mapHref, setMapHref] = useState("/map");
  useEffect(() => {
    const fromMap = new URLSearchParams(window.location.search).get("from") === "map";
    setMapHref(fromMap ? "/map#map-row-" + encodeURIComponent(program.id) : "/map");
  }, [program.id]);
  const [tab, setTab] = useState<"official" | "cases" | "rules">("official");
  const [report, setReport] = useState<DiagnosisReport | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
  const { settings: modelSettings } = useModelSettings();

  // What-If Sandbox state (cloned from user profile when adjusted)
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [simIelts, setSimIelts] = useState<number>(
    profile.eligibility.ieltsOverall ?? 6.5
  );
  const [simGpa, setSimGpa] = useState<number>(
    profile.competitiveness.gpaScale === 4 || !profile.competitiveness.gpaScale
      ? profile.competitiveness.gpa ?? 3.6
      : 3.6
  );
  const [simHasTest, setSimHasTest] = useState<boolean>(
    Boolean(profile.eligibility.gmatScore || profile.eligibility.greScore)
  );
  const [simBudget, setSimBudget] = useState<number>(
    profile.preferences.budgetMaxWan ?? 50
  );

  const [edits, setEdits] = useState<Simulation>({});
  const [result, setResult] = useState<{ summary: string[]; changes: PoolChange[] } | null>(null);
  const requestId = useRef(0);
  const runDiagnosis = async (
    targetProfile: StudentProfile,
    useRemoteAI: boolean,
    summary?: string[]
  ) => {
    // Deep diagnosis ("运行深度诊断") follows the user's model choice:
    // rules mode stays deterministic, personal mode attaches the BYOK
    // config, and a blocked personal config surfaces a clear message (#63).
    const aiParams: ReturnType<typeof buildAIRequestBase> = useRemoteAI
      ? buildAIRequestBase()
      : { useRemoteAI: false };
    if (isAIBlockedRequest(aiParams)) {
      setDiagError(aiBlockedMessage(aiParams.blocked));
      return;
    }
    setDiagError(null);
    const id = ++requestId.current;
    setDiagError(null);
    setDiagLoading(true);
    try {
      const res = await fetch("/api/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          programId: program.id,
          profile: targetProfile,
          baseline: summary ? profile : undefined,
          ...aiParams,
        }),
      });
      if (res.ok) {
        const d: DiagnosisReport & { changes?: PoolChange[] } = await res.json();
        if (id !== requestId.current) return;
        setResult(summary ? { summary, changes: d.changes ?? [] } : null);
        setReport(d);
      }
    } finally {
      if (id === requestId.current) setDiagLoading(false);
    }
  };

  useEffect(() => {
    const id = ++requestId.current;
    setResult(null);
    setEdits({});
    setDiagLoading(false);
    setSimIelts(profile.eligibility.ieltsOverall ?? 6.5);
    setSimGpa(profile.competitiveness.gpaScale === 4 ? profile.competitiveness.gpa ?? 3.6 : 3.6);
    setSimHasTest(Boolean(profile.eligibility.greScore || profile.eligibility.gmatScore));
    setSimBudget(profile.preferences.budgetMaxWan ?? 50);
    const ctrl = new AbortController();
    fetch("/api/diagnose", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        programId: program.id,
        profile: toOutboundProfile(profile),
        useRemoteAI: false,
      }),
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: DiagnosisReport | null) => {
        if (d && requestId.current === id) setReport(d);
      })
      .catch(() => {
        // aborted on unmount/strict-mode remount
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [program.id, profile]);

  const applySandbox = () => {
    const sim = simulateProfile(profile, edits);
    void runDiagnosis(sim.profile, false, sim.summary);
  };

  const inCompare = compareIds.includes(program.id);
  const allCases = [...programCases, ...schoolCases];

  // Only print what upstream has actually collected; everything else is summed up in one line on top.
  const isPending = (v: string) =>
    !v.trim() || /^(待核|待核验|官网未公开|未知|不适用|尚未公布)/.test(v.trim());
  const keep = (pairs: [string, string][]) =>
    pairs.filter(([, v]) => !isPending(v)).map(([k, v]) => (k ? `${k}：${v}` : v));
  const showPrereqs =
    program.admissions.prerequisites.trim() !== program.admissions.majorRestriction.trim()
      ? program.admissions.prerequisites
      : "";
  const hasOutcomes =
    program.outcomes.summary || program.outcomes.industries || program.outcomes.employers;
  const archive = [
    {
      code: "A",
      label: "项目身份与方向",
      lines: keep([
        [
          "",
          program.degreeType === program.cultivationType
            ? program.degreeType
            : `${program.degreeType} · ${program.cultivationType}`,
        ],
        ["学科", program.disciplineRaw || program.discipline],
        ["细分方向", program.tracks.length ? program.tracks.join(" / ") : ""],
      ]),
    },
    {
      code: "B",
      label: "申请资格与硬门槛",
      lines: keep([
        ["学历/GPA", program.admissions.gpaHard],
        [(program.hasApacDetails && !program.admissions.ieltsMin && !program.admissions.toeflMin) ? "语言参考（不作硬筛）" : "语言", program.admissions.english],
        ["标化", program.admissions.standardizedTests],
        ["专业限制", program.admissions.majorRestriction],
        ["先修课程", showPrereqs],
      ]),
    },
    {
      code: "C",
      label: "选拔偏好与竞争参考",
      lines: keep([
        ["竞争GPA参考（非硬线）", program.admissions.gpaCompetitive],
        ["实习/工作要求", program.admissions.internship],
        ["科研/论文", program.admissions.research],
        ["班级画像", program.curriculum.classProfile],
      ]),
    },
    {
      code: "D",
      label: "培养方案与课程强度",
      lines: keep([
        ["", program.curriculum.overview],
        ["实践/选拔", program.curriculum.practicum],
      ]),
    },
    {
      code: "E",
      label: "就业去向与报告口径",
      lines: hasOutcomes
        ? keep([
            ["口径", program.outcomes.evidenceType],
            ["行业", program.outcomes.industries],
            ["雇主", program.outcomes.employers],
            ["薪资", program.outcomes.salary],
            ["", program.outcomes.summary],
          ])
        : [],
    },
    {
      code: "F–G",
      label: "申请流程、轮次与费用",
      lines: keep([
        ["入学季", program.intake],
        ["轮次/截点", program.admissions.deadlines],
        ["推荐信", program.admissions.recommendations],
        ["材料", program.admissions.materials],
        ["费用详情", program.tuitionRaw],
      ]),
    },
    {
      code: "H",
      label: "来源与可信度",
      lines: keep([
        ["核验状态", program.verificationStatus],
        ["最近查阅日", program.provenance.checkedAt],
        [
          "",
          `关联信源：${program.provenance.sourceIds.length} 条来源｜原子规则：${rules.length} 条｜本项目案例：${programCases.length} 条`,
        ],
        ["风险与核验提醒", program.riskNotes],
      ]),
    },
  ].filter((g) => g.lines.length > 0);
  const collected = new Set(archive.map((g) => g.code));
  const missingGroups = ARCHIVE_GROUPS.filter((g) => !collected.has(g.code));

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 pb-24">
      {/* Top breadcrumb */}
      <div className="pt-6 pb-4 flex flex-wrap items-center justify-between gap-3">
        <Link
          href={mapHref}
          className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted hover:text-oxford transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>返回项目地图</span>
        </Link>
        <div className="flex items-center gap-2">
          <button
            onClick={() => toggleCompare(program.id)}
            className={cn(
              "h-8 px-3 rounded-full border text-[12px] flex items-center gap-1.5 transition-colors",
              inCompare
                ? "bg-oxford text-paper-light border-oxford"
                : "bg-paper-card border-rule text-ink-secondary hover:border-oxford"
            )}
          >
            <Scale className="w-3.5 h-3.5" />
            <span>{inCompare ? "已加入对比" : "加入对比"}</span>
          </button>
          {program.provenance.sourceUrl && (
            <a
              href={extractSourceUrls(program.provenance.sourceUrl)[0]}
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-3 rounded-full border border-rule bg-paper-card text-[12px] text-ink-secondary hover:border-oxford hover:text-oxford flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>官方原页</span>
            </a>
          )}
          {program.provenance.sourceUrl &&
            extractSourceUrls(program.provenance.sourceUrl)
              .slice(1)
              .map((url, idx) => (
                <a
                  key={`${url}-${idx}`}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={url}
                  className="h-8 px-3 rounded-full border border-rule bg-paper-card text-[12px] text-ink-secondary hover:border-oxford hover:text-oxford flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>来源 {idx + 2}</span>
                </a>
              ))}
        </div>
      </div>

      {program.provenance.sourceIds.length > 0 && (
        <details className="my-3 text-sm">
          <summary className="cursor-pointer">查看全部项目来源（{program.provenance.sourceIds.length}）</summary>
          {program.provenance.sourceIds.map((id, index) => {
            const source = sources[id];
            return source && <a key={id} className="block break-all underline py-1"
              href={source.url} target="_blank" rel="noopener noreferrer">来源 {index + 1} · {source.title} · {source.url}</a>;
          })}
        </details>
      )}

      {/* Monograph Double-Rule Title Header */}
      <header className="pt-2 pb-7">
        <div className="double-rule mb-6" />
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-[820px]">
            <div className="flex flex-wrap items-center gap-2 text-[12px] tracking-[0.06em] text-ink-muted mb-2">
              <span className="text-oxford font-medium">
                {program.region} · {program.country}
              </span>
              <span>/</span>
              <span>{program.route}</span>
              <span>/</span>
              <span>{program.verificationStatus}</span>
              {program.provenance.checkedAt && (
                <>
                  <span>/</span>
                  <span>核验 {program.provenance.checkedAt}</span>
                </>
              )}
            </div>
            <div className="text-[15px] text-ink-secondary font-medium">
              {program.schoolNameZh
                ? `${program.schoolNameZh} · ${program.schoolNameEn}`
                : program.schoolNameEn}
              {program.unit && (
                <span className="text-ink-muted font-normal">
                  {" "}
                  — {program.unit}
                </span>
              )}
            </div>
            <h1 className="font-display text-[32px] sm:text-[40px] leading-[1.15] text-ink mt-1.5">
              {program.name}
            </h1>
            {program.nameZh && program.nameZh !== program.name && (
              <p className="text-[16px] text-ink-muted mt-1">{program.nameZh}</p>
            )}
          </div>

          <div className="flex flex-col items-start sm:items-end gap-2">
            <span
              className={cn(
                "px-3 py-1 text-[12px] border rounded-full",
                program.deadlineStatus === "已截止"
                  ? "bg-status-failBg text-status-fail border-status-fail/25"
                  : "bg-oxford-soft text-oxford border-oxford-border"
              )}
            >
              申请状态：{program.deadlineStatus}
            </span>
            {school?.rankings.qs2027 && school.rankings.qs2027 !== "待核" && (
              <span className="text-[12px] text-ink-muted">
                QS 2027：{school.rankings.qs2027}
              </span>
            )}
            <EvidenceStamp
              kind={program.verificationStatus === "已核验" ? "官网" : "待核"}
              title={`${program.name} · 项目来源`}
              excerpt={program.admissions.evidenceExcerpt}
              sourceIds={program.provenance.sourceIds}
              sourcesMap={sources}
            />
          </div>
        </div>

        {/* Key Specs Strip */}
        <div className="mt-7 grid grid-cols-2 sm:grid-cols-4 border border-rule divide-x divide-rule bg-paper-light/70 rounded-[20px] overflow-hidden">
          <Spec label="培养学制" value={program.durationText || "待核"} />
          <Spec label="估算学费" value={program.tuition.display || "待核"} sub={program.tuition.note} />
          <Spec label="标化政策" value={program.admissions.testPolicy} />
          <Spec label="授课语言" value={program.teachingLanguage || "待核"} />
        </div>
      </header>

      {program.routeRequirements?.length ? (
        <section className="space-y-2">
          <h2 className="font-semibold">分路径申请要求</h2>
          <p className="text-sm text-ink-muted">仅核对所选路径及对应方向。下列条件不用于项目通用筛选。</p>
          {program.routeRequirements.map(({ label, lines }, index) => (
            <details key={index} className="rounded-xl border border-rule p-4">
              <summary className="cursor-pointer font-medium">{label}</summary>
              <ul className="mt-3 space-y-2 text-sm break-words">
                {lines.length ? lines.map(line => <li key={line}>{line}</li>) : <li>具体要求待核</li>}
              </ul>
            </details>
          ))}
        </section>
      ) : null}

      {/* Physically Separated Information Tabs */}
      <div className="flex items-center gap-1 p-1 w-fit max-w-full overflow-x-auto bg-paper-well/70 border border-rule rounded-full">
        {[
          { id: "official", label: "官方档案（A–H）" },
          { id: "cases", label: `项目案例（${programCases.length}）与参考` },
          { id: "rules", label: `原子规则 & 岭院视角（${rules.length}）` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as typeof tab)}
            className={cn(
              "px-4 py-1.5 text-[13.5px] whitespace-nowrap rounded-full transition-colors",
              tab === t.id
                ? "bg-paper-card text-oxford font-medium shadow-paper"
                : "text-ink-muted hover:text-ink"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="py-7 border-b border-rule">
        {tab === "official" && (
          <div className="space-y-4">
            {missingGroups.length > 0 && (
              <div className="px-4 py-3 rounded-2xl bg-brass-soft/60 border border-brass-border/60 text-[13px] leading-relaxed text-ink-secondary">
                <span className="font-medium text-brass">
                  {program.routeRequirements?.length ? "以下栏目未列通用条件，请同时查看分路径要求" : "以下栏目资料待补"}：
                </span>
                {missingGroups.map((g) => `${g.code} ${g.short}`).join(" · ")}
                <span className="text-ink-muted">
                  。已采集内容按来源展示，待核条款请以当届项目说明为准。
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5 text-[13px]">
              {archive.map((g) => (
                <ArchiveRow
                  key={g.code}
                  code={g.code}
                  label={g.label}
                  lines={g.lines}
                  sourceIds={program.provenance.sourceIds}
                  sources={sources}
                />
              ))}
              {program.events.length > 0 && (
                <div className="md:col-span-2 p-4 bg-paper-light border border-rule rounded-2xl">
                  <div className="text-[11.5px] tracking-[0.08em] text-brass mb-2">
                    已提取关键时间节点
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {program.events.map((evt, idx) => (
                      <div
                        key={idx}
                        className="px-3.5 py-1.5 bg-paper-card border border-rule rounded-full text-[12px]"
                      >
                        <span className="text-ink font-medium">{evt.label}</span>
                        <span className="text-oxford ml-2 tabular-nums">
                          {evt.date} {evt.time}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "cases" && (
          <div>
            <div className="mb-4 p-3.5 bg-status-passBg/70 border border-status-pass/20 rounded-2xl text-[12.5px] text-status-pass">
              本项目案例包括公开自报和机构披露，不代表校方确认。候选关联、交换和跨校资料仅供参考，不计入项目案例。
            </div>
            {allCases.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-ink-muted border border-dashed border-rule-strong rounded-2xl">
                该项目暂未收录去标识化 BG 案例或访谈记录。
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {allCases.map((c) => (
                  <div
                    key={c.id}
                    className="vellum-card p-5 rounded-2xl space-y-2 text-[12.5px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-status-pass px-1.5 py-0.5 bg-status-passBg border border-status-pass/20 rounded-full">
                        {c.thirdParty && "第三方来源 · 非校方确认 · "}{c.isProgramCase ? "本项目案例" : "仅供参考 · 不计入案例"} · {c.evidenceType} · {c.relationshipType || "公开记录"}
                      </span>
                      <EvidenceStamp
                        kind={c.isProgramCase ? "BG案例" : "待核"}
                        title={(c.thirdParty ? "第三方来源 · " : "") + (c.resultStatus || "去标识案例")}
                        excerpt={c.summary}
                        sourceIds={c.sourceIds}
                        sourcesMap={sources}
                      />
                    </div>
                    <p className="text-ink leading-relaxed whitespace-pre-line">
                      {c.verificationStatus} · {c.resultStatus}<br />{c.summary}
                    </p>
                    <div className="pt-2 border-t border-rule text-[11.5px] text-ink-muted grid grid-cols-2 gap-1.5">
                      <span>背景：{c.undergraduateBackground || "待核"}</span>
                      <span>成绩：{c.academicScore || "待核"}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "rules" && (
          <div className="space-y-6">
            {program.lingnan && (
              <div className="p-5 bg-brass-soft/60 border border-brass-border rounded-2xl">
                <div className="text-[11.5px] tracking-[0.06em] text-brass mb-1.5">
                  岭院历史与校级记录仅供参考，不代表当届录取优势，不参与推荐加分
                </div>
                <div className="text-[13.5px] text-ink leading-relaxed space-y-1.5">
                  <p>证据状态：{program.lingnan.evidenceStatus || "待核"}</p>
                  {program.lingnan.relationship && (
                    <p>关系：{program.lingnan.relationship}</p>
                  )}
                  {program.lingnan.caseSummary && (
                    <p>案例摘要：{program.lingnan.caseSummary}</p>
                  )}
                  {program.lingnan.fitAnalysis && (
                    <p>适配分析：{program.lingnan.fitAnalysis}</p>
                  )}
                </div>
              </div>
            )}
            {rules.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-ink-muted border border-dashed border-rule-strong rounded-2xl">
                该项目暂未拆分为独立原子规则（当前主要以官方文字档案参与核对；欧洲区项目已附带 885 条原子规则）。
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="border-b-2 border-ink font-mono text-[10.5px] text-ink-muted">
                      <th className="py-2 pr-3">类别</th>
                      <th className="py-2 px-3">条款名称</th>
                      <th className="py-2 px-3">要求详情</th>
                      <th className="py-2 px-3">判定级别</th>
                      <th className="py-2 pl-3 text-right">证据</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {rules.map((r) => (
                      <tr key={r.id} className="hover:bg-paper-light">
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-ink-muted">
                          {r.category}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-ink">
                          {r.title}
                        </td>
                        <td className="py-2.5 px-3 text-ink-secondary leading-relaxed">
                          {r.detail}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">
                          {r.requirementLevel}
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <EvidenceStamp
                            kind="规则"
                            title={`${r.category} · ${r.title}`}
                            excerpt={r.detail}
                            sourceIds={r.sourceIds}
                            sourcesMap={sources}
                            note={r.applicability ? `适用范围：${r.applicability}` : undefined}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ──────────────────────────────────────────────── */}
      {/* SIX-SECTION MATCH DIAGNOSIS + WHAT-IF SANDBOX    */}
      {/* ──────────────────────────────────────────────── */}
      <section id="diagnosis" className="pt-10 scroll-mt-16">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <div className="text-[11.5px] tracking-[0.06em] text-oxford mb-1 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Structured Decision Diagnosis · 6-Section Report</span>
            </div>
            <h2 className="font-display text-[30px] text-ink leading-tight">
              匹配诊断报告
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!hasSavedProfile && (
              <button
                onClick={() => setProfile(createDemoLingnanProfile())}
                className="h-9 px-3.5 rounded-full border border-brass-border bg-brass-soft text-brass text-[12px] hover:border-brass"
              >
                载入岭院示例档案
              </button>
            )}
            <button
              onClick={() => setSandboxOpen(!sandboxOpen)}
              className={cn(
                "h-9 px-3.5 rounded-full border text-[12.5px] flex items-center gap-1.5 transition-colors",
                sandboxOpen
                  ? "bg-ink text-paper-light border-ink"
                  : "bg-paper-card border-rule-strong text-ink hover:border-ink"
              )}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>What-If 背景沙盒</span>
            </button>
            <span
              className="text-[11.5px] text-ink-faint"
              title={
                aiStatus?.available
                  ? `默认模型：${aiStatus.displayName ?? "已配置"}`
                  : "未配置默认模型，将返回规则决策与模板解释"
              }
            >
              {modelSettings.mode === "rules"
                ? "当前模式：仅使用规则匹配"
                : modelSettings.mode === "personal"
                  ? `当前模式：个人模型 ${modelSettings.model}`
                  : aiStatus?.available && aiStatus.displayName
                    ? `默认模型：${aiStatus.displayName}`
                    : "未配置默认模型 · 规则/模板模式"}
            </span>
            {diagError && (
              <span className="text-[11.5px] text-status-fail">{diagError}</span>
            )}
            <button
              onClick={() => runDiagnosis(profile, true)}
              disabled={diagLoading}
              className="h-9 px-4 rounded-full bg-oxford text-paper-light text-[12.5px] font-medium hover:bg-oxford-hover disabled:opacity-50 flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{diagLoading ? "诊断中..." : "运行深度诊断"}</span>
            </button>
          </div>
        </div>

        {/* Braun-style What-If Sandbox */}
        {sandboxOpen && (
          <div className="mb-7 p-6 vellum-card rounded-2xl border-l-[3px] border-l-brass">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <div className="text-[11px] tracking-[0.06em] text-brass">
                  Counterfactual Simulator · 不会改动你的真实档案
                </div>
                <div className="text-[13.5px] text-ink font-medium mt-0.5">
                  仅修改拨动过的项目，点“重算”查看变化。未填写的单项保持未知。
                </div>
              </div>
              <button
                onClick={() => {
                  setSimIelts(profile.eligibility.ieltsOverall ?? 6.5);
                  setSimGpa(
                    profile.competitiveness.gpaScale === 4 ||
                      !profile.competitiveness.gpaScale
                      ? profile.competitiveness.gpa ?? 3.6
                      : 3.6
                  );
                  setSimHasTest(
                    Boolean(
                      profile.eligibility.gmatScore ||
                        profile.eligibility.greScore
                    )
                  );
                  setSimBudget(profile.preferences.budgetMaxWan ?? 50);
                  setEdits({});
                  runDiagnosis(profile, false);
                }}
                className="text-[12px] text-ink-muted hover:text-oxford flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                <span>还原真实档案</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div>
                <div className="flex justify-between text-[12px] mb-2">
                  <span className="text-ink-secondary">模拟雅思总分</span>
                  <span className="font-mono text-oxford font-medium tabular-nums">
                    {simIelts.toFixed(1)}
                  </span>
                </div>
                <input
                  type="range"
                  min={5.5}
                  max={8.5}
                  step={0.5}
                  value={simIelts}
                  onChange={(e) => { const value = Number(e.target.value); setSimIelts(value); setEdits(old => ({ ...old, ielts: value })); }}
                  className="braun-slider w-full"
                />
              </div>
              <div>
                <div className="flex justify-between text-[12px] mb-2">
                  <span className="text-ink-secondary">模拟 GPA（4.0 制）</span>
                  <span className="font-mono text-oxford font-medium tabular-nums">
                    {simGpa.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={2.8}
                  max={4.0}
                  step={0.05}
                  value={simGpa}
                  onChange={(e) => { const value = Number(e.target.value); setSimGpa(value); setEdits(old => ({ ...old, gpa: value })); }}
                  className="braun-slider w-full"
                />
              </div>
              <div>
                <div className="flex justify-between text-[12px] mb-2">
                  <span className="text-ink-secondary">模拟学费预算上限</span>
                  <span className="font-mono text-oxford font-medium tabular-nums">
                    ¥{simBudget}万
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={simBudget}
                  onChange={(e) => { const value = Number(e.target.value); setSimBudget(value); setEdits(old => ({ ...old, budget: value })); }}
                  className="braun-slider w-full"
                />
              </div>
              <div className="flex items-end justify-between gap-2">
                <label className="flex items-center gap-2 text-[12.5px] text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simHasTest}
                    onChange={(e) => { const value = e.target.checked; setSimHasTest(value); setEdits(old => ({ ...old, gre: value })); }}
                    className="accent-oxford w-4 h-4"
                  />
                  <span>假设已出 GRE 325</span>
                </label>
                <button
                  disabled={diagLoading || Object.keys(edits).length === 0}
                  onClick={applySandbox}
                  className="h-8 px-3.5 bg-brass text-paper-light rounded-2xl text-[12px] font-medium hover:opacity-90"
                >
                  重算
                </button>
              </div>
            </div>
          </div>
        )}

        {result && (
          <section aria-live="polite" className="mb-5 text-sm space-y-2">
            <strong>模拟结果 · 未写入档案</strong>
            <p>{result.summary.join("，")}</p>
            <details>
              <summary className="cursor-pointer">在有效项目中，按无明确不符的硬门槛统计，新增 {result.changes.filter(c => c.direction === "新增").length} 项，移出 {result.changes.filter(c => c.direction === "移出").length} 项。待核项仍需确认。</summary>
              <ul>{result.changes.map((c, i) => <li key={i}>{c.direction} · {c.name} · {c.reason}</li>)}</ul>
            </details>
          </section>
        )}
        {report && (
          <div className="space-y-8">
            {/* Summary Banner */}
            <div className="vellum-card p-6 rounded-2xl flex flex-wrap items-center justify-between gap-6">
              <div className="max-w-[700px]">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span
                    className={cn(
                      "px-2.5 py-0.5 font-mono text-[11px] border rounded-full",
                      report.eligibility.status === "符合"
                        ? "bg-status-passBg text-status-pass border-status-pass/25"
                        : report.eligibility.status === "不符合"
                          ? "bg-status-failBg text-status-fail border-status-fail/25"
                          : "bg-status-pendingBg text-status-pending border-status-pending/30"
                    )}
                  >
                    申请资格 {report.eligibility.status}
                  </span>
                  <span
                    className={cn(
                      "px-2.5 py-0.5 font-mono text-[11px] border rounded-full",
                      report.competitiveness === "冲刺"
                        ? "bg-vermilion-soft text-vermilion border-vermilion-border"
                        : report.competitiveness === "匹配"
                          ? "bg-oxford-soft text-oxford border-oxford-border"
                          : "bg-sage-soft text-sage border-sage/25"
                    )}
                  >
                    背景竞争力 {report.competitiveness}
                  </span>
                  <span className="font-mono text-[10.5px] text-ink-faint">
                    规则引擎：deterministic · 决策层：{report.providerUsed.systemOne} · 解释层：{report.providerUsed.explainer}
                  </span>
                </div>
                <p className="font-display text-[20px] text-ink leading-snug">
                  {report.summaryReason}
                </p>
                {(report.eligibility.unmet.length > 0 ||
                  report.eligibility.pending.length > 0) && (
                  <div className="mt-2 text-[12.5px] text-ink-secondary space-y-0.5">
                    {report.eligibility.unmet.length > 0 && (
                      <div className="text-status-fail">
                        未满足：{report.eligibility.unmet.join("、")}
                      </div>
                    )}
                    {report.eligibility.pending.length > 0 && (
                      <div className="text-status-pending">
                        待核验：{report.eligibility.pending.join("、")}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-5 font-mono text-center shrink-0">
                <div>
                  <div className="text-[22px] text-oxford font-medium tabular-nums">
                    {Math.round(report.signals.eligibilityCertainty * 100)}
                  </div>
                  <div className="text-[10px] text-ink-muted">资格确定度</div>
                </div>
                <div>
                  <div className="text-[22px] text-ink font-medium tabular-nums">
                    {Math.round(report.signals.experienceFit * 100)}
                  </div>
                  <div className="text-[10px] text-ink-muted">经历相关度</div>
                </div>
                <div>
                  <div className="text-[22px] text-brass font-medium tabular-nums">
                    {Math.round(report.signals.evidenceCompleteness * 100)}
                  </div>
                  <div className="text-[10px] text-ink-muted">证据完整度</div>
                </div>
              </div>
            </div>

            {/* Section 1: 硬性要求 */}
            <div>
              <SectionTitle num="01" title="硬性要求核对" sub="HARD REQUIREMENTS · 截止状态单列于顶部" />
              <div className="overflow-x-auto border-t border-b border-rule">
                <table className="w-full min-w-[700px] text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="border-b border-rule bg-paper-light font-mono text-[10.5px] text-ink-muted">
                      <th className="py-2.5 px-3">核对维度</th>
                      <th className="py-2.5 px-3">你的事实</th>
                      <th className="py-2.5 px-3">项目依据 / 替代条件</th>
                      <th className="py-2.5 px-3 w-[90px]">结论</th>
                      <th className="py-2.5 px-3 w-[75px] text-right">印章</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {report.hardRequirements.map((g) => {
                      const badge = STATUS_BADGE[g.status];
                      return (
                        <tr key={g.id} className="hover:bg-paper-light/60">
                          <td className="py-3 px-3 font-medium text-ink align-top">
                            {g.label}
                          </td>
                          <td className="py-3 px-3 text-ink-secondary align-top">
                            {g.studentFact}
                          </td>
                          <td className="py-3 px-3 text-ink-secondary leading-relaxed align-top">
                            <div>{g.projectBasis}</div>
                            {g.alternativeNote && (
                              <div className="text-[11.5px] text-oxford mt-1">
                                {g.alternativeNote}
                              </div>
                            )}
                            {g.nextStep && (
                              <div className="text-[11.5px] text-brass mt-1">
                                下一步：{g.nextStep}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 align-top">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-mono text-[10.5px]",
                                badge.cls
                              )}
                            >
                              {badge.icon}
                              {g.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right align-top">
                            <EvidenceStamp
                              kind={g.evidenceKind}
                              title={g.label}
                              excerpt={g.projectBasis}
                              sourceIds={g.sourceIds}
                              sourcesMap={sources}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Section 2 & 4: 突出竞争力 & 可选提升 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <SectionTitle num="02" title="突出竞争力" sub="STRENGTHS" />
                <div className="space-y-3">
                  {report.strengths.map((s, idx) => (
                    <div key={idx} className="vellum-card p-4 rounded-2xl text-[13px]">
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <span className="font-medium text-ink">{s.title}</span>
                        <EvidenceStamp
                          kind={s.evidenceKind}
                          title={s.title}
                          excerpt={`${s.studentFact}\n\n项目依据：${s.projectBasis}`}
                          sourceIds={s.sourceIds}
                          sourcesMap={sources}
                        />
                      </div>
                      <p className="text-ink-secondary leading-relaxed">{s.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <SectionTitle num="04" title="可选提升" sub="OPTIONAL UPGRADES · 非硬门槛" />
                <div className="space-y-3">
                  {report.optionalUpgrades.map((u, idx) => (
                    <div key={idx} className="vellum-card p-4 rounded-2xl text-[13px]">
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <span className="font-medium text-ink">{u.title}</span>
                        <EvidenceStamp
                          kind={u.evidenceKind}
                          title={u.title}
                          excerpt={u.projectBasis}
                          sourceIds={u.sourceIds}
                          sourcesMap={sources}
                        />
                      </div>
                      <p className="text-ink-secondary leading-relaxed">{u.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Section 3: 必须补足 */}
            <div>
              <SectionTitle num="03" title="必须补足" sub="MUST IMPROVE · 不可改变限制已另列" />
              {report.mustImprove.length === 0 && report.immutableLimits.length === 0 ? (
                <div className="p-4 bg-status-passBg/60 border border-status-pass/20 rounded-2xl text-[13px] text-status-pass">
                  当前已填条件中暂无明确可补缺口；请留意下方「待确认」清单中的缺失信息。
                </div>
              ) : (
                <div className="space-y-2.5">
                  {report.mustImprove.map((m) => (
                    <div
                      key={m.id}
                      className="p-4 bg-status-failBg/60 border border-status-fail/20 rounded-2xl text-[13px]"
                    >
                      <div className="font-medium text-status-fail">{m.label}</div>
                      <div className="text-ink-secondary mt-1">
                        当前：{m.studentFact} ｜ 要求：{m.projectBasis}
                      </div>
                      {m.nextStep && (
                        <div className="text-ink mt-1 font-medium">
                          建议动作：{m.nextStep}
                        </div>
                      )}
                    </div>
                  ))}
                  {report.immutableLimits.map((m) => (
                    <div
                      key={m.id}
                      className="p-4 bg-paper-well border border-rule-strong rounded-2xl text-[13px]"
                    >
                      <span className="font-mono text-[10px] text-ink-muted mr-2">
                        [不可改变限制]
                      </span>
                      <span className="font-medium text-ink">{m.label}</span>
                      <p className="text-ink-secondary mt-1">{m.nextStep || m.projectBasis}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section 5: 个人目标适配 */}
            <div>
              <SectionTitle num="05" title="个人目标适配" sub="GOAL FIT · 未填偏好时不代为推断" />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {report.goalFit.dimensions.map((d) => (
                  <div key={d.label} className="vellum-card p-4 rounded-2xl text-[12.5px]">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono text-[10.5px] text-ink-muted">
                        {d.label}
                      </span>
                      <span
                        className={cn(
                          "font-mono text-[10px] px-1.5 py-0.5 rounded-full",
                          d.status === "契合"
                            ? "bg-status-passBg text-status-pass"
                            : d.status === "冲突"
                              ? "bg-status-failBg text-status-fail"
                              : "bg-paper-well text-ink-secondary"
                        )}
                      >
                        {d.status}
                      </span>
                    </div>
                    <p className="text-ink-secondary leading-relaxed">{d.detail}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Section 6: 待确认（双列严格分离） */}
            <div>
              <SectionTitle num="06" title="待确认事项" sub="PENDING · 分开列出学生与项目两侧缺口，不把未知算短板" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-5 bg-paper-card border border-dashed border-rule-strong rounded-2xl">
                  <div className="text-[11.5px] tracking-[0.06em] text-oxford mb-2">
                    你需补填的信息（{report.pendingItems.studentMissing.length}）
                  </div>
                  {report.pendingItems.studentMissing.length === 0 ? (
                    <p className="text-[12.5px] text-ink-muted">关键学生字段均已提供。</p>
                  ) : (
                    <ul className="space-y-1.5 text-[13px] text-ink-secondary list-disc pl-4">
                      {report.pendingItems.studentMissing.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  )}
                  <Link
                    href="/profile"
                    className="inline-block mt-3 text-[12px] text-oxford hover:underline"
                  >
                    前往档案补充 →
                  </Link>
                </div>
                <div className="p-5 bg-paper-card border border-dashed border-brass-border rounded-2xl">
                  <div className="text-[11.5px] tracking-[0.06em] text-brass mb-2">
                    项目侧仍缺的证据（{report.pendingItems.programMissing.length}）
                  </div>
                  {report.pendingItems.programMissing.length === 0 ? (
                    <p className="text-[12.5px] text-ink-muted">核心官方字段已齐备。</p>
                  ) : (
                    <ul className="space-y-1.5 text-[13px] text-ink-secondary list-disc pl-4">
                      {report.pendingItems.programMissing.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function Spec({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="p-4">
      <div className="text-[11px] tracking-[0.06em] text-ink-faint mb-1">
        {label}
      </div>
      <div className="text-[14px] font-medium text-ink tabular-nums">{value}</div>
      {sub && <div className="text-[11px] text-ink-muted mt-0.5 line-clamp-1">{sub}</div>}
    </div>
  );
}

function ArchiveRow({
  code,
  label,
  lines,
  sourceIds,
  sources,
}: {
  code: string;
  label: string;
  /** Only the lines upstream has actually collected. */
  lines: string[];
  sourceIds: string[];
  sources: Record<string, SourceRecord>;
}) {
  const content = lines.join("\n");
  return (
    <div className="p-5 bg-paper-card/80 border border-rule rounded-[18px]">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] px-2 py-0.5 bg-paper-well border border-rule rounded-full text-oxford font-medium">
            {code}
          </span>
          <span className="font-display text-[18px] text-ink">{label}</span>
        </div>
        <EvidenceStamp
          kind="官网"
          title={`${code} · ${label}`}
          excerpt={content}
          sourceIds={sourceIds}
          sourcesMap={sources}
        />
      </div>
      <p className="text-ink-secondary leading-[1.75] whitespace-pre-line">{content}</p>
    </div>
  );
}

function SectionTitle({ num, title, sub }: { num: string; title: string; sub: string }) {
  return (
    <div className="flex items-baseline gap-3 mb-3">
      <span className="font-mono text-[12px] text-brass">{num}</span>
      <h3 className="font-display text-[22px] text-ink">{title}</h3>
      <span className="text-[10.5px] tracking-[0.08em] text-ink-faint hidden sm:inline">
        {sub}
      </span>
    </div>
  );
}

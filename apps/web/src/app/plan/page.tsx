"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Loader2,
  RotateCcw,
  Scale,
  Search,
} from "lucide-react";
import { useApp } from "@/components/AppContext";
import { DISCIPLINES } from "@/lib/config";
import {
  buildPlanProfile,
  buildPlanTodos,
  DEFAULT_PLAN_FORM,
  filterRecommendations,
  gpaMaxForScale,
  validatePlanFormScores,
  type PlanForm,
  type PlanLanguage,
  type PlanTodo,
} from "@/lib/plan";
import type {
  CanonicalProgram,
  DiagnosisReport,
  DiscoverResultItem,
  StudentProfile,
} from "@/lib/types";
import { cn } from "@/lib/utils";

interface DiscoverPayload {
  active: DiscoverResultItem[];
  tierCounts?: Record<string, number>;
  totalEvaluated?: number;
}

type Step = 1 | 2 | 3 | 4;

const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: "填写背景" },
  { n: 2, label: "个人推荐" },
  { n: 3, label: "并排对比" },
  { n: 4, label: "行动清单" },
];

const TIER_STYLES: Record<DiscoverResultItem["tier"], string> = {
  高度适配: "bg-status-passBg text-status-pass border-status-pass/25",
  值得争取: "bg-oxford-soft text-oxford border-oxford-border",
  需补硬项: "bg-status-failBg text-status-fail border-status-fail/25",
  资料待核: "bg-status-pendingBg text-status-pending border-status-pending/30",
};

const inputCls =
  "w-full h-10 px-3 rounded-[4px] border border-rule bg-paper-card text-[13.5px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-oxford";

export default function PlanPage() {
  const {
    profile,
    setProfile,
    hasSavedProfile,
    compareIds,
    toggleCompare,
    setCompareOpen,
  } = useApp();
  const prefilledRef = useRef(false);

  const [step, setStep] = useState<Step>(1);
  const [form, setForm] = useState<PlanForm>(DEFAULT_PLAN_FORM);
  const [savedForm, setSavedForm] = useState<PlanForm>(DEFAULT_PLAN_FORM);
  const [result, setResult] = useState<DiscoverPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [details, setDetails] = useState<Record<string, CanonicalProgram>>({});
  const [reports, setReports] = useState<Record<string, DiagnosisReport>>({});
  const [failedDiagIds, setFailedDiagIds] = useState<string[]>([]);
  const [generatedProfile, setGeneratedProfile] = useState<StudentProfile | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [checkedTodos, setCheckedTodos] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (prefilledRef.current || !hasSavedProfile) return;
    prefilledRef.current = true;
    const gpa = profile.competitiveness.gpa;
    const scale = profile.competitiveness.gpaScale;
    const gpaScale: PlanForm["gpaScale"] =
      scale === 100 ? "100" : scale === 5 ? "5.0" : "4.0";
    const language: PlanLanguage =
      profile.eligibility.englishTest === "IELTS"
        ? "IELTS"
        : profile.eligibility.englishTest === "TOEFL"
          ? "TOEFL"
          : "未考";
    const langScore =
      language === "IELTS"
        ? profile.eligibility.ieltsOverall
        : language === "TOEFL"
          ? profile.eligibility.toeflOverall
          : null;
    setForm({
      school: profile.eligibility.undergradSchool ?? "",
      gpa: gpa !== null ? String(gpa) : "",
      gpaScale,
      language,
      langScore: langScore !== null ? String(langScore) : "",
      budgetWan:
        profile.preferences.budgetMaxWan !== null
          ? String(profile.preferences.budgetMaxWan)
          : "",
      targetMajor: profile.preferences.careerDirections[0] ?? "全部",
    });
  }, [hasSavedProfile, profile]);

  const updateForm = <K extends keyof PlanForm>(key: K, value: PlanForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const recommendations = useMemo(
    () => filterRecommendations(result?.active ?? [], savedForm.targetMajor),
    [result, savedForm.targetMajor]
  );

  const selectedItems = useMemo(
    () =>
      compareIds
        .map((id) => result?.active.find((item) => item.program.id === id))
        .filter((item): item is DiscoverResultItem => Boolean(item)),
    [compareIds, result]
  );

  const handleGenerate = async () => {
    const school = form.school.trim();
    const gpaNum = Number(form.gpa);
    if (!school) {
      setError("请先填写本科院校。");
      return;
    }
    if (!form.gpa.trim() || !Number.isFinite(gpaNum) || gpaNum <= 0) {
      setError("请填写有效的 GPA 数值。");
      return;
    }
    if (
      form.language !== "未考" &&
      (!form.langScore.trim() || !Number.isFinite(Number(form.langScore)))
    ) {
      setError(`请填写${form.language === "IELTS" ? "雅思" : "托福"}成绩，或把语言状态改为未考。`);
      return;
    }
    const scoreError = validatePlanFormScores(form);
    if (scoreError) {
      setError(scoreError);
      return;
    }

    const nextProfile = buildPlanProfile(form, profile);
    setGeneratedProfile(nextProfile);
    setProfile(nextProfile);
    setSavedForm(form);
    setError(null);
    setStep(2);
    setLoading(true);
    try {
      const res = await fetch("/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: nextProfile, limit: 120 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "推荐清单生成失败");
      setResult(data as DiscoverPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "推荐清单生成失败");
    } finally {
      setLoading(false);
    }
  };

  const fetchPlanData = async (ids: string[]) => {
    if (ids.length === 0) return;
    setPlanLoading(true);
    setPlanError(null);
    const currentProfile = generatedProfile ?? buildPlanProfile(savedForm, profile);
    try {
      const results = await Promise.all(
        ids.map(async (id) => {
          try {
            const [diagRes, detailRes] = await Promise.all([
              fetch("/api/diagnose", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  programId: id,
                  profile: currentProfile,
                  useRemoteAI: false,
                }),
              }),
              fetch(`/api/programs/${encodeURIComponent(id)}`),
            ]);
            const diag = diagRes.ok
              ? ((await diagRes.json()) as DiagnosisReport)
              : null;
            const detail = detailRes.ok
              ? ((await detailRes.json()) as { program?: CanonicalProgram })
              : null;
            return { id, diag, program: detail?.program ?? null };
          } catch {
            return { id, diag: null, program: null };
          }
        })
      );
      const nextReports: Record<string, DiagnosisReport> = {};
      const nextDetails: Record<string, CanonicalProgram> = {};
      for (const r of results) {
        if (r.diag) nextReports[r.id] = r.diag;
        if (r.program) nextDetails[r.id] = r.program;
      }
      setReports((prev) => ({ ...prev, ...nextReports }));
      setDetails((prev) => ({ ...prev, ...nextDetails }));
      setFailedDiagIds((prev) => {
        const fetched = new Set(ids);
        const stillFailed = prev.filter((id) => !fetched.has(id));
        const nowFailed = results.filter((r) => !r.diag).map((r) => r.id);
        return Array.from(new Set([...stillFailed, ...nowFailed]));
      });
    } catch {
      setPlanError("行动清单生成失败，请检查网络后重试。");
    } finally {
      setPlanLoading(false);
    }
  };

  const goToStep4 = () => {
    setStep(4);
    void fetchPlanData(compareIds);
  };

  const canEnterStep = (n: Step) =>
    n === 1 ||
    (n === 2 && Boolean(result)) ||
    ((n === 3 || n === 4) && compareIds.length > 0);

  const goToStep = (n: Step) => {
    if (!canEnterStep(n)) return;
    if (n === 4) {
      goToStep4();
      return;
    }
    setStep(n);
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 pb-24">
      <div className="pt-8 pb-5 border-b border-rule">
        <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-oxford mb-1.5">
          Application Flow · Four Steps
        </div>
        <h1 className="font-serif text-[34px] text-ink leading-tight">
          从背景到申请行动清单
        </h1>
        <p className="text-[13px] text-ink-secondary mt-1.5 max-w-[720px]">
          沿着同一条流程完成资料填写、查看推荐、并排比较项目，并整理带有截止日期与待办事项的申请清单。
        </p>

        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2">
          {STEPS.map((s) => {
            const active = step === s.n;
            const done = step > s.n;
            const enabled = canEnterStep(s.n);
            return (
              <button
                key={s.n}
                type="button"
                onClick={() => goToStep(s.n)}
                disabled={!enabled}
                className={cn(
                  "flex items-center gap-2 px-3 py-2 rounded-[4px] border text-left text-[12.5px] transition-colors",
                  active
                    ? "bg-oxford text-paper-light border-oxford font-medium"
                    : done
                      ? "bg-paper-card text-oxford border-oxford/40"
                      : enabled
                        ? "bg-paper-card text-ink-secondary border-rule hover:border-oxford"
                        : "bg-paper-light text-ink-faint border-rule cursor-not-allowed"
                )}
              >
                <span
                  className={cn(
                    "w-6 h-6 rounded-full border flex items-center justify-center text-[11px] shrink-0 tabular-nums",
                    active
                      ? "border-paper-light/50 text-paper-light"
                      : done
                        ? "border-oxford/40 text-oxford"
                        : "border-rule-strong text-ink-muted"
                  )}
                >
                  {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : s.n}
                </span>
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {step === 1 && (
        <section className="mt-6 vellum-card rounded-[4px] p-6 sm:p-8 space-y-6">
          <div>
            <h2 className="font-serif text-[24px] text-ink">先填一份基础背景</h2>
            <p className="text-[13px] text-ink-secondary mt-1">
              填写后立即生成个人推荐清单；不确定的项可以留空，系统会标为待核，不会当作短板。
            </p>
          </div>

          {error && (
            <div className="p-3.5 bg-status-failBg border border-status-fail/25 rounded-[4px] text-[13px] text-status-fail">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Field label="本科院校">
              <input
                value={form.school}
                onChange={(e) => updateForm("school", e.target.value)}
                placeholder="如：中山大学"
                className={inputCls}
              />
            </Field>
            <Field label="GPA 与满分制">
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={gpaMaxForScale(Number(form.gpaScale))}
                  value={form.gpa}
                  onChange={(e) => updateForm("gpa", e.target.value)}
                  placeholder="如 3.7 或 88"
                  className={cn(inputCls, "flex-1")}
                />
                <select
                  value={form.gpaScale}
                  onChange={(e) =>
                    updateForm("gpaScale", e.target.value as PlanForm["gpaScale"])
                  }
                  className={cn(inputCls, "w-24 shrink-0")}
                >
                  <option value="4.0">4.0 制</option>
                  <option value="5.0">5.0 制</option>
                  <option value="100">100 制</option>
                </select>
              </div>
            </Field>
            <Field label="语言成绩">
              <div className="flex gap-2">
                <select
                  value={form.language}
                  onChange={(e) =>
                    updateForm("language", e.target.value as PlanLanguage)
                  }
                  className={cn(inputCls, "w-28 shrink-0")}
                >
                  <option value="未考">未考</option>
                  <option value="IELTS">雅思</option>
                  <option value="TOEFL">托福</option>
                </select>
                {form.language !== "未考" && (
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={form.language === "IELTS" ? 9 : 120}
                    value={form.langScore}
                    onChange={(e) => updateForm("langScore", e.target.value)}
                    placeholder={form.language === "IELTS" ? "总分如 6.5" : "总分如 100"}
                    className={cn(inputCls, "flex-1")}
                  />
                )}
              </div>
            </Field>
            <Field label="预算上限（万元，可留空）">
              <input
                type="number"
                min={0}
                value={form.budgetWan}
                onChange={(e) => updateForm("budgetWan", e.target.value)}
                placeholder="如 50"
                className={inputCls}
              />
            </Field>
            <Field label="目标专业">
              <select
                value={form.targetMajor}
                onChange={(e) => updateForm("targetMajor", e.target.value)}
                className={inputCls}
              >
                {DISCIPLINES.map((d) => (
                  <option key={d} value={d}>
                    {d === "全部" ? "全部方向 / 还没想好" : d}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-rule/70">
            <span className="text-[12px] text-ink-faint">
              生成后仍可回到第 1 步修改背景并重新计算。
            </span>
            <button
              type="button"
              onClick={handleGenerate}
              className="h-11 px-7 rounded-full bg-oxford text-paper-light text-[14.5px] font-medium hover:bg-oxford-hover inline-flex items-center gap-2"
            >
              <Search className="w-4 h-4" />
              <span>生成我的推荐清单</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="mt-6 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-serif text-[24px] text-ink">你的个人推荐清单</h2>
              <p className="text-[13px] text-ink-secondary mt-1">
                {savedForm.school} · GPA {savedForm.gpa}/{savedForm.gpaScale} · 语言{" "}
                {savedForm.language === "未考"
                  ? "未考"
                  : `${savedForm.language} ${savedForm.langScore}`}{" "}
                · 预算 {savedForm.budgetWan.trim() || "不限"} 万 · 目标{" "}
                {savedForm.targetMajor}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="h-9 px-4 rounded-full border border-rule-strong text-[12.5px] text-ink hover:border-oxford inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>修改背景</span>
            </button>
          </div>

          {error && (
            <div className="p-3.5 bg-status-failBg border border-status-fail/25 rounded-[4px] text-[13px] text-status-fail">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-16 text-center font-mono text-[13px] text-ink-muted">
              <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
              正在按你的背景生成推荐与依据...
            </div>
          ) : result ? (
            <>
              <div className="text-[12.5px] text-ink-muted">
                从 {result.totalEvaluated ?? "—"} 个项目中筛出{" "}
                <span className="font-mono tabular-nums text-ink">
                  {recommendations.length}
                </span>{" "}
                个符合「{savedForm.targetMajor}」的活跃项目。勾选最多 4 个加入并排对比。
              </div>

              {recommendations.length === 0 ? (
                <div className="py-16 text-center text-[13.5px] text-ink-muted">
                  当前目标专业下暂无活跃项目，可返回把目标专业改为「全部方向 / 还没想好」再试。
                </div>
              ) : (
                <div className="divide-y divide-rule border-y border-rule">
                  {recommendations.map((res) => {
                    const p = res.program;
                    const inCompare = compareIds.includes(p.id);
                    return (
                      <div
                        key={p.id}
                        className="py-4 px-2 sm:px-3 grid grid-cols-1 lg:grid-cols-12 gap-3 items-start hover:bg-paper-light transition-colors"
                      >
                        <div className="lg:col-span-1 pt-1">
                          <button
                            type="button"
                            aria-pressed={inCompare}
                            aria-label={inCompare ? `移出对比：${p.name}` : `加入对比：${p.name}`}
                            onClick={() => toggleCompare(p.id)}
                            className={cn(
                              "h-8 w-8 rounded-full border flex items-center justify-center transition-colors",
                              inCompare
                                ? "bg-oxford text-paper-light border-oxford"
                                : "border-rule-strong text-ink-muted hover:border-oxford hover:text-oxford"
                            )}
                          >
                            {inCompare ? (
                              <CheckCircle2 className="w-4 h-4" />
                            ) : (
                              <span className="text-[11px]">选</span>
                            )}
                          </button>
                        </div>

                        <div className="lg:col-span-5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            <span
                              className={cn(
                                "px-2 py-0.5 text-[10.5px] font-mono border rounded-[2px]",
                                TIER_STYLES[res.tier]
                              )}
                            >
                              {res.tier}
                            </span>
                            <span className="font-mono text-[10.5px] text-ink-muted">
                              {p.region} · {p.country} · {p.deadlineStatus}
                            </span>
                          </div>
                          <Link
                            href={`/programs/${encodeURIComponent(p.id)}`}
                            className="font-serif text-[19px] text-ink hover:text-oxford leading-snug block"
                          >
                            {p.schoolNameZh || p.schoolNameEn} · {p.name}
                          </Link>
                          <div className="text-[12.5px] text-ink-secondary mt-1 tabular-nums">
                            {p.tuitionDisplay} · {p.durationText}
                            {p.ieltsMin ? ` · 雅思 ${p.ieltsMin}` : ""}
                          </div>
                        </div>

                        <div className="lg:col-span-6 text-[12.5px] space-y-1">
                          <div className="text-ink leading-relaxed">
                            <span className="text-ink-muted">推荐依据：</span>
                            {res.summaryReason}
                          </div>
                          <div className="font-mono text-[10.5px] text-ink-muted flex flex-wrap items-center gap-3">
                            <span className="text-status-pass">
                              ✓ 满足 {res.passedGates}
                            </span>
                            <span className="text-status-pending">
                              ? 待核 {res.pendingGates}
                            </span>
                            {res.failedGates > 0 && (
                              <span className="text-status-fail">
                                ✗ 缺口 {res.failedGates}
                              </span>
                            )}
                          </div>
                          {res.keyBlocker && (
                            <div className="text-[11.5px] text-status-fail">
                              关键阻塞：{res.keyBlocker}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="h-9 px-4 rounded-full border border-rule-strong text-[12.5px] text-ink hover:border-oxford inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>上一步：修改背景</span>
                </button>
                <div className="flex items-center gap-3">
                  <span className="text-[12.5px] text-ink-muted tabular-nums">
                    已选 {compareIds.length}/4
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    disabled={compareIds.length === 0}
                    className="h-10 px-5 rounded-full bg-oxford text-paper-light text-[13.5px] font-medium hover:bg-oxford-hover disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                  >
                    <span>下一步：并排对比</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </section>
      )}

      {step === 3 && (
        <section className="mt-6 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-serif text-[24px] text-ink">并排对比已选项目</h2>
              <p className="text-[13px] text-ink-secondary mt-1">
                先把最影响选择的维度放在同一张表里对照；需要更多维度可打开完整横评矩阵。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="h-9 px-4 rounded-full border border-rule-strong text-[12.5px] text-ink hover:border-oxford inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>上一步：调整勾选</span>
            </button>
          </div>

          {selectedItems.length === 0 ? (
            <div className="vellum-card rounded-[4px] p-8 text-center space-y-3">
              <p className="text-[14px] text-ink-secondary">
                还没有在推荐清单中勾选项目。
              </p>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="h-9 px-4 rounded-full border border-oxford text-[13px] text-oxford hover:bg-oxford-soft inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>返回推荐清单</span>
              </button>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto border border-rule rounded-[4px] bg-paper-card">
                <table className="w-full min-w-[780px] border-collapse text-left">
                  <thead>
                    <tr className="border-b-2 border-ink bg-paper-light">
                      <th className="py-3 px-4 w-[110px] font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-muted align-bottom">
                        对比维度
                      </th>
                      {selectedItems.map((res) => (
                        <th key={res.program.id} className="py-3 px-4 align-top">
                          <span
                            className={cn(
                              "inline-block px-2 py-0.5 text-[10.5px] font-mono border rounded-[2px]",
                              TIER_STYLES[res.tier]
                            )}
                          >
                            {res.tier}
                          </span>
                          <div className="font-serif text-[16px] font-medium text-ink leading-snug mt-1.5">
                            {res.program.schoolNameZh || res.program.schoolNameEn}
                          </div>
                          <Link
                            href={`/programs/${encodeURIComponent(res.program.id)}`}
                            className="text-[13px] text-oxford hover:underline leading-snug block mt-0.5"
                          >
                            {res.program.name}
                          </Link>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    <CompareRow label="地区">
                      {selectedItems.map((res) => (
                        <td key={res.program.id} className="py-2.5 px-4 text-[12.5px] text-ink">
                          {res.program.region} · {res.program.country}
                        </td>
                      ))}
                    </CompareRow>
                    <CompareRow label="估算学费">
                      {selectedItems.map((res) => (
                        <td key={res.program.id} className="py-2.5 px-4 text-[12.5px] text-ink tabular-nums">
                          {res.program.tuitionDisplay}
                        </td>
                      ))}
                    </CompareRow>
                    <CompareRow label="学制">
                      {selectedItems.map((res) => (
                        <td key={res.program.id} className="py-2.5 px-4 text-[12.5px] text-ink">
                          {res.program.durationText}
                        </td>
                      ))}
                    </CompareRow>
                    <CompareRow label="截止状态">
                      {selectedItems.map((res) => (
                        <td key={res.program.id} className="py-2.5 px-4 text-[12.5px] text-ink">
                          {res.program.deadlineStatus}
                        </td>
                      ))}
                    </CompareRow>
                    <CompareRow label="语言门槛">
                      {selectedItems.map((res) => (
                        <td key={res.program.id} className="py-2.5 px-4 text-[12.5px] text-ink tabular-nums">
                          {res.program.ieltsMin
                            ? `雅思 ${res.program.ieltsMin}`
                            : res.program.toeflMin
                              ? `托福 ${res.program.toeflMin}`
                              : "待核"}
                        </td>
                      ))}
                    </CompareRow>
                    <CompareRow label="推荐依据与缺口">
                      {selectedItems.map((res) => (
                        <td key={res.program.id} className="py-2.5 px-4 text-[12px] text-ink-secondary leading-relaxed align-top">
                          <div>{res.summaryReason}</div>
                          {res.keyBlocker && (
                            <div className="text-status-fail mt-1">关键阻塞：{res.keyBlocker}</div>
                          )}
                        </td>
                      ))}
                    </CompareRow>
                  </tbody>
                </table>
              </div>

              {compareIds.length > selectedItems.length && (
                <p className="text-[12px] text-ink-faint">
                  另有 {compareIds.length - selectedItems.length} 项在其他页面加入对比，可在完整横评矩阵中查看。
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="h-9 px-4 rounded-full border border-rule-strong text-[12.5px] text-ink hover:border-oxford inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>上一步：调整勾选</span>
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCompareOpen(true)}
                    className="h-10 px-4 rounded-full border border-rule-strong text-[13px] text-ink hover:border-oxford inline-flex items-center gap-1.5"
                  >
                    <Scale className="w-3.5 h-3.5 text-oxford" />
                    <span>打开完整横评矩阵</span>
                  </button>
                  <button
                    type="button"
                    onClick={goToStep4}
                    className="h-10 px-5 rounded-full bg-oxford text-paper-light text-[13.5px] font-medium hover:bg-oxford-hover inline-flex items-center gap-1.5"
                  >
                    <span>下一步：生成申请行动清单</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {step === 4 && (
        <section className="mt-6 space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-serif text-[24px] text-ink">申请行动清单</h2>
              <p className="text-[13px] text-ink-secondary mt-1">
                按已选项目整理需要补齐或核验的条件、官方截止信息与下一步行动；勾选已完成事项。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="h-9 px-4 rounded-full border border-rule-strong text-[12.5px] text-ink hover:border-oxford inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>上一步：修改对比</span>
            </button>
          </div>

          {planLoading && (
            <div className="py-16 text-center font-mono text-[13px] text-ink-muted">
              <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
              正在核对已选项目的条件与截止信息...
            </div>
          )}

          {planError && (
            <div className="p-3.5 bg-status-failBg border border-status-fail/25 rounded-[4px] text-[13px] text-status-fail flex flex-wrap items-center justify-between gap-3">
              <span>{planError}</span>
              <button
                type="button"
                onClick={() => void fetchPlanData(compareIds)}
                className="h-8 px-3 rounded-full border border-status-fail/40 hover:bg-paper-card"
              >
                重试
              </button>
            </div>
          )}

          {!planLoading && !planError && compareIds.length === 0 && (
            <div className="vellum-card rounded-[4px] p-8 text-center text-[14px] text-ink-secondary">
              还没有已选项目，请先回到推荐清单勾选项目。
            </div>
          )}

          {!planLoading && !planError && compareIds.length > 0 && (
            <div className="space-y-5">
              {compareIds.map((id) => {
                const item = result?.active.find((x) => x.program.id === id);
                const program = details[id];
                const report = reports[id];
                const fallbackTodos: PlanTodo[] = item?.keyBlocker
                  ? [
                      {
                        key: `blocker:${id}`,
                        programId: id,
                        kind: "核验",
                        label: `关键条件：${item.keyBlocker}`,
                        detail: "诊断报告暂不可用，请打开项目详情人工核对。",
                      },
                    ]
                  : [];
                const diagFailed = !report && (failedDiagIds.includes(id) || !planLoading);
                const todos: PlanTodo[] = report
                  ? buildPlanTodos(id, report)
                  : [
                      ...fallbackTodos,
                      {
                        key: `diag-failed:${id}`,
                        programId: id,
                        kind: "核验",
                        label: "该项目诊断未完成，待重试",
                        detail:
                          "诊断接口未成功返回结果，不能视为零缺口；请重试诊断或进入项目详情人工核对。",
                      },
                    ];
                const schoolName =
                  program?.schoolNameZh ||
                  program?.schoolNameEn ||
                  item?.program.schoolNameZh ||
                  item?.program.schoolNameEn ||
                  "已选项目";
                const programName = program?.name || item?.program.name || id;
                const deadlineStatus =
                  program?.deadlineStatus ||
                  report?.deadlineStatus ||
                  item?.program.deadlineStatus ||
                  "待核";
                const deadlinesText =
                  program?.admissions.deadlines ||
                  item?.program.deadlinesSummary ||
                  "官网未公开具体截止日期，请以项目详情为准。";
                const events = program?.events ?? [];
                const tier = item?.tier ?? report?.signals.tier ?? "已选项目";

                return (
                  <article
                    key={id}
                    className="vellum-card rounded-[4px] p-5 sm:p-6 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-rule">
                      <div>
                        <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-oxford mb-1">
                          {tier}
                        </div>
                        <h3 className="font-serif text-[21px] text-ink leading-snug">
                          {schoolName} · {programName}
                        </h3>
                        <div className="text-[12.5px] text-ink-secondary mt-1">
                          截止状态：{deadlineStatus}
                          {report?.intake ? ` · 入学：${report.intake}` : ""}
                        </div>
                      </div>
                      <Link
                        href={`/programs/${encodeURIComponent(id)}`}
                        className="h-8 px-3 rounded-full border border-rule-strong text-[12px] text-oxford hover:border-oxford inline-flex items-center gap-1"
                      >
                        <span>项目详情</span>
                        <ArrowRight className="w-3 h-3" />
                      </Link>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[12px] font-semibold text-ink-secondary flex items-center gap-1.5">
                        <CalendarClock className="w-3.5 h-3.5 text-oxford" />
                        <span>截止日期与轮次</span>
                      </div>
                      <p className="text-[12.5px] text-ink leading-relaxed pl-5 whitespace-pre-line">
                        {deadlinesText}
                      </p>
                      {events.length > 0 && (
                        <ul className="pl-5 space-y-1 text-[12px] text-ink-secondary">
                          {events.map((evt, idx) => (
                            <li key={idx}>
                              {evt.label}：{evt.date}
                              {evt.time ? ` ${evt.time}` : ""}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="space-y-2">
                      <div className="text-[12px] font-semibold text-ink-secondary flex items-center gap-1.5">
                        <ClipboardList className="w-3.5 h-3.5 text-oxford" />
                        <span>待办与核验清单（{todos.length}）</span>
                      </div>
                      {diagFailed && (
                        <div className="ml-5 mb-2 p-2.5 rounded-[4px] bg-status-pendingBg text-status-pending text-[12px] flex flex-wrap items-center justify-between gap-2">
                          <span>诊断接口暂不可用，以下仅列出已知线索，不代表完整检查结果。</span>
                          <button
                            type="button"
                            onClick={() => void fetchPlanData([id])}
                            className="px-2.5 py-1 rounded-full border border-status-pending/40 hover:bg-paper-card"
                          >
                            重试该项目诊断
                          </button>
                        </div>
                      )}
                      {todos.length === 0 ? (
                        <p className="text-[12.5px] text-ink-muted pl-5">
                          {report
                            ? "当前规则检查没有发现需要补齐或核验的条件，递交前仍请核对官网最新要求。"
                            : "诊断尚未完成，请重试或进入项目详情核对。"}
                        </p>
                      ) : (
                        <ul className="space-y-2 pl-1">
                          {todos.map((todo) => {
                            const checked = Boolean(checkedTodos[todo.key]);
                            return (
                              <li key={todo.key}>
                                <label className="flex items-start gap-2.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setCheckedTodos((prev) => ({
                                        ...prev,
                                        [todo.key]: !prev[todo.key],
                                      }))
                                    }
                                    className="mt-1 accent-[#134957]"
                                  />
                                  <span className="text-[12.5px] leading-relaxed">
                                    <span
                                      className={cn(
                                        "inline-block mr-1.5 px-1.5 py-0.5 rounded-[2px] text-[10.5px] border",
                                        todo.kind === "补齐"
                                          ? "border-status-fail/30 text-status-fail bg-status-failBg"
                                          : todo.kind === "补充信息"
                                            ? "border-brass-border text-brass bg-brass-soft"
                                            : "border-status-pending/30 text-status-pending bg-status-pendingBg"
                                      )}
                                    >
                                      {todo.kind}
                                    </span>
                                    <span
                                      className={cn(
                                        "font-medium text-ink",
                                        checked && "line-through text-ink-faint"
                                      )}
                                    >
                                      {todo.label}
                                    </span>
                                    <span className="block text-ink-secondary mt-0.5">
                                      {todo.detail}
                                    </span>
                                  </span>
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </article>
                );
              })}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-rule">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="h-9 px-4 rounded-full border border-rule-strong text-[12.5px] text-ink hover:border-oxford inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>上一步：修改对比</span>
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void fetchPlanData(compareIds)}
                    className="h-10 px-4 rounded-full border border-rule-strong text-[13px] text-ink hover:border-oxford inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>重新核对</span>
                  </button>
                  <Link
                    href="/"
                    className="h-10 px-4 rounded-full border border-rule-strong text-[13px] text-ink hover:border-oxford inline-flex items-center"
                  >
                    回到首页
                  </Link>
                  <Link
                    href="/discover"
                    className="h-10 px-5 rounded-full bg-oxford text-paper-light text-[13.5px] font-medium hover:bg-oxford-hover inline-flex items-center"
                  >
                    继续浏览全部推荐
                  </Link>
                </div>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-[12px] text-ink-secondary mb-1.5">{label}</span>
      {children}
    </label>
  );
}

function CompareRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <tr className="hover:bg-paper-light/60">
      <td className="py-2.5 px-4 font-mono text-[11px] text-ink-muted align-top">
        {label}
      </td>
      {children}
    </tr>
  );
}

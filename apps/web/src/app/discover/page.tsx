"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Sparkles,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Scale,
  UserCheck,
  AlertCircle,
} from "lucide-react";
import { useApp } from "@/components/AppContext";
import {
  countProfileFilled,
  createDemoLingnanProfile,
  toOutboundProfile,
} from "@/lib/client-profile";
import type { DiscoverResultItem } from "@/lib/types";
import { cn } from "@/lib/utils";

interface DiscoverPayload {
  active: DiscoverResultItem[];
  tierCounts?: Record<string, number>;
  foldedClosed: DiscoverResultItem[];
  foldedIncomplete: DiscoverResultItem[];
  totalEvaluated: number;
}

const ELIGIBILITY_STYLES: Record<DiscoverResultItem["eligibility"]["status"], string> = {
  符合: "bg-status-passBg text-status-pass border-status-pass/25",
  不符合: "bg-status-failBg text-status-fail border-status-fail/25",
  待核验: "bg-status-pendingBg text-status-pending border-status-pending/30",
};

const COMPETITIVENESS_STYLES: Record<DiscoverResultItem["competitiveness"], string> = {
  冲刺: "bg-vermilion-soft text-vermilion border-vermilion-border",
  匹配: "bg-oxford-soft text-oxford border-oxford-border",
  相对稳妥: "bg-sage-soft text-sage border-sage/25",
};

export default function DiscoverPage() {
  const { profile, setProfile, hasSavedProfile, compareIds, toggleCompare } =
    useApp();
  const [data, setData] = useState<DiscoverPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tierFilter, setTierFilter] = useState<string>("全部");
  const [showClosed, setShowClosed] = useState(false);
  const [showIncomplete, setShowIncomplete] = useState(false);

  const { filled, total } = countProfileFilled(hasSavedProfile ? profile : null);

  const [moreBusy, setMoreBusy] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);

  async function load(offset: number) {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    if (offset) setMoreBusy(true);
    else {
      setLoading(true);
      setMoreBusy(false);
      setData(null);
    }
    setError("");
    try {
      const response = await fetch("/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: toOutboundProfile(profile), tier: tierFilter, limit: 50, offset }),
        signal: request.signal,
      });
      if (!response.ok) throw new Error();
      const page: DiscoverPayload = await response.json();
      if (request.signal.aborted) return;
      setData((prev) => offset && prev
        ? { ...prev, active: [...prev.active, ...page.active] }
        : page);
    } catch {
      if (!request.signal.aborted) setError("项目暂时加载失败，请重试。");
    } finally {
      if (!request.signal.aborted) {
        setLoading(false);
        setMoreBusy(false);
      }
    }
  }

  useEffect(() => {
    void load(0);
    return () => controller.current?.abort();
    // Each profile or tier starts its own ordered result set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, tierFilter]);

  const activeItems = data?.active ?? [];
  const tierCounts = data?.tierCounts ?? {
    高度适配: (data?.active ?? []).filter((x) => x.tier === "高度适配").length,
    值得争取: (data?.active ?? []).filter((x) => x.tier === "值得争取").length,
    需补硬项: (data?.active ?? []).filter((x) => x.tier === "需补硬项").length,
    资料待核: (data?.active ?? []).filter((x) => x.tier === "资料待核").length,
  };
  const allTiersCount = Object.values(tierCounts).reduce((a, b) => a + b, 0);
  const totalForFilter = tierFilter === "全部" ? allTiersCount : tierCounts[tierFilter] ?? 0;

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 pb-20">
      {/* Header */}
      <div className="pt-8 pb-6 border-b border-rule flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-oxford mb-1.5">
            Discover · Shared Decision Engine
          </div>
          <h1 className="font-serif text-[34px] text-ink leading-tight">
            发现适合我的项目
          </h1>
          <p className="text-[13px] text-ink-secondary mt-1.5 max-w-[660px]">
            推荐范围为{profile.preferences.targetRegions.join("、") || "全部地区"}（已扫描{" "}
            <span className="font-mono tabular-nums text-ink">
              {data?.totalEvaluated ?? "—"}
            </span>{" "}
            项）。系统不生成录取率，只展示适配分层、依据摘要与核心缺口。
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!hasSavedProfile && (
            <button
              onClick={() => setProfile(createDemoLingnanProfile())}
              className="h-9 px-3.5 text-[12.5px] border border-brass-border bg-brass-soft text-brass rounded-full hover:border-brass"
            >
              一键体验岭院示例画像
            </button>
          )}
          <Link
            href="/profile"
            className="h-9 px-4 bg-paper-card border border-rule-strong rounded-full text-[12.5px] text-ink flex items-center gap-1.5 hover:border-oxford"
          >
            <UserCheck className="w-3.5 h-3.5 text-oxford" />
            <span>
              编辑档案（{filled}/{total}）
            </span>
          </Link>
        </div>
      </div>

      {!hasSavedProfile && (
        <div className="mt-5 p-4 bg-brass-soft/60 border border-brass-border rounded-[4px] flex flex-wrap items-center justify-between gap-3 text-[13px] text-ink-secondary">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-brass shrink-0" />
            <span>
              当前你尚未填写个人档案，系统仅按客观核验度排序，未将任何空白字段当作短板。
            </span>
          </div>
          <Link
            href="/profile"
            className="text-oxford font-medium hover:underline flex items-center gap-1"
          >
            <span>前往填写或上传简历</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {/* Tier Filter Bar */}
      <div className="py-5 flex flex-wrap items-center gap-2 border-b border-rule">
        {(["全部", "高度适配", "值得争取", "资料待核", "需补硬项"] as const).map(
          (t) => {
            const count = t === "全部" ? allTiersCount : tierCounts[t];
            return (
              <button
                key={t}
                onClick={() => setTierFilter(t)}
                className={cn(
                  "h-9 px-3.5 rounded-full border text-[12.5px] flex items-center gap-1.5 transition-colors",
                  tierFilter === t
                    ? "bg-oxford text-paper-light border-oxford"
                    : "bg-paper-card text-ink-secondary border-rule hover:border-rule-strong"
                )}
              >
                <span>{t}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-80">
                  {count}
                </span>
              </button>
            );
          }
        )}
      </div>

      {!loading && (
        <div className="pt-3 text-[11.5px] text-ink-muted">
          当前范围共{" "}
          <span className="font-mono tabular-nums text-ink">{totalForFilter}</span>{" "}
          项，{activeItems.length ? `当前展示第 1–${activeItems.length} 项` : "暂无展示项目"}。
          另有 {data?.foldedClosed.length ?? 0} 项已截止、{data?.foldedIncomplete.length ?? 0} 项关键资料不足，
          均已折叠，未计入全部或分档数量。
        </div>
      )}

      {/* Main Results Ledger */}
      {loading ? (
        <div className="py-20 text-center font-mono text-[13px] text-ink-muted">
          正在对全局项目库运行确定性硬规则与匹配评估...
        </div>
      ) : (
        <>
          <div className="divide-y divide-rule border-b border-rule">
            {activeItems.length === 0 ? (
              <div className="py-16 text-center text-[13.5px] text-ink-muted">
                当前分层下暂无项目，可切换上方标签或完善档案后重试。
              </div>
            ) : (
              activeItems.map((res) => {
                const { program: p, signals } = res;
                const inCompare = compareIds.includes(p.id);
                return (
                  <div
                    key={p.id}
                    className="py-5 px-2 sm:px-3 hover:bg-paper-light transition-colors grid grid-cols-1 lg:grid-cols-12 gap-4 items-center"
                  >
                    <div className="lg:col-span-5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span
                          className={cn(
                            "px-2 py-0.5 text-[10.5px] font-mono border rounded-[2px]",
                            ELIGIBILITY_STYLES[res.eligibility.status]
                          )}
                        >
                          申请资格 {res.eligibility.status}
                        </span>
                        <span
                          className={cn(
                            "px-2 py-0.5 text-[10.5px] font-mono border rounded-[2px]",
                            COMPETITIVENESS_STYLES[res.competitiveness]
                          )}
                        >
                          背景竞争力 {res.competitiveness}
                        </span>
                        <span className="font-mono text-[10.5px] text-ink-muted">
                          {p.region} · {p.country} · {p.route}
                        </span>
                      </div>
                      <Link
                        href={`/programs/${encodeURIComponent(p.id)}#diagnosis`}
                        className="font-serif text-[20px] text-ink hover:text-oxford transition-colors leading-snug block"
                      >
                        {p.name}
                      </Link>
                      <div className="text-[12.5px] text-ink-secondary mt-0.5">
                        {p.schoolNameZh || p.schoolNameEn}
                        <span className="text-ink-faint mx-1.5">·</span>
                        <span className="tabular-nums">{p.tuitionDisplay}</span>
                        <span className="text-ink-faint mx-1.5">·</span>
                        <span>{p.durationText}</span>
                      </div>
                    </div>

                    {/* Reasons + Key blocker */}
                    <div className="lg:col-span-4 text-[12.5px] space-y-1">
                      <div className="text-ink leading-relaxed">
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
                      {(res.eligibility.unmet.length > 0 ||
                        res.eligibility.pending.length > 0) && (
                        <div className="text-[11.5px] text-ink-secondary space-y-0.5">
                          {res.eligibility.unmet.length > 0 && (
                            <div className="text-status-fail">
                              未满足：{res.eligibility.unmet.join("、")}
                            </div>
                          )}
                          {res.eligibility.pending.length > 0 && (
                            <div className="text-status-pending">
                              待核验：{res.eligibility.pending.join("、")}
                            </div>
                          )}
                        </div>
                      )}
                      {res.keyBlocker && (
                        <div className="text-[11.5px] text-status-fail">
                          关键阻塞：{res.keyBlocker}
                        </div>
                      )}
                    </div>

                    {/* Micro decision bars + actions */}
                    <div className="lg:col-span-3 flex flex-col gap-2">
                      <div className="grid grid-cols-3 gap-2 font-mono text-[9.5px] text-ink-muted">
                        <MiniBar label="资格" val={signals.eligibilityCertainty} />
                        <MiniBar label="经历" val={signals.experienceFit} />
                        <MiniBar label="证据" val={signals.evidenceCompleteness} />
                      </div>
                      <div className="flex items-center justify-end gap-2 mt-1">
                        <button
                          onClick={() => toggleCompare(p.id)}
                          className={cn(
                            "h-8 px-2.5 rounded-full text-[11px] font-mono border flex items-center gap-1 transition-colors",
                            inCompare
                              ? "bg-oxford text-paper-light border-oxford"
                              : "border-rule text-ink-muted hover:border-oxford hover:text-oxford"
                          )}
                        >
                          <Scale className="w-3 h-3" />
                          <span>{inCompare ? "已选" : "对比"}</span>
                        </button>
                        <Link
                          href={`/programs/${encodeURIComponent(p.id)}#diagnosis`}
                          className="h-8 px-3 rounded-full bg-oxford text-paper-light text-[11.5px] flex items-center gap-1 hover:bg-oxford-hover transition-colors"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>详细诊断</span>
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {error && <p role="alert" className="mt-4 text-status-fail">{error}</p>}
          {(error || activeItems.length < totalForFilter) && (
            <button type="button" disabled={moreBusy} onClick={() => void load(activeItems.length)}
              className="mt-4 px-5 py-2 border border-oxford rounded-full text-oxford disabled:opacity-50">
              {moreBusy ? "加载中…" : error ? "重新加载" : `继续查看（剩余 ${totalForFilter - activeItems.length} 项）`}
            </button>
          )}

          {/* Folded Sections (As requested in memo & user confirmation!) */}
          <div className="mt-8 space-y-3">
            {/* Incomplete */}
            <div className="border border-rule rounded-[4px] bg-paper-light overflow-hidden">
              <button
                onClick={() => setShowIncomplete(!showIncomplete)}
                className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-paper-well/60 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-status-pending">
                    已折叠 · 关键资料不足
                  </span>
                  <span className="text-[13px] text-ink-secondary">
                    {data?.foldedIncomplete.length ?? 0} 个项目仍待补充官方要求
                  </span>
                </div>
                {showIncomplete ? (
                  <ChevronUp className="w-4 h-4 text-ink-muted" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-ink-muted" />
                )}
              </button>
              {showIncomplete && (
                <div className="px-5 pb-4 divide-y divide-rule border-t border-rule bg-paper-card">
                  {(data?.foldedIncomplete ?? []).map((item) => (
                    <div
                      key={item.program.id}
                      className="py-2.5 flex items-center justify-between gap-4 text-[12.5px]"
                    >
                      <Link
                        href={`/programs/${encodeURIComponent(item.program.id)}`}
                        className="text-ink hover:text-oxford truncate"
                      >
                        {item.program.schoolNameZh || item.program.schoolNameEn} —{" "}
                        {item.program.name}
                      </Link>
                      <span className="font-mono text-[10.5px] text-ink-faint shrink-0">
                        证据完整度 {Math.round(item.signals.evidenceCompleteness * 100)}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Closed */}
            <div className="border border-rule rounded-[4px] bg-paper-light overflow-hidden">
              <button
                onClick={() => setShowClosed(!showClosed)}
                className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-paper-well/60 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink-muted">
                    已折叠 · 当届已截止
                  </span>
                  <span className="text-[13px] text-ink-secondary">
                    {data?.foldedClosed.length ?? 0} 个项目标注为当届已关闭
                  </span>
                </div>
                {showClosed ? (
                  <ChevronUp className="w-4 h-4 text-ink-muted" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-ink-muted" />
                )}
              </button>
              {showClosed && (
                <div className="px-5 pb-4 divide-y divide-rule border-t border-rule bg-paper-card">
                  {(data?.foldedClosed ?? []).length === 0 ? (
                    <div className="py-4 text-[12.5px] text-ink-muted">
                      当前快照中无明确标记为已截止的项目。
                    </div>
                  ) : (
                    (data?.foldedClosed ?? []).map((item) => (
                      <div
                        key={item.program.id}
                        className="py-2.5 flex items-center justify-between gap-4 text-[12.5px]"
                      >
                        <Link
                          href={`/programs/${encodeURIComponent(item.program.id)}`}
                          className="text-ink hover:text-oxford truncate"
                        >
                          {item.program.schoolNameZh || item.program.schoolNameEn} —{" "}
                          {item.program.name}
                        </Link>
                        <span className="font-mono text-[10.5px] text-status-fail shrink-0">
                          {item.program.deadlineStatus}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function MiniBar({ label, val }: { label: string; val: number }) {
  const pct = Math.round(val * 100);
  return (
    <div>
      <div className="flex justify-between mb-0.5 tabular-nums">
        <span>{label}</span>
        <span>{pct}</span>
      </div>
      <div className="h-1 bg-paper-dark rounded-full overflow-hidden">
        <div
          className="h-full bg-oxford transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

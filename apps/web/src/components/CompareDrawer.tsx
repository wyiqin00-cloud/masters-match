"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { X, Trash2, ArrowUpRight, Scale } from "lucide-react";
import { useApp } from "./AppContext";
import type { CanonicalProgram } from "@/lib/types";

export function CompareDrawer() {
  const { compareIds, compareOpen, setCompareOpen, toggleCompare, clearCompare } =
    useApp();
  const [details, setDetails] = useState<CanonicalProgram[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!compareOpen || compareIds.length === 0) {
      setDetails([]);
      return;
    }
    setLoading(true);
    Promise.all(
      compareIds.map((id) =>
        fetch(`/api/programs/${encodeURIComponent(id)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => d?.program as CanonicalProgram | null)
      )
    )
      .then((arr) => setDetails(arr.filter((x): x is CanonicalProgram => Boolean(x))))
      .finally(() => setLoading(false));
  }, [compareOpen, compareIds]);

  const rows: { label: string; render: (p: CanonicalProgram) => string }[] = [
    { label: "所在地区", render: (p) => `${p.region} · ${p.country}` },
    { label: "招生路径", render: (p) => `${p.route} / ${p.degreeType}` },
    { label: "学科方向", render: (p) => p.discipline },
    { label: "学制", render: (p) => p.durationText || "待核" },
    { label: "估算学费", render: (p) => p.tuition.display || "待核" },
    {
      label: "语言门槛",
      render: (p) =>
        p.admissions.ieltsMin
          ? `IELTS ${p.admissions.ieltsMin}${p.admissions.ieltsSubMin ? ` (${p.admissions.ieltsSubMin})` : ""}`
          : p.admissions.toeflMin
            ? `TOEFL ${p.admissions.toeflMin}`
            : p.admissions.english.slice(0, 60) || "待核",
    },
    { label: "标化要求", render: (p) => p.admissions.testPolicy },
    { label: "GPA / 学位", render: (p) => p.admissions.gpaHard.slice(0, 65) || "待核" },
    { label: "截止状态", render: (p) => p.deadlineStatus },
    { label: "核验状态", render: (p) => p.verificationStatus },
  ];

  return (
    <AnimatePresence>
      {compareOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setCompareOpen(false)}
            className="fixed inset-0 z-50 bg-ink/25 backdrop-blur-[2px]"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="项目横评矩阵"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 300, damping: 32 }}
            className="fixed left-0 right-0 bottom-0 z-50 max-h-[82vh] bg-paper-card border-t border-rule-strong shadow-float flex flex-col"
          >
            <div className="px-6 py-3.5 border-b border-rule bg-paper-light flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Scale className="w-4 h-4 text-oxford" />
                <span className="font-serif text-[18px] text-ink">
                  项目横评矩阵
                </span>
                <span className="font-mono text-[11px] text-ink-muted">
                  ({compareIds.length}/4)
                </span>
              </div>
              <div className="flex items-center gap-3">
                {compareIds.length > 0 && (
                  <button
                    onClick={clearCompare}
                    className="flex items-center gap-1 text-[12px] text-ink-muted hover:text-status-fail transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>清空</span>
                  </button>
                )}
                <button
                  onClick={() => setCompareOpen(false)}
                  className="p-1.5 rounded-full hover:bg-paper-well text-ink-muted hover:text-ink"
                  aria-label="关闭项目横评"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {compareIds.length >= 4 && (
              <p role="status" className="border-b border-rule bg-paper-well px-6 py-3 text-[13px] text-oxford">
                对比已满，最多可选 4 项。请先移除一项，再回到原页面添加新项目。直接关闭可保留当前选择。
              </p>
            )}

            <div className="flex-1 overflow-auto px-6 py-5">
              {compareIds.length === 0 ? (
                <div className="py-14 text-center">
                  <p className="font-serif text-[18px] text-ink-secondary mb-2">
                    尚未加入待对比项目
                  </p>
                  <p className="text-[13px] text-ink-muted">
                    在「项目地图」或「发现项目」中点击任意项目的「加入对比」，最多支持 4 个项目并排对照。
                  </p>
                </div>
              ) : loading ? (
                <div className="py-14 text-center text-[13px] text-ink-muted font-mono">
                  正在整理对比档案...
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left">
                    <thead>
                      <tr className="border-b-2 border-ink">
                        <th className="py-3 pr-4 w-[130px] font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-muted align-bottom">
                          对比维度
                        </th>
                        {details.map((p) => (
                          <th key={p.id} className="py-3 px-4 align-top">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="font-mono text-[10.5px] text-ink-muted">
                                  {p.schoolNameZh || p.schoolNameEn}
                                </div>
                                <Link
                                  href={`/programs/${encodeURIComponent(p.id)}`}
                                  onClick={() => setCompareOpen(false)}
                                  className="font-serif text-[16px] font-medium text-oxford hover:underline leading-snug inline-flex items-center gap-1 mt-0.5"
                                >
                                  <span>{p.name}</span>
                                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                                </Link>
                              </div>
                              <button
                                onClick={() => toggleCompare(p.id)}
                                className="text-ink-faint hover:text-status-fail p-0.5"
                                title="移除"
                                aria-label={`移除 ${p.name}`}
                              >
                                {compareIds.length >= 4 ? <span className="whitespace-nowrap text-xs text-oxford underline">移除</span> : <X className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rule">
                      {rows.map((row) => (
                        <tr key={row.label} className="hover:bg-paper-light/60">
                          <td className="py-2.5 pr-4 font-mono text-[11px] text-ink-muted align-top">
                            {row.label}
                          </td>
                          {details.map((p) => (
                            <td
                              key={p.id}
                              className="py-2.5 px-4 text-[12.5px] text-ink leading-relaxed align-top tabular-nums"
                            >
                              {row.render(p)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

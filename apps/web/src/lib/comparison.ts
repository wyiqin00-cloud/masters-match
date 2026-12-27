import type { CanonicalProgram } from "./types";
import { findCityForSchool } from "./agent/cities";
import { estimateAnnualLivingWan, estimateLivingCostWan } from "./agent/sandbox-shared";
import { classifyFeeStatus } from "./fee-status";

export function comparisonCost(p: CanonicalProgram) {
  const { display, note, minWan, maxWan } = p.tuition;
  const fee = classifyFeeStatus({ display, note, tuitionWan: minWan, kind: p.kind });
  if (fee.kind === "free") return "免学费或有资助，生活费及资助覆盖范围需另核";
  if (fee.kind !== "known" || !minWan || !p.durationMonths) return "学费或学制待核，暂不估算总额";
  const annual = estimateAnnualLivingWan(findCityForSchool(p.schoolId, p.country), p.country);
  const living = estimateLivingCostWan(annual, p.durationMonths);
  if (living === null) return "学费或学制待核，暂不估算总额";
  const range = maxWan && maxWan > minWan ? "–" + (maxWan + living).toFixed(1) : "";
  return `约 ${(minWan + living).toFixed(1)}${range} 万元（学费 + ${p.durationMonths} 个月生活费约 ${living.toFixed(1)} 万元，未扣奖助）`;
}

export const comparisonRows: { label: string; render: (p: CanonicalProgram) => string }[] = [
  { label: "所在地区", render: p => p.region + " · " + p.country },
  { label: "招生路径", render: p => [p.route, p.degreeType, p.cultivationType, p.admissions.majorRestriction].filter(Boolean).join(" · ") },
  { label: "学科方向", render: p => p.discipline },
  { label: "学制", render: p => p.durationText },
  { label: "课程与训练", render: p => p.curriculum.overview },
  { label: "毕业去向", render: p => p.outcomes.summary || [p.outcomes.industries, p.outcomes.roles, p.outcomes.employers].filter(Boolean).join(" · ") },
  { label: "估算学费", render: p => p.tuition.display },
  { label: "全程预算", render: comparisonCost },
  { label: "费用及资助说明", render: p => [p.tuition.note, p.kind === "doctoral" && p.curriculum.practicum].filter(Boolean).join(" · ") },
  { label: "语言与单项", render: ({ admissions: a }) => [
    a.ieltsMin && "IELTS " + a.ieltsMin, a.ieltsSubMin && "单项 " + a.ieltsSubMin,
    a.toeflMin && "TOEFL " + a.toeflMin, a.english,
  ].filter(Boolean).join(" · ") },
  { label: "标化要求", render: p => p.admissions.standardizedTests || p.admissions.testPolicy },
  { label: "GPA / 学位", render: p => p.admissions.gpaHard },
  { label: "先修要求", render: p => p.admissions.prerequisites },
  { label: "截止时间", render: p => [p.deadlineStatus, p.admissions.deadlines, ...p.events.map(e => [e.label, e.date, e.time, e.zone].filter(Boolean).join(" "))].filter(Boolean).join(" · ") },
];

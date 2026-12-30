import type { CityLifestyle } from "./types";
import type { FeeStatusKind } from "@/lib/fee-status";
import type { CompetitivenessLevel, EligibilityAssessment } from "@/lib/types";

export type SchoolOrigin = "中山大学" | "985" | "211" | "双非" | "海本" | "其他";
export type GpaBand = "<80" | "80-85" | "85-90" | "90+";
export type LangStatus = "未知" | "未考" | "6.5" | "7.0+" | "中文项目";
export type CareerGoal = "return" | "stay" | "phd";
export type FeedbackKind = "too_hard" | "too_expensive" | "dislike" | "wrong_track";
export type RegionFilter = "英国" | "欧陆" | "全球" | "欧洲" | "北美" | "香港" | "新加坡" | "澳洲" | "大陆";

export interface SandboxState {
  // Zero-typing baseline bar
  school: SchoolOrigin | "未知";
  customSchool?: string;
  gpaBand: GpaBand | "未知";
  language: LangStatus;
  languageScore?: { exam: "IELTS" | "TOEFL"; overall: number; lowestBand?: number };
  hasInternship: boolean | null;
  discipline: string; // "全部" | canonical discipline name

  // 3 core sandbox levers
  rankingFloor: number; // 30 | 50 | 100 | 999 (unlimited)
  budgetWan: number; // exact ceiling in 万 or 999 (unlimited)
  includeLiving: boolean;
  careerGoal: CareerGoal | "unknown";
  regionFilter: RegionFilter;
  regionFilters?: RegionFilter[];

  // Action history (non-Q&A!)
  rejectedIds: string[];
  rejectedSchoolIds: string[];
  dislikedTags: string[];
  chosenIds: string[];
  shownPairIds: string[];
  preferences: {
    dimension: string;
    chosenLabel: string;
    skippedLabel: string;
    summary: string;
    chosenId?: string;
    skippedId?: string;
  }[];
  round: number; // number of pairwise picks completed
}

export const DEFAULT_SANDBOX_STATE: SandboxState = {
  school: "未知",
  gpaBand: "未知",
  language: "未知",
  hasInternship: null,
  discipline: "全部",
  rankingFloor: 999,
  budgetWan: 999,
  includeLiving: false,
  careerGoal: "unknown",
  regionFilter: "全球",
  rejectedIds: [],
  rejectedSchoolIds: [],
  dislikedTags: [],
  chosenIds: [],
  shownPairIds: [],
  preferences: [],
  round: 0,
};

export function estimateAnnualLivingWan(city: CityLifestyle | null, country: string): number {
  if (city?.monthlyLivingCny) {
    const nums = city.monthlyLivingCny.match(/(\d+(?:\.\d+)?)/g);
    if (nums && nums.length > 0) {
      const vals = nums.map(Number);
      const avgMonthly = vals.reduce((a, b) => a + b, 0) / vals.length;
      return avgMonthly * 12;
    }
  }
  if (country === "美国") return 18;
  if (country === "英国") return 15;
  if (country === "瑞士") return 18;
  if (country === "中国香港") return 12;
  if (country === "中国大陆") return 4;
  return 11;
}

export function estimateLivingCostWan(
  annualLivingWan: number,
  durationMonths: number | null
): number | null {
  if (!durationMonths || durationMonths <= 0) return null;
  return annualLivingWan * (durationMonths / 12);
}

export interface TotalCostEstimate {
  livingWan: number | null;
  totalWan: number | null;
  pendingReason: "tuition" | "duration" | "living" | null;
}

export function estimateTotalCostWan(
  tuitionWan: number | null,
  annualLivingWan: number,
  durationMonths: number | null
): TotalCostEstimate {
  if (tuitionWan === null) {
    return { livingWan: null, totalWan: null, pendingReason: "tuition" };
  }
  if (durationMonths === null || durationMonths <= 0) {
    return { livingWan: null, totalWan: null, pendingReason: "duration" };
  }
  const living = estimateLivingCostWan(annualLivingWan, durationMonths);
  if (living === null || !Number.isFinite(living)) {
    return { livingWan: null, totalWan: null, pendingReason: "living" };
  }
  const livingWan = Math.round(living * 10) / 10;
  return {
    livingWan,
    totalWan: Math.round((tuitionWan + livingWan) * 10) / 10,
    pendingReason: null,
  };
}

export function parseQsRank(qsRank: string): { num: number | null; label: string } {
  const raw = String(qsRank ?? "").trim();
  if (!raw || /待核|未知|未上榜|不参与/.test(raw)) {
    return { num: null, label: "QS 待核" };
  }
  // Negated / outside-top-N wording carries meaning; it is not a numeric rank.
  if (/未入|未进|之外|以外/.test(raw)) {
    return { num: null, label: `QS ${raw}` };
  }
  // A range keeps its wording; the upper bound is used for conservative top-N filtering.
  const range = raw.match(/^(\d{1,4})\s*[-–—~至]\s*(\d{1,4})$/);
  if (range) {
    const hi = parseInt(range[2], 10);
    return hi > 0 ? { num: hi, label: `QS ${raw}` } : { num: null, label: `QS ${raw}` };
  }
  // Tied rank is numeric but keeps the tie wording on the card.
  const tied = raw.match(/^(?:=\s*|并列\s*)(\d{1,4})$/);
  if (tied) {
    const n = parseInt(tied[1], 10);
    return n > 0 ? { num: n, label: `QS ${raw}` } : { num: null, label: `QS ${raw}` };
  }
  // Exact rank, optionally with a short annotation such as "34（PSL）".
  const exact = raw.match(/^(\d{1,4})(?:\s*[（(][^）)]*[）)])?$/);
  if (exact) {
    const n = parseInt(exact[1], 10);
    if (n > 0) return { num: n, label: n.toString() === raw ? `QS ${n}` : `QS ${raw}` };
  }
  // Compound or otherwise ambiguous text must never be reduced to its first number.
  return { num: null, label: `QS ${raw}` };
}

export function durationBucket(d: {
  durationMonths: number | null;
  durationText: string;
}): "one" | "two" | null {
  if (d.durationMonths === null) return null;
  const text = d.durationText || "";
  const durationMonths = d.durationMonths;

  const monthRange = text.match(
    /(\d+(?:\.\d+)?)\s*[-–—~～至]\s*(\d+(?:\.\d+)?)\s*(?:个)?月/
  );
  if (monthRange && parseFloat(monthRange[2]) > 14) return null;

  const yearRange = text.match(/(\d+(?:\.\d+)?)\s*[-–—~～至]\s*(\d+(?:\.\d+)?)\s*年/);
  if (yearRange) {
    const lo = parseFloat(yearRange[1]) * 12;
    const hi = parseFloat(yearRange[2]) * 12;
    const explicitMonths = new RegExp(
      `(?:^|[^\\d.])${String(durationMonths).replace(".", "\\.")}\\s*个月`
    ).test(text);
    if (lo <= durationMonths && durationMonths <= hi && !explicitMonths) {
      return null;
    }
  }

  const altMonths = text.match(
    /(\d+(?:\.\d+)?)\s*个月\s*(?:或|\/|or)\s*(\d+(?:\.\d+)?)\s*个月/i
  );
  if (
    altMonths &&
    Math.max(parseFloat(altMonths[1]), parseFloat(altMonths[2])) > 14
  ) {
    return null;
  }

  if (durationMonths <= 14) return "one";
  if (durationMonths >= 20) return "two";
  return null;
}

export interface SandboxProgramCard {
  id: string;
  schoolId: string;
  schoolName: string;
  schoolNameEn: string;
  name: string;
  nameZh: string;
  region: string;
  country: string;
  kind: "master" | "doctoral";
  discipline: string;
  durationText: string;
  durationMonths: number | null;
  tuitionDisplay: string;
  tuitionWan: number | null;
  tuitionUnknown: boolean;
  feeStatus?: FeeStatusKind;
  feeBadgeLabel?: string;
  estimatedTotalWan: number | null;
  qsRank: string;
  qsNum: number | null;
  testPolicy: string;
  ieltsMin: number | null;
  deadlineStatus: string;
  languageNote?: string;
  languageGap?: boolean;
  verificationStatus: string;
  sourceUrl: string;
  tier: "冲刺" | "匹配" | "保底";
  eligibility: EligibilityAssessment;
  competitiveness: CompetitivenessLevel;
  cityInfo: CityLifestyle | null;
  tags: string[];
}

export interface ContrastPair {
  dimension: string;
  prompt: string;
  left: SandboxProgramCard;
  right: SandboxProgramCard;
}

export interface SandboxGapItem {
  id: string;
  schoolName: string;
  name: string;
  note: string;
}

export interface HardGap {
  id: string;
  label: string;
  detail: string;
  severity: "high" | "mid";
  items?: SandboxGapItem[];
}

export interface SandboxBudgetExit {
  id: string;
  schoolName: string;
  name: string;
  costWan: number;
  overByWan: number;
}

export interface SandboxCitedProgram {
  id: string;
  schoolName: string;
  name: string;
  tuitionDisplay: string;
  qsRank: string;
  verificationStatus: string;
  sourceUrl?: string;
}

export interface SandboxEvaluation {
  totalBase: number;
  matchedCount: number;
  closedCount: number;
  unknownFeeCount: number;
  unknownRankCount: number;
  overBudgetCount: number;
  budgetExits: SandboxBudgetExit[];
  tiers: { reach: number; match: number; safety: number };
  topCountries: { country: string; count: number }[];
  countryCounts: Record<string, number>;
  hardGaps: HardGap[];
  insight: string;
  citedPrograms?: SandboxCitedProgram[];
  pair: ContrastPair | null;
  buckets: {
    label: "冲刺" | "匹配" | "保底";
    items: SandboxProgramCard[];
  }[];
  unknownFeeSamples: SandboxProgramCard[];
  gmatRequiredInPool: number;
  londonCutCount: number;
}

export function ieltsShortfall(
  required: number | null,
  language: LangStatus
): number | null {
  if (language !== "6.5" || required === null) return null;
  const diff = Math.round((required - 6.5) * 10) / 10;
  return diff > 0 ? diff : null;
}

export function programKeyNote(
  card: Pick<
    SandboxProgramCard,
    "deadlineStatus" | "ieltsMin" | "testPolicy" | "feeStatus" | "languageNote"
  >,
  state: Pick<SandboxState, "language" | "languageScore">
): string {
  if (card.languageNote) return card.languageNote;
  const required = card.ieltsMin;
  if (state.language === "中文项目") {
    return "中文授课偏好，请核对项目语言要求";
  }
  const gap = state.languageScore ? null : ieltsShortfall(required, state.language);
  if (gap !== null && required !== null) {
    return `雅思还差 ${gap.toFixed(1)} 分（要求 ${required.toFixed(1)}）`;
  }
  if (state.language === "未考" && required !== null) {
    return `需雅思 ${required.toFixed(1)}，尚未考`;
  }
  if (card.testPolicy === "必需") return "必交 GMAT/GRE";
  if (card.feeStatus === "pending" || card.feeStatus === "not_published") {
    return "费用待核验";
  }
  if (card.deadlineStatus === "已截止") return "当届已截止";
  if (card.deadlineStatus && card.deadlineStatus !== "当届有效") {
    return `截止：${card.deadlineStatus}`;
  }
  return card.deadlineStatus || "当届有效";
}

export interface TimelineConflict {
  severity: "high" | "mid";
  title: string;
  advice: string;
}

export const TIMELINE_TASKS = [
  { id: "ielts", label: "考雅思 / 托福" },
  { id: "gmat", label: "考 GMAT / GRE" },
  { id: "intern", label: "补一段实习" },
  { id: "shortlist", label: "敲定冲稳保名单" },
  { id: "essay", label: "打磨文书与推荐信" },
  { id: "apply", label: "递交首轮网申" },
] as const;

export const TIMELINE_SLOTS = [
  { id: "now", label: "近期（1–2 月内）", short: "近期" },
  { id: "summer", label: "暑期", short: "暑期" },
  { id: "autumn", label: "9–11 月（首轮）", short: "9–11月" },
  { id: "winter", label: "12–1 月（二轮）", short: "12–1月" },
] as const;

export function detectTimelineConflicts(
  placement: Record<string, string>,
  state: SandboxState
): TimelineConflict[] {
  const conflicts: TimelineConflict[] = [];
  const slotOrder: Record<string, number> = {
    now: 0,
    summer: 1,
    autumn: 2,
    winter: 3,
  };
  const ieltsOrder = slotOrder[placement.ielts];
  const applyOrder = slotOrder[placement.apply];
  if (ieltsOrder !== undefined && applyOrder !== undefined && ieltsOrder >= applyOrder) {
    conflicts.push({
      severity: "high",
      title:
        ieltsOrder > applyOrder
          ? "语言考试晚于网申，出分可能赶不上申请"
          : "语言考试与首轮网申撞在同一窗口",
      advice:
        "申请时必须提交语言成绩的项目需要网申前出分；若目标项目允许后补，请核实官网的补交截止、最低分数及是否影响审理。政策未知时以官网为准，不能默认可以后补或时间充足。",
    });
  }
  const essayOrder = slotOrder[placement.essay];
  if (essayOrder !== undefined && applyOrder !== undefined && essayOrder > applyOrder) {
    conflicts.push({
      severity: "high",
      title: "文书准备晚于首轮网申，需提前完成",
      advice:
        "文书必须在递交网申前定稿，建议把打磨文书提前到首轮网申之前。推荐信也请提前联系推荐人，并核对目标项目官网是否允许网申后补交推荐信及补交截止时间；文书本身不可默认后补。",
    });
  }
  const gmatOrder = slotOrder[placement.gmat];
  if (gmatOrder !== undefined && applyOrder !== undefined && gmatOrder > applyOrder) {
    conflicts.push({
      severity: "mid",
      title: "GMAT / GRE 晚于首轮网申，请核对成绩提交要求",
      advice:
        "要求网申时必交 GMAT/GRE 的项目，考试晚于递交会导致首轮无有效标化成绩；若目标项目标化为可选/可豁免或官网明确允许后补，可保留该安排，但须核对补交截止、送分要求及是否影响审理，政策未知时不要默认可以后补。",
    });
  }
  if (
    placement.gmat === placement.intern &&
    Boolean(placement.gmat) &&
    placement.gmat !== "winter"
  ) {
    conflicts.push({
      severity: "mid",
      title: "标化备考与实习同时铺开，精力冲突大",
      advice: "GMAT/GRE 短期高强度集中脱产更容易出分，建议先保一个核心主线，避免两头踩空。",
    });
  }
  if (placement.essay === "autumn" && placement.shortlist === "winter") {
    conflicts.push({
      severity: "high",
      title: "还没定校就写文书，容易返工",
      advice: "先用沙盘锁 6–8 所主申项目，再按项目定制 Why Program，至少省一半改稿时间。",
    });
  }
  if (
    placement.apply === "winter" &&
    selectedRegions(state).some(r => r === "香港" || r === "英国")
  ) {
    conflicts.push({
      severity: "mid",
      title: "英港部分热门商科采用滚动录取，二轮余位偏少",
      advice: "若目标包含港三或英国头部，建议尽量在 9–11 月前把主申单先递出去。",
    });
  }
  if (state.language === "未考" && !placement.ielts && !onlyMainland(state)) {
    conflicts.push({
      severity: "mid",
      title: "语言成绩还没放进时间轴",
      advice: "先把「考雅思/托福」点进一个窗口，系统才能帮你判断有没有撞车。",
    });
  }
  return conflicts;
}

export function selectedRegions(s: Pick<SandboxState, "regionFilter" | "regionFilters">): RegionFilter[] {
  const raw = s.regionFilters?.length ? s.regionFilters : [s.regionFilter];
  return raw.flatMap<RegionFilter>(r => r === "欧洲" ? ["英国", "欧陆"] : r === "全球" ? [] : [r]);
}

export function onlyMainland(s: SandboxState) {
  const selected = selectedRegions(s);
  return selected.length === 1 && selected[0] === "大陆";
}

export function toggleRegion(s: SandboxState, region: RegionFilter): SandboxState {
  const old = selectedRegions(s);
  const regionFilters = region === "全球" ? [] : old.includes(region)
    ? old.filter(r => r !== region) : [...old, region];
  return { ...s, regionFilters, regionFilter: regionFilters[0] ?? "全球" };
}

export function regionLabel(s: SandboxState) {
  return selectedRegions(s).join("、") || "全球";
}

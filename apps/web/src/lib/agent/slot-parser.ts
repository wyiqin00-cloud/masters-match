import type { LangStatus, RegionFilter } from "./sandbox-shared";
import type { SlotKey } from "./types";

export interface ParsedLanguage {
  test: "IELTS" | "TOEFL" | "未考" | null;
  ieltsOverall: number | null;
  toeflOverall: number | null;
  band: LangStatus | null;
}

export interface ParsedGpa {
  value: number;
  scale: 4 | 5 | 100;
  pct: number;
}

/**
 * Unified region extractor shared across turn fallback, persona, diagnose,
 * profile-sync, and SandboxStudio. Supports multi-region strings (e.g. "英港联申")
 * and includes Singapore, Australia, and Switzerland consistently.
 */
export function parseRegions(input: string): RegionFilter[] {
  const raw = (input ?? "").trim();
  if (!raw) return [];
  if (/全球|不限地区|都行|哪里都/.test(raw)) return [];

  const noSg = raw.replace(/新加坡/g, "");
  const regs: RegionFilter[] = [];

  if (
    /北美|美国|美硕|美博|加拿大|加国|加硕/.test(noSg) ||
    (/(?<![新])美(?![国])/.test(noSg) && !/拉美|南美/.test(noSg)) ||
    (/(?<![新])加(?!坡|拿)/.test(noSg) && /北|美|国|留|硕/.test(noSg))
  ) {
    regs.push("北美");
  }
  if (/欧|英|法|德|荷|瑞|意|西|葡|爱尔兰|北欧|丹麦|挪威|瑞典|芬兰|比|奥/.test(noSg)) {
    regs.push("欧洲");
  }
  if (/港|HK\b|HKU|CUHK|HKUST/i.test(noSg)) {
    regs.push("香港");
  }
  if (/新加坡|新国立|南洋|NUS|NTU|SMU/i.test(raw)) {
    regs.push("新加坡");
  }
  if (/澳|悉尼|墨尔本|莫纳什|蒙纳什|昆士兰|澳国立|UNSW|ANU/i.test(noSg)) {
    regs.push("澳洲");
  }
  if (/大陆|国内|清北|复交|中大|保研|推免|统考/.test(noSg)) {
    regs.push("大陆");
  }

  return Array.from(new Set(regs));
}

/**
 * Extracts budget upper bound in 万元.
 * Fixes range bugs (e.g. "30-50万" -> 50 instead of 30) and ignores calendar years.
 */
export function parseBudgetMaxWan(input: string): number | null {
  const raw = (input ?? "").trim();
  if (!raw) return null;
  if (/不限|无上限|都可以/.test(raw)) return 999;

  // Strip calendar years like 2026/2027/2028 so they don't match digits
  const cleaned = raw.replace(/\b20[2-3]\d\b/g, " ");

  if (/30\s*万?\s*(以内|以下|内)/.test(cleaned)) return 30;

  // Match ranges like "30-50", "30–50万", "30到50", "30~50"
  const rangeM = cleaned.match(/(\d{2,3})\s*(?:[-–—~至到])\s*(\d{2,3})/);
  if (rangeM) {
    const hi = parseInt(rangeM[2], 10);
    if (hi >= 5 && hi <= 500) return hi;
  }

  const singleM = cleaned.match(/(\d{2,3})\s*万?/);
  if (singleM) {
    const val = parseInt(singleM[1], 10);
    if (val >= 5 && val <= 500) return val;
  }
  return null;
}

/**
 * Parses language status/score while ignoring calendar years/months so strings
 * like "2027年考" or "2026年9月考" are never falsely classified as IELTS 7.0+.
 */
export function parseLanguage(input: string): ParsedLanguage {
  const raw = (input ?? "").trim();
  if (!raw) {
    return { test: null, ieltsOverall: null, toeflOverall: null, band: null };
  }

  // Strip explicit dates/years/months before numeric extraction
  const stripped = raw
    .replace(/\b20[2-3]\d\s*年?\s*(?:\d{1,2}\s*月)?/g, " ")
    .replace(/\b\d{1,2}\s*月(?:份|底|初|中|考|出分)?/g, " ");

  const saysNotTaken = /还没考|未考|没考|打算考|准备考|暂无|无成绩|没出分/.test(raw);
  const hasIelts = /雅思|IELTS/i.test(raw);
  const hasToefl = /托福|TOEFL/i.test(raw);

  if (hasIelts) {
    const m = stripped.match(/(?<!\d)([4-8](?:\.5|\.0)?|9(?:\.0)?)(?!\d)/);
    if (m) {
      const score = parseFloat(m[1]);
      if (score >= 4 && score <= 9) {
        return {
          test: "IELTS",
          ieltsOverall: score,
          toeflOverall: null,
          band: score >= 7 ? "7.0+" : "6.5",
        };
      }
    }
    return {
      test: saysNotTaken ? "未考" : "IELTS",
      ieltsOverall: null,
      toeflOverall: null,
      band: saysNotTaken ? "未考" : null,
    };
  }

  if (hasToefl) {
    const m = stripped.match(/(?<!\d)(1[0-2]\d|[5-9]\d)(?!\d)/);
    if (m) {
      const score = parseInt(m[1], 10);
      if (score >= 50 && score <= 120) {
        return {
          test: "TOEFL",
          ieltsOverall: null,
          toeflOverall: score,
          band: score >= 98 ? "7.0+" : "6.5",
        };
      }
    }
    return {
      test: saysNotTaken ? "未考" : "TOEFL",
      ieltsOverall: null,
      toeflOverall: null,
      band: saysNotTaken ? "未考" : null,
    };
  }

  if (saysNotTaken) {
    return { test: "未考", ieltsOverall: null, toeflOverall: null, band: "未考" };
  }

  // Handle bare band strings like "7.0+" or "6.5" (common from Sandbox lever bridge)
  if (/^\s*7(?:\.0)?\s*\+?\s*$/.test(stripped)) {
    return { test: "IELTS", ieltsOverall: 7.0, toeflOverall: null, band: "7.0+" };
  }
  const bareIelts = stripped.match(/^\s*([4-8](?:\.5|\.0)?|9(?:\.0)?)\s*$/);
  if (bareIelts) {
    const score = parseFloat(bareIelts[1]);
    return {
      test: "IELTS",
      ieltsOverall: score,
      toeflOverall: null,
      band: score >= 7 ? "7.0+" : "6.5",
    };
  }

  return { test: null, ieltsOverall: null, toeflOverall: null, band: null };
}

/**
 * Parses GPA and normalizes to a 0-100 percentage approximation for sandbox banding.
 * Honors explicit "/4", "/5", "/100" suffixes in the GPA string as well as scaleHint.
 */
export function parseGpa(gpaText: string, scaleHint = ""): ParsedGpa | null {
  const raw = (gpaText ?? "").trim();
  if (!raw) return null;

  // Reject pure percentage-rank text like "专业前10%" so rank doesn't become GPA
  if (/前\s*\d+\s*%|排名/.test(raw) && !/GPA|绩点|均分|\d\.\d/i.test(raw)) {
    return null;
  }

  // Handle band labels from sandbox like "<80", "80-85", "85-90", "90+"
  if (raw === "<80") return { value: 78, scale: 100, pct: 78 };
  if (raw === "80-85") return { value: 82.5, scale: 100, pct: 82.5 };
  if (raw === "85-90") return { value: 87.5, scale: 100, pct: 87.5 };
  if (raw === "90+") return { value: 92, scale: 100, pct: 92 };

  const slashM = raw.match(/(\d+(?:\.\d+)?)\s*\/\s*(4(?:\.0)?|5(?:\.0)?|100)/);
  if (slashM) {
    const value = parseFloat(slashM[1]);
    const denom = parseFloat(slashM[2]);
    const scale: 4 | 5 | 100 = denom >= 100 ? 100 : denom >= 5 ? 5 : 4;
    if (value > 0 && value <= scale) {
      return { value, scale, pct: scale === 100 ? value : (value / scale) * 100 };
    }
  }

  const m = raw.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const value = parseFloat(m[1]);
  if (Number.isNaN(value) || value <= 0 || value > 100) return null;

  let scale: 4 | 5 | 100 = 4;
  if (/100|百分/.test(scaleHint) || value > 5) scale = 100;
  else if (/5\s*分|五分/.test(scaleHint) || value > 4) scale = 5;
  else scale = 4;

  const pct = scale === 100 ? value : (value / scale) * 100;
  return { value, scale, pct };
}

export function pctToGpaBand(pct: number): "<80" | "80-85" | "85-90" | "90+" {
  if (pct >= 90) return "90+";
  if (pct >= 85) return "85-90";
  if (pct >= 80) return "80-85";
  return "<80";
}

const SKIP_RE = /^(先)?跳过$|^暂时不说$|^不想说$|^待定$|^skip$/i;
const NO_EXP_RE = /^(暂时)?(没有|无|暂无|木有|还没)$/;

/**
 * Deterministic fallback slot extractor used when DEEPSEEK_API_KEY is missing
 * or when the LLM request fails/times out, preventing infinite Q&A loops.
 */
export function extractDeterministicSlots(
  message: string,
  lastAskedSlot?: SlotKey
): { updated_slots: Partial<Record<SlotKey, string>>; skipped_slots: SlotKey[] } {
  const text = (message ?? "").trim();
  const updated: Partial<Record<SlotKey, string>> = {};
  const skipped: SlotKey[] = [];

  if (!text) return { updated_slots: updated, skipped_slots: skipped };

  if (lastAskedSlot && SKIP_RE.test(text)) {
    skipped.push(lastAskedSlot);
    return { updated_slots: updated, skipped_slots: skipped };
  }

  // Contextual short answer anchored to lastAskedSlot
  if (lastAskedSlot) {
    switch (lastAskedSlot) {
      case "grade":
        if (/大一|大二|大三|大四|研一|研二|毕业|工作|gap/i.test(text)) {
          updated.grade = text.slice(0, 24);
        }
        break;
      case "school":
        if (text.length >= 2 && text.length <= 40) {
          updated.school = text;
        }
        break;
      case "major":
        if (text.length >= 2 && text.length <= 40) {
          updated.major = text;
        }
        break;
      case "gpa": {
        const g = parseGpa(text);
        if (g) {
          updated.gpa = text.slice(0, 24);
          if (!updated.gpa_scale) {
            updated.gpa_scale = `${g.scale}分制`;
          }
        }
        break;
      }
      case "language":
      case "language_score": {
        const lang = parseLanguage(text);
        if (lang.test || lang.band || NO_EXP_RE.test(text)) {
          updated.language = NO_EXP_RE.test(text) ? "未考" : text.slice(0, 32);
        }
        break;
      }
      case "gmat_gre":
        if (NO_EXP_RE.test(text) || /GMAT|GRE|未考|没考|不考|打算/i.test(text) || /\d{3}/.test(text)) {
          updated.gmat_gre = NO_EXP_RE.test(text) ? "未考" : text.slice(0, 32);
        }
        break;
      case "internships":
      case "research":
      case "awards":
      case "overseas":
      case "courses":
        updated[lastAskedSlot] = text.slice(0, 80);
        break;
      case "regions_pref": {
        const regs = parseRegions(text);
        updated.regions_pref = regs.length > 0 ? regs.join("、") : text.slice(0, 40);
        break;
      }
      case "target_major":
        if (text.length >= 2 && text.length <= 50) {
          updated.target_major = text;
        }
        break;
      case "budget": {
        const b = parseBudgetMaxWan(text);
        if (b !== null) {
          updated.budget = b === 999 ? "不限" : text.slice(0, 32);
        } else if (text.length <= 24) {
          updated.budget = text;
        }
        break;
      }
      case "intake":
        if (/20[2-3]\d|今年|明年|后年|秋|春|不确定/.test(text)) {
          updated.intake = text.slice(0, 24);
        }
        break;
      case "career_goal":
        if (text.length >= 2 && text.length <= 40) {
          updated.career_goal = text;
        }
        break;
      default:
        if (text.length >= 1 && text.length <= 60) {
          updated[lastAskedSlot] = text;
        }
        break;
    }
  }

  // Opportunistic cross-slot detection from free-form text
  if (!updated.grade) {
    const gm = text.match(/(大一|大二|大三|大四|已毕业|毕业|gap\s*year?)/i);
    if (gm) updated.grade = gm[1];
  }
  if (!updated.school) {
    const sm = text.match(/(中山大学|中大|北京大学|北大|清华大学|清华|复旦大学|复旦|985|211|双非|海本)/);
    if (sm) updated.school = sm[1];
  }
  if (!updated.gpa) {
    const gpaM = text.match(/(?:GPA|绩点|均分)\s*[:：]?\s*(\d+(?:\.\d+)?(?:\s*\/\s*(?:4(?:\.0)?|5(?:\.0)?|100))?)/i);
    if (gpaM) {
      const g = parseGpa(gpaM[1]);
      if (g) {
        updated.gpa = gpaM[1];
        updated.gpa_scale = `${g.scale}分制`;
      }
    }
  }
  if (!updated.language && /雅思|IELTS|托福|TOEFL|还没考|未考/i.test(text)) {
    const lang = parseLanguage(text);
    if (lang.test === "IELTS" && lang.ieltsOverall) {
      updated.language = `雅思 ${lang.ieltsOverall}`;
    } else if (lang.test === "TOEFL" && lang.toeflOverall) {
      updated.language = `托福 ${lang.toeflOverall}`;
    } else if (lang.test === "未考") {
      updated.language = "未考";
    }
  }
  if (!updated.regions_pref) {
    const regs = parseRegions(text);
    // Avoid mistaking "中山大学" alone for a target region unless explicit intent or lastAskedSlot is regions_pref
    const hasRegionIntent =
      /去|申|目标|考虑|偏|英国|美国|北美|欧洲|香港|港三|新加坡|澳洲|澳大利亚|加拿大|瑞士|法国|德国|荷兰|英港|港新/.test(
        text
      );
    if (regs.length > 0 && hasRegionIntent) {
      updated.regions_pref = regs.join("、");
    }
  }
  if (!updated.budget && /预算|万以内|万内|\d{2,3}\s*[-–~到]\s*\d{2,3}\s*万|\d{2,3}\s*万/.test(text)) {
    const b = parseBudgetMaxWan(text);
    if (b !== null) {
      updated.budget = b === 999 ? "不限" : `${b}万以内`;
    }
  }
  if (!updated.target_major && /(?:想申|目标专业|方向|申)\s*(金融|经济|商业分析|会计|管理|量化|BA|MiM|MiF)/i.test(text)) {
    const mm = text.match(/(?:想申|目标专业|方向|申)\s*(金融|经济|商业分析|会计|管理|量化|BA|MiM|MiF)/i);
    if (mm) updated.target_major = mm[1];
  }

  return { updated_slots: updated, skipped_slots: skipped };
}

/**
 * Formats a compact readable summary of user-provided slots for safe display/prompting.
 */
export function buildFallbackInsight(
  updatedSlots: Partial<Record<SlotKey, string>>,
  poolCount: number,
  topCountries: string[],
  gmatRequiredCount: number
): string | undefined {
  if (Object.keys(updatedSlots).length === 0) return undefined;
  const countries = topCountries.length > 0 ? topCountries.slice(0, 2).join("、") : "多地";
  if (updatedSlots.language && /未考|没考/.test(updatedSlots.language)) {
    return `语言未出分是第一道硬卡点，当前库内有 ${gmatRequiredCount} 项还要叠加 GMAT/GRE。`;
  }
  if (updatedSlots.budget) {
    return `按当前预算初筛后候选池约 ${poolCount} 项，主要分布在 ${countries}。`;
  }
  if (updatedSlots.regions_pref) {
    return `锁定 ${updatedSlots.regions_pref} 后库内匹配约 ${poolCount} 项，记得留好保底梯度。`;
  }
  if (updatedSlots.gpa) {
    return `已记下成绩口径；后续会结合标化和先修课看冲稳保（不预测录取率）。`;
  }
  return `当前初筛候选池约 ${poolCount} 项（集中于 ${countries}），再补齐关键门槛会更准。`;
}

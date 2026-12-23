import { getData } from "../data";
import { parseBudgetMaxWan, parseGpa, parseLanguage, parseRegions } from "./slot-parser";
import { MUST_ASK_SLOTS } from "./state-machine";
import type { CitedProgramRef, PersonaSnapshot, SlotKey } from "./types";

function filterMatchingItems(slots: Partial<Record<SlotKey, string>>) {
  const { listItems } = getData();
  const wantRegs = parseRegions(slots.regions_pref ?? "");
  const tm = (slots.target_major ?? "").toLowerCase();
  const budgetMax = parseBudgetMaxWan(slots.budget ?? "");

  const filtered = listItems.filter((item) => {
    if (wantRegs.length > 0 && !wantRegs.includes(item.region as (typeof wantRegs)[number])) {
      return false;
    }
    if (tm && !/不确定|都可以|全部/.test(tm)) {
      const wantsFin = /金融|fin|mif/i.test(tm);
      const wantsEcon = /经济|econ/i.test(tm);
      const wantsMgmt = /管理|mim|商科交叉|战略/i.test(tm);
      const wantsBa = /分析|量化|ba\b|data|quant/i.test(tm);
      const wantsAcc = /会计|税务|acc/i.test(tm);
      const anySpecified = wantsFin || wantsEcon || wantsMgmt || wantsBa || wantsAcc;
      if (anySpecified) {
        const hit =
          (wantsFin && item.discipline.includes("金融")) ||
          (wantsEcon && item.discipline.includes("经济")) ||
          (wantsMgmt && item.discipline.includes("管理")) ||
          (wantsBa && (item.discipline.includes("分析") || item.discipline.includes("量化"))) ||
          (wantsAcc && item.discipline.includes("会计"));
        if (!hit) return false;
      }
    }
    // Preserve unknown-fee programs (tuitionWan === null) instead of silently dropping them
    if (
      budgetMax !== null &&
      budgetMax < 999 &&
      item.tuitionWan !== null &&
      item.tuitionWan > budgetMax + 8
    ) {
      return false;
    }
    return true;
  });

  return { totalPool: listItems.length, filtered, budgetMax, wantRegs };
}

/**
 * Returns up to `limit` real verified (or best-available) programs matching the
 * user's current slots so insights can cite verifiable program pages & URLs.
 */
export function getCitedProgramsForSlots(
  slots: Partial<Record<SlotKey, string>>,
  limit = 3
): CitedProgramRef[] {
  const { filtered } = filterMatchingItems(slots);
  const sorted = [...filtered].sort((a, b) => {
    const av = a.verificationStatus === "已核验" ? 1 : 0;
    const bv = b.verificationStatus === "已核验" ? 1 : 0;
    if (bv !== av) return bv - av;
    const af = a.tuitionWan !== null && a.tuitionWan > 0 ? 1 : 0;
    const bf = b.tuitionWan !== null && b.tuitionWan > 0 ? 1 : 0;
    return bf - af;
  });

  const picked: CitedProgramRef[] = [];
  const seenSchools = new Set<string>();
  for (const item of sorted) {
    if (seenSchools.has(item.schoolId)) continue;
    seenSchools.add(item.schoolId);
    picked.push({
      id: item.id,
      schoolName: item.schoolNameZh || item.schoolNameEn,
      name: item.name,
      tuitionDisplay: item.tuitionDisplay || "待核验",
      verificationStatus: item.verificationStatus,
      sourceUrl: item.sourceUrl || undefined,
    });
    if (picked.length >= limit) break;
  }
  return picked;
}

/**
 * Computes real shrinking candidate pool + MBTI-style 4-letter persona snapshot
 * from actual filled slots (100% deterministic baseline, optionally enriched by DeepSeek).
 */
export function computePersona(
  slots: Partial<Record<SlotKey, string>>,
  turnCount: number,
  llmPersona?: { title?: string; roast?: string },
  skippedSlots: SlotKey[] = []
): PersonaSnapshot {
  const { totalPool, filtered, budgetMax, wantRegs } = filterMatchingItems(slots);
  const poolCount = filtered.length;
  const regStr = slots.regions_pref ?? "";

  // Extract top representative countries/regions
  const countMap: Record<string, number> = {};
  for (const x of filtered.slice(0, 200)) {
    countMap[x.country] = (countMap[x.country] ?? 0) + 1;
  }
  const topCities = Object.entries(countMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k]) => k.replace("中国", ""));

  const parsedGpa = parseGpa(slots.gpa ?? "", slots.gpa_scale ?? "");
  const parsedLang = parseLanguage(`${slots.language ?? ""} ${slots.language_score ?? ""}`);

  // ── 4 MBTI-like axes (null until signal appears → shown as dashed "待解锁"!) ──
  // 1. Strategy: 稳妥 (0) ↔ 敢冲 (100)
  let strategy: number | null = null;
  if (slots.ranking_floor || slots.risk || parsedGpa) {
    strategy = 50;
    if (/前\s*50|G5|顶尖|名校|冲/i.test(`${slots.ranking_floor ?? ""} ${slots.risk ?? ""}`)) strategy = 82;
    else if (/保底|稳|不卡/.test(`${slots.ranking_floor ?? ""} ${slots.risk ?? ""}`)) strategy = 26;
    else if (parsedGpa && parsedGpa.pct >= 88) strategy = 72;
    else if (parsedGpa && parsedGpa.pct < 80) strategy = 38;
  }

  // 2. Focus: 专业对口 (0) ↔ 校名优先 (100)
  let focus: number | null = null;
  if (slots.target_major || slots.ranking_floor || slots.risk) {
    focus = 50;
    if (/校名|排名|档次|前\s*50/.test(`${slots.ranking_floor ?? ""} ${slots.risk ?? ""}`)) focus = 78;
    if (/专业对口|量化|纯金融|学术|读博/.test(`${slots.target_major ?? ""} ${slots.career_goal ?? ""} ${slots.risk ?? ""}`)) {
      focus = focus === 78 ? 56 : 24;
    }
  }

  // 3. City: 小镇 (0) ↔ 都市 (100)
  let city: number | null = null;
  const cityStr = `${slots.city_size_pref ?? ""} ${slots.car_need ?? ""} ${regStr}`;
  if (/大城市|都市|地铁|不开车|不需要开车|伦敦|纽约|香港|新加坡|上海|北京|悉尼|墨尔本/.test(cityStr)) city = 84;
  else if (/小镇|大学城|安静|开车/.test(cityStr)) city = 22;

  // 4. Pace: 早规划 (0) ↔ 当届冲 (100)
  let pace: number | null = null;
  if (slots.grade || slots.intake) {
    if (/大一|大二|2028|2029/.test(`${slots.grade ?? ""} ${slots.intake ?? ""}`)) pace = 20;
    else if (/大四|毕业|gap|2027/i.test(`${slots.grade ?? ""} ${slots.intake ?? ""}`)) pace = 80;
    else if (/大三/.test(slots.grade ?? "")) pace = 58;
  }

  const c1 = strategy === null ? "?" : strategy >= 50 ? "R" : "S";
  const c2 = focus === null ? "?" : focus >= 50 ? "B" : "M";
  const c3 = city === null ? "?" : city >= 50 ? "C" : "T";
  const c4 = pace === null ? "?" : pace >= 50 ? "A" : "P";
  const code = `${c1}-${c2}-${c3}-${c4}`;

  // Short catchy 2–5 char titles
  let title = "寻津新手";
  if (Object.keys(slots).length === 0) title = "待解锁";
  else if (/读博|直博|PhD/i.test(slots.career_goal ?? "")) title = "学术苗子";
  else if (budgetMax !== null && budgetMax <= 35) title = "精算省钱王";
  else if (/不开车|地铁|大城市/.test(cityStr) && wantRegs.includes("欧洲")) title = "都市派";
  else if (/大一|大二/.test(slots.grade ?? "")) title = "早鸟选手";
  else if (wantRegs.includes("香港") || wantRegs.includes("新加坡")) title = "港新急先锋";
  else if (wantRegs.includes("澳洲")) title = "澳新务实派";
  else if (wantRegs.includes("欧洲")) title = "欧陆清醒派";
  else if (c1 === "R" && c2 === "B") title = "冲校派";
  else if (c2 === "M") title = "硬核专业党";
  else if (c1 === "S") title = "稳健派";
  else if (/大三/.test(slots.grade ?? "")) title = "当季发力党";
  else title = "探索派";

  if (llmPersona?.title && llmPersona.title.trim().length >= 2 && llmPersona.title.trim().length <= 6) {
    title = llmPersona.title.trim();
  }

  // Crisp, punchy stamp tags
  const tags: string[] = [];
  if (parsedGpa) tags.push(`GPA ${parsedGpa.value}`);
  if (parsedLang.band === "7.0+") tags.push("语言达高线");
  else if (parsedLang.band === "未考") tags.push("语言待出分");
  if (/不开车|地铁|公交/.test(slots.car_need ?? "")) tags.push("不开车");
  if (budgetMax !== null && budgetMax < 999) tags.push(`${budgetMax}万内`);
  if (/头部|券商|投行|咨询/.test(slots.internships ?? "")) tags.push("实习加分");
  else if (!slots.internships || /^(暂时)?(没有|无)/.test(slots.internships.trim())) {
    if (Object.keys(slots).length >= 3) tags.push("实习待补");
  }
  if (/量化|分析|数/.test(`${slots.target_major ?? ""} ${slots.major ?? ""}`)) tags.push("量化路线");

  // Sharp, concise roast line
  let roast = "再聊一句，你的申研原型就快出来了。";
  if (Object.keys(slots).length >= 2) {
    if (tags.includes("不开车") && budgetMax !== null && budgetMax < 999) {
      roast = `想住地铁方便的城，又要卡住 ${budgetMax} 万预算——伦敦边角料可不少。`;
    } else if (parsedLang.band === "未考") {
      roast = "学校先挑着，但语言线才是第一道真门槛。";
    } else if (tags.includes("实习待补") && /金融|商|管理/.test(slots.target_major ?? "")) {
      roast = "分数底子还行，接下来最值钱的筹码是 1 段对口实习。";
    } else if (c1 === "R") {
      roast = "眼光高没毛病，关键得留好两张不慌的缓冲牌。";
    } else if (pace !== null && pace <= 30) {
      roast = "时间站在你这边，现在补一门先修课比临时刷题管用。";
    } else {
      roast = "底盘越来越清晰了，再补一个关键条件就能定初版名单。";
    }
  }
  if (llmPersona?.roast && llmPersona.roast.trim().length >= 4 && llmPersona.roast.trim().length <= 42) {
    roast = llmPersona.roast.trim();
  }

  const skippedSet = new Set(skippedSlots);
  const mustDone = MUST_ASK_SLOTS.every(
    (k) => Boolean(slots[k]) || skippedSet.has(k)
  );

  return {
    code,
    title,
    roast,
    tags: tags.slice(0, 4),
    axes: { strategy, focus, city, pace },
    poolCount,
    totalPool,
    topCities,
    stamped: mustDone || turnCount >= 12,
  };
}

import { getData } from "@/lib/data";
import type { PersonaSnapshot, SlotKey } from "./types";

/**
 * Computes real shrinking candidate pool + MBTI-style 4-letter persona snapshot
 * from actual filled slots (100% deterministic baseline, optionally enriched by DeepSeek).
 */
export function computePersona(
  slots: Partial<Record<SlotKey, string>>,
  turnCount: number,
  llmPersona?: { title?: string; roast?: string }
): PersonaSnapshot {
  const { listItems } = getData();
  const totalPool = listItems.length;

  // Real database filtering for live pool counter
  const regStr = slots.regions_pref ?? "";
  const wantRegs: string[] = [];
  if (/北美|美|加/.test(regStr)) wantRegs.push("北美");
  if (/欧|英|法|德|荷|瑞/.test(regStr)) wantRegs.push("欧洲");
  if (/港|HK/i.test(regStr)) wantRegs.push("香港");
  if (/大陆|国内|清北|中大/.test(regStr)) wantRegs.push("大陆");

  const tm = (slots.target_major ?? "").toLowerCase();
  const budgetM = (slots.budget ?? "").match(/(\d{2,3})/);
  const budgetMax = /30\s*万以内|30万内/.test(slots.budget ?? "")
    ? 30
    : /30[–-]50/.test(slots.budget ?? "")
      ? 50
      : /50[–-]80/.test(slots.budget ?? "")
        ? 80
        : budgetM
          ? parseInt(budgetM[1], 10)
          : null;

  const filtered = listItems.filter((item) => {
    if (wantRegs.length > 0 && !wantRegs.includes(item.region)) return false;
    if (tm && !/不确定/.test(tm)) {
      if (
        (tm.includes("金融") && !item.discipline.includes("金融")) &&
        (tm.includes("经济") && !item.discipline.includes("经济")) &&
        (tm.includes("管理") && !item.discipline.includes("管理")) &&
        (tm.includes("分析") && !item.discipline.includes("分析")) &&
        (tm.includes("会计") && !item.discipline.includes("会计"))
      ) {
        return false;
      }
    }
    if (budgetMax !== null && item.tuitionWan !== null && item.tuitionWan > budgetMax + 8) {
      return false;
    }
    return true;
  });

  const poolCount = Math.max(filtered.length, wantRegs.length || tm ? 12 : totalPool);

  // Extract top representative countries/regions
  const countMap: Record<string, number> = {};
  for (const x of filtered.slice(0, 120)) {
    countMap[x.country] = (countMap[x.country] ?? 0) + 1;
  }
  const topCities = Object.entries(countMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k]) => k.replace("中国", ""));

  // ── 4 MBTI-like axes (null until signal appears → shown as dashed "待解锁"!) ──
  // 1. Strategy: 稳妥 (0) ↔ 敢冲 (100)
  let strategy: number | null = null;
  if (slots.ranking_floor || slots.risk || slots.gpa) {
    strategy = 50;
    if (/前\s*50|G5|顶尖|名校|冲/i.test(`${slots.ranking_floor ?? ""} ${slots.risk ?? ""}`)) strategy = 82;
    else if (/保底|稳|不卡/.test(`${slots.ranking_floor ?? ""} ${slots.risk ?? ""}`)) strategy = 26;
    else if (/3\.7|3\.8|3\.9|88|90/.test(slots.gpa ?? "")) strategy = 72;
    else if (/3\.0|3\.1|3\.2|78/.test(slots.gpa ?? "")) strategy = 38;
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
  const cityStr = `${slots.city_size_pref ?? ""} ${slots.car_need ?? ""} ${slots.regions_pref ?? ""}`;
  if (/大城市|都市|地铁|不开车|不需要开车|伦敦|纽约|香港|上海|北京/.test(cityStr)) city = 84;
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

  // Short catchy 2–4 char titles (NO clunky long sentences!)
  let title = "寻津新手";
  if (Object.keys(slots).length === 0) title = "待解锁";
  else if (/读博|直博|PhD/i.test(slots.career_goal ?? "")) title = "学术苗子";
  else if (/30\s*万|省钱|紧/.test(slots.budget ?? "")) title = "精算省钱王";
  else if (/不开车|地铁|大城市/.test(cityStr) && /英|欧/.test(regStr)) title = "都市派";
  else if (/大一|大二/.test(slots.grade ?? "")) title = "早鸟选手";
  else if (/港|HK/i.test(regStr)) title = "港新急先锋";
  else if (/欧|法|德|荷/.test(regStr)) title = "欧陆清醒派";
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
  if (slots.gpa) tags.push(`GPA ${slots.gpa.replace(/[^0-9.]/g, "").slice(0, 4) || slots.gpa.slice(0, 6)}`);
  if (/雅思.*7|7\.0|7\.5|8/.test(`${slots.language ?? ""} ${slots.language_score ?? ""}`)) tags.push("雅思已过关");
  else if (/还没考|未考/.test(slots.language ?? "")) tags.push("语言待出分");
  if (/不开车|地铁|公交/.test(slots.car_need ?? "")) tags.push("不开车");
  if (budgetMax !== null) tags.push(`${budgetMax}万内`);
  if (/头部|券商|投行|咨询/.test(slots.internships ?? "")) tags.push("实习加分");
  else if (!slots.internships || /没有|无/.test(slots.internships)) {
    if (Object.keys(slots).length >= 3) tags.push("实习待补");
  }
  if (/量化|分析|数/.test(`${slots.target_major ?? ""} ${slots.major ?? ""}`)) tags.push("量化路线");

  // Sharp, concise roast line
  let roast = "再聊一句，你的申研原型就快出来了。";
  if (Object.keys(slots).length >= 2) {
    if (tags.includes("不开车") && budgetMax !== null) {
      roast = `想住地铁方便的城，又要卡住 ${budgetMax} 万预算——伦敦边角料可不少。`;
    } else if (/还没考/.test(slots.language ?? "")) {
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

  const mustDone = ["grade", "school", "major", "gpa", "language", "internships", "regions_pref", "target_major", "budget"]
    .every((k) => Boolean(slots[k as SlotKey]));

  return {
    code,
    title,
    roast,
    tags: tags.slice(0, 4),
    axes: { strategy, focus, city, pace },
    poolCount,
    totalPool,
    topCities,
    stamped: mustDone,
  };
}

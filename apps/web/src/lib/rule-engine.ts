import type {
  AtomicRule,
  CanonicalProgram,
  GateCheckItem,
  GateStatus,
  StandardizedTestOption,
  StudentProfile,
} from "./types";

function normalizeGpaTo4(gpa: number | null, scale: number | null): number | null {
  if (gpa === null || Number.isNaN(gpa)) return null;
  if (!scale || scale === 4 || scale === 4.0) return gpa <= 4.3 ? gpa : null;
  if (scale === 5 || scale === 5.0) return Math.min(4.0, +(gpa * 0.8).toFixed(2));
  if (scale === 100) {
    if (gpa >= 90) return 3.9;
    if (gpa >= 85) return 3.6;
    if (gpa >= 82) return 3.3;
    if (gpa >= 80) return 3.1;
    if (gpa >= 75) return 2.7;
    return 2.3;
  }
  return null;
}

function isUnknownText(txt: string): boolean {
  if (!txt) return true;
  const t = txt.trim();
  return /^(待核|待核验|官网未公开|未知|尚未公布|不适用)/.test(t) && t.length < 48;
}

interface ExamAcceptance {
  greGeneral: boolean;
  gmat: boolean;
  label: string;
}

export function parseAcceptedExamTypes(testText: string): ExamAcceptance {
  const segments = testText.split(/[，,；;。\n.]/);
  const pos = new Set<string>();
  const neg = new Set<string>();
  let genericGrePos = false;
  for (const seg of segments) {
    for (const m of seg.matchAll(/GRE\s+General|GRE\s+Subject|(?<!Subject\s)GRE|GMAT(?:\s+Focus)?/gi)) {
      const raw = m[0].replace(/\s+/g, " ");
      const tok = raw.startsWith("GMAT")
        ? "GMAT"
        : /subject/i.test(raw)
          ? "SUBJECT"
          : raw === "GRE"
            ? "GRE_GENERIC"
            : "GRE_GENERAL";
      const start = m.index!;
      const after = seg.slice(start + m[0].length, start + m[0].length + 32);
      const before = seg.slice(Math.max(0, start - 24), start);

      const unbracketedAfter = after.split(/[（(]/)[0];
      const postNeg =
        /^\s*(?:(?:scores?|成绩)\s*)?(?:(?:is|are)\s+)?(?:not\s+accepted|n\/a\b)/i.test(unbracketedAfter) ||
        /^\s*(?:不接受|不认可|不可替代|不可代替|不能替代)/.test(unbracketedAfter) ||
        /^\s*\(\s*(?:not accepted|n\/a)\s*\)/i.test(after) ||
        /^\s*（\s*(?:不接受|不认可)\s*）/.test(after);

      let lastKw: string | null = null;
      for (const km of before.matchAll(/不接受|不认可|未列|没有列出|接受|认可|必须提交|须提交|需提交|要求提交|提交|required/gi)) {
        lastKw = km[0];
      }
      const preSign = lastKw && /^(?:不接受|不认可|未列|没有列出)$/.test(lastKw) ? "neg" : null;

      const sign = postNeg || preSign === "neg" ? "neg" : "pos";
      if (sign === "neg") neg.add(tok);
      else if (tok === "GRE_GENERIC") genericGrePos = true;
      else pos.add(tok);
    }
  }

  if (neg.has("GRE_GENERIC")) neg.add("GRE_GENERAL");
  let greGeneral = (pos.has("GRE_GENERAL") || genericGrePos) && !neg.has("GRE_GENERAL");
  let gmat = pos.has("GMAT") && !neg.has("GMAT");

  if (/仅(?:接受|认可)?\s*GMAT|只(?:接受|认可)?\s*GMAT/i.test(testText)) greGeneral = false;
  if (/仅(?:接受|认可)?\s*GRE(?!\s*Subject)|只(?:接受|认可)?\s*GRE(?!\s*Subject)/i.test(testText)) gmat = false;

  if (!greGeneral && !gmat) {
    greGeneral = true;
    gmat = true;
  }

  const label =
    greGeneral && gmat
      ? pos.has("GRE_GENERAL")
        ? "GMAT 或 GRE General"
        : "GMAT 或 GRE"
      : gmat
        ? "GMAT"
        : pos.has("GRE_GENERAL")
          ? "GRE General"
          : "GRE";
  return { greGeneral, gmat, label };
}

function isConditionalTestWaiver(testText: string): boolean {
  if (!testText || testText.includes("勾选豁免")) return false;
  if (/不提供[^，。；]{0,6}豁免|未提及[^。；]{0,15}豁免|不接受[^。；]{0,10}豁免/i.test(testText)) return false;
  return /(?:\bunless\b|除非|符合豁免条件|(?:条件|全部)可?豁免|则[^。；]{0,8}(?<!不)豁免|仅[^。；]{1,28}可[^。；]{0,2}(?<!不)豁免|申请(?!表|者)[^。；]{0,12}?(?:豁免|waiver)|获批[^。；]{0,6}(?<!不)豁免|approved\s+waiver|test\s+waiver|[^不]可豁免|通常豁免|可获豁免|waiver)/i.test(
    testText
  );
}

type OptionalTestBranchKind =
  | "pure_optional"
  | "conditional_waiver"
  | "required_no_waiver"
  | "waiver_unknown";

function classifyOptionalTestPolicy(
  testText: string
): OptionalTestBranchKind {
  const noWaiver =
    /不提供[^，。；]{0,6}豁免|任何情况下不豁免|不可豁免[^）)]*$|不豁免任何/i.test(testText) &&
    !/(?:可|能)申请[^。；]{0,8}豁免|申请[^。；]{0,8}waiver|conditional/i.test(testText);
  const cleaned = testText.replace(/not\s+required|非必需|非强制/gi, "");
  const requiredInText =
    /必须|必需|须提交|需提交|强制|required|mandatory/i.test(cleaned);
  const explicitOptional = /可选|optional|不强制|非必需/i.test(testText);

  if (noWaiver || (requiredInText && !isConditionalTestWaiver(testText))) {
    return "required_no_waiver";
  }
  if (isConditionalTestWaiver(testText)) {
    return "conditional_waiver";
  }
  if (explicitOptional && !requiredInText) {
    return "pure_optional";
  }
  return "waiver_unknown";
}

function hasMatchingTestScore(
  testText: string,
  ev: StudentProfile["eligibility"]
): boolean {
  const hasGmat = ev.gmatScore !== null;
  const hasGre = ev.greScore !== null;
  const mentionsGmat = /GMAT/i.test(testText);
  const mentionsGre = /GRE/i.test(testText);
  if (mentionsGmat && !mentionsGre) return hasGmat;
  if (mentionsGre && !mentionsGmat) return hasGre;
  return hasGmat || hasGre;

}

export interface RuleEngineResult {
  hardRequirements: GateCheckItem[];
  mustImprove: GateCheckItem[];
  immutableLimits: GateCheckItem[];
  studentMissing: string[];
  programMissing: string[];
}

const TOEFL_NEW_NUM = "(?<![\\d.])(\\d(?:\\.\\d+)?)(?![\\d.])";
const TOEFL_NEW_KEYWORD =
  "(?:新制|新分制|新评分制|新评分|新托福|新版|new\\s+scale)";
const TOEFL_SUB_BEFORE_NUM = new RegExp(
  "(?:口语|写作|阅读|听力|单项|小分|各section|各小分|各部分|每部分|Speaking|Writing|Reading|Listening|section)[^0-9]{0,8}" +
    TOEFL_NEW_NUM +
    "$",
  "i"
);

function maskToeflNoise(text: string): string {
  return text
    .replace(/\d{4}\s*[-年/]\s*\d{1,2}\s*[-月/]\s*\d{1,2}\s*[日号]?/g, " @@D@@ ")
    .replace(/2026\s*年\s*1\s*月(?:\s*\d{1,2}\s*[日号])?/g, " @@D@@ ")
    .replace(/2026[-/]\d{1,2}[-/]\d{1,2}/g, " @@D@@ ")
    .replace(/1\s*[-–—~]\s*6\s*分?制?/g, " ")
    .replace(/0\s*[-–—~]\s*120\s*分?制?/g, " ")
    .replace(/满分\s*6(?:\.0)?/g, " ")
    .replace(/\/\s*(?:120|6)(?:\.0)?\b/g, " ")
    .replace(/120\s*分制/g, " ");
}

function validToeflNewCandidate(masked: string, match: RegExpExecArray): number | null {
  const v = parseFloat(match[1]);
  if (!(v >= 1 && v <= 6)) return null;
  const before = masked.slice(Math.max(0, match.index - 60), match.index);
  if (
    /(口语|写作|阅读|听力|单项|小分|Speaking|Writing|Reading|Listening|section|平均)\s*(?:不低于|最低|至少|≥|>=)?\s*$/i.test(
      before
    )
  ) {
    return null;
  }
  if (
    !/(TOEFL|托福)/i.test(
      masked.slice(Math.max(0, match.index - 150), match.index + match[0].length)
    )
  ) {
    return null;
  }
  return v;
}

/** Extract the TOEFL 1–6 new-scale overall minimum stated in admissions.english, if any. */
export function parseToeflNewScaleMin(eng: string): number | null {
  if (!eng || !/(TOEFL|托福)/i.test(eng)) return null;
  const m = maskToeflNoise(eng);
  let match: RegExpExecArray | null;

  const parenAfter = new RegExp(
    TOEFL_NEW_NUM +
      "\\s*[（(][^）)]{0,30}(?:新制|新分制|新评分制|新评分|新版|新托福)",
    "g"
  );
  while ((match = parenAfter.exec(m)) !== null) {
    const v = validToeflNewCandidate(m, match);
    if (v !== null) return v;
  }

  const kwFirst = new RegExp(TOEFL_NEW_KEYWORD + "[^0-9]{0,24}?" + TOEFL_NEW_NUM, "gi");
  while ((match = kwFirst.exec(m)) !== null) {
    if (TOEFL_SUB_BEFORE_NUM.test(match[0])) continue;
    const v = validToeflNewCandidate(m, match);
    if (v !== null) return v;
  }

  const dateAfterParen = new RegExp(
    TOEFL_NEW_NUM + "\\s*[（(]\\s*@@D@@\\s*(?:起|后|之后)[^）)]{0,10}[）)]",
    "g"
  );
  while ((match = dateAfterParen.exec(m)) !== null) {
    if (/(口语|写作|阅读|听力|section)/i.test(match[0])) continue;
    const before = m.slice(Math.max(0, match.index - 30), match.index);
    if (TOEFL_SUB_BEFORE_NUM.test(before)) continue;
    const v = validToeflNewCandidate(m, match);
    if (v !== null) return v;
  }

  const dateBeforeNum = new RegExp(
    "@@D@@\\s*(?:日\\s*)?(?:及之后|之后|起|后)[^0-9]{0,18}?" + TOEFL_NEW_NUM,
    "g"
  );
  while ((match = dateBeforeNum.exec(m)) !== null) {
    const tail = match[0];
    const afterNum = m.slice(
      match.index + match[0].length,
      match.index + match[0].length + 25
    );
    if (TOEFL_SUB_BEFORE_NUM.test(tail)) continue;
    if (
      /^\s*[、/，]\s*(?:口语|写作|阅读|听力|单项|各)/i.test(afterNum) &&
      !/总分/.test(tail)
    ) {
      continue;
    }
    if (!/最低\s*\d/.test(tail) && !/总/.test(tail) && !/≥|>=/.test(tail)) continue;
    const v = validToeflNewCandidate(m, match);
    if (v !== null) return v;
  }

  const zhCutoff = new RegExp(
    "(?:当日及之后考|此日起)[^0-9]{0,6}(?:≥\\s*)?" + TOEFL_NEW_NUM,
    "g"
  );
  while ((match = zhCutoff.exec(m)) !== null) {
    const before = m.slice(Math.max(0, match.index - 80), match.index);
    if (!/(托福|TOEFL)/i.test(before) || /平均/.test(before.slice(-20))) continue;
    const v = validToeflNewCandidate(m, match);
    if (v !== null) return v;
  }

  return null;
}

export function evaluateRulesDeterministic(
  program: CanonicalProgram,
  atomicRules: AtomicRule[],
  profile: StudentProfile
): RuleEngineResult {
  const gates: GateCheckItem[] = [];
  const studentMissing = new Set<string>();
  const programMissing = new Set<string>();
  const sids = program.provenance.sourceIds.slice(0, 3);
  const gateSourceIds = (categories: string[]): string[] => {
    const matched: string[] = [];
    for (const rule of atomicRules) {
      if (!categories.includes(rule.category)) continue;
      for (const sid of rule.sourceIds) {
        if (!matched.includes(sid)) matched.push(sid);
      }
    }
    if (matched.length === 0) return sids;
    return Array.from(new Set([...matched, ...sids])).slice(0, 3);
  };
  const ev = profile.eligibility;
  const comp = profile.competitiveness;
  const pref = profile.preferences;

  // 1. Degree / Direct Bachelor / Baoyan Route
  if (program.route.includes("推免") && !program.route.includes("统考")) {
    let status: GateStatus = "待核";
    let studentFact = "未填写推免状态";
    let nextStep: string | null = "在个人档案中确认你的推免资格预期";
    if (ev.baoyanStatus === "已获推免") {
      status = "符合";
      studentFact = "已获推免资格";
      nextStep = null;
    } else if (ev.baoyanStatus === "有望推免") {
      status = "待核";
      studentFact = "有望推免（待最终认定）";
      nextStep = "核对本院推免排名线与夏令营/预推免截点";
    } else if (ev.baoyanStatus === "走统考/境外") {
      status = "不符合";
      studentFact = "计划走统考或境外申请";
      nextStep = "改看同项目统考路径或境外网申项目";
    } else {
      studentMissing.add("推免资格状态");
    }
    gates.push({
      id: "route-baoyan",
      label: "招生渠道 · 推免资格",
      studentFact,
      projectBasis: `${program.route}（${program.admissions.majorRestriction.slice(0, 70) || "需具备推荐免试资格"}）`,
      status,
      alternativeNote: program.route.includes("统考") ? "该项目同时开放统考" : "不可替代：仅接收推免生",
      evidenceKind: "官网",
      sourceIds: sids,
      changeable: false,
      nextStep,
    });
  }

  // 2. Academic / GPA / UK Class Equivalent
  const gpaHard = program.admissions.gpaHard;
  const gpaRange =
    comp.gpaRange ?? (comp.gpa !== null ? { min: comp.gpa, max: comp.gpa } : null);
  const gpa4 = normalizeGpaTo4(comp.gpa, comp.gpaScale);
  const gpa4Min = gpaRange ? normalizeGpaTo4(gpaRange.min, comp.gpaScale) : null;
  const gpa4Max = gpaRange ? normalizeGpaTo4(gpaRange.max, comp.gpaScale) : null;
  const gpa4Range =
    gpa4Min !== null && gpa4Max !== null ? { min: gpa4Min, max: gpa4Max } : null;
  const pctRange = comp.gpaScale === 100 ? gpaRange : null;
  const gpaRangeLabel = comp.gpaRange
    ? comp.gpaRange.min === 0
      ? `<${comp.gpaRange.max}`
      : comp.gpaRange.max === 100
        ? `${comp.gpaRange.min}+`
        : `${comp.gpaRange.min}–${comp.gpaRange.max}`
    : null;
  const gpaStudentFact = gpaRange
    ? gpaRangeLabel
      ? `${gpaRangeLabel} / ${comp.gpaScale ?? "?"}（档位）`
      : `${comp.gpa} / ${comp.gpaScale ?? "?"}${gpa4 ? `（折算约 ${gpa4.toFixed(2)}/4.0）` : ""}`
    : "未填写 GPA";

  if (isUnknownText(gpaHard)) {
    programMissing.add("官方最低 GPA / 学位等级门槛");
    gates.push({
      id: "gpa-gate",
      label: "学术成绩 · GPA 门槛",
      studentFact: gpaStudentFact,
      projectBasis: gpaHard || "官网未明确公布最低 GPA 硬线",
      status: "待核",
      alternativeNote: null,
      evidenceKind: "待核",
      sourceIds: gateSourceIds(["学历"]),
      changeable: true,
      nextStep: "查阅官网最新录取细则；不可将往年均分当成硬线",
    });
    if (gpaRange === null) studentMissing.add("GPA 及满分制");
  } else {
    let status: GateStatus = "待核";
    let studentFact = gpaStudentFact;
    let nextStep: string | null = null;
    if (gpaRange === null) {
      studentMissing.add("GPA 及满分制");
      nextStep = "补充当前 GPA 与满分制，或提供均分百分制";
    } else if (/2:1|upper second|二等一/i.test(gpaHard)) {
      const ok =
        (gpa4Range !== null && gpa4Range.min >= 3.3) ||
        (pctRange !== null && pctRange.min >= 82);
      const borderlinePossible =
        (gpa4Range !== null && gpa4Range.max >= 3.0) ||
        (pctRange !== null && pctRange.max >= 78);
      status = ok ? "符合" : borderlinePossible ? "待核" : "不符合";
      nextStep =
        status === "不符合"
          ? "需关注学校名单分级要求或通过高标化/后续学期提分弥补"
          : status === "待核"
            ? "处于临界区间，需核对该校对中国大陆 985/211 的具体换算线"
            : null;
    } else if (/first class|一等荣誉/i.test(gpaHard)) {
      const ok =
        (gpa4Range !== null && gpa4Range.min >= 3.7) ||
        (pctRange !== null && pctRange.min >= 88);
      status = ok ? "符合" : "待核";
      nextStep = ok ? null : "核对该校对国内本科一等荣誉学位的换算口径";
    } else if (/无官方最低|整体评估|不设/.test(gpaHard)) {
      status = "符合";
    } else {
      const scoreMatches = Array.from(
        gpaHard.matchAll(/(\d\.\d{1,2})\s*(?:\/|\s*out of\s*)\s*4(?:\.0)?/gi)
      );
      const firstNumIdx = scoreMatches[0]?.index ?? -1;
      const gradIdx = gpaHard.search(/毕业|graduation|degree requirement/i);
      const noAdmissionMin =
        /未列最低|无官方.{0,4}最低|无申请.{0,4}最低|未设.{0,4}最低/.test(gpaHard);
      const isGraduationScore =
        gradIdx !== -1 &&
        ((firstNumIdx !== -1 && gradIdx < firstNumIdx) || noAdmissionMin);
      const isPreferredRef =
        /优先|建议|推荐|preferred|competitive/i.test(gpaHard);

      const connector =
        scoreMatches.length >= 2
          ? gpaHard.slice(
              (scoreMatches[0].index ?? 0) + scoreMatches[0][0].length,
              scoreMatches[1].index
            )
          : "";
      const isAndMulti = scoreMatches.length >= 2 && /且|\band\b/i.test(connector);
      const isOrMulti = scoreMatches.length >= 2 && /或|\bor\b/i.test(connector);
      const m = gpaHard.match(/(\d\.\d{1,2})\s*(?:\/|\s*out of\s*)?\s*4/i);
      if (isGraduationScore) {
        status = "待核";
        nextStep = "该分数为毕业要求，入学线需核对官网";
      } else if (isPreferredRef) {
        if (m && gpa4Range !== null) {
          const req = parseFloat(m[1]);
          status = gpa4Range.min >= req ? "符合" : "待核";
          nextStep =
            status === "待核"
              ? `约 ${req}/4.0 为优先/建议参考分而非硬性淘汰线，低于参考分仍可申请，需结合整体背景与竞争情况评估`
              : null;
        } else {
          status = "待核";
          nextStep = "需人工核对具体学校/院系换算口径";
        }
      } else if (isAndMulti && m && gpa4Range !== null) {
        const req = parseFloat(m[1]);
        const subReq = parseFloat(scoreMatches[1][1]);
        if (gpa4Range.max < req) {
          status = "不符合";
          nextStep = `官网要求约 ${req}/4.0，需评估后续提分或替代条件`;
        } else if (gpa4Range.min >= req) {
          const termLabel = /最近三个学期|三个学期/.test(gpaHard)
            ? "最近三个学期"
            : "最近学期";
          status = "待核";
          nextStep = `累计 GPA 已达 ${req}/4.0，仍需补充最近学期成绩（${termLabel}要求 ≥ ${subReq}/4.0）后再判断`;
          studentMissing.add(`${termLabel} GPA 成绩`);
        } else {
          status = "待核";
          nextStep = "当前 GPA 档位跨过门槛，请补充准确成绩与满分制";
        }
      } else if (isOrMulti && m && gpa4Range !== null) {
        const req = parseFloat(m[1]);
        const altReq = parseFloat(scoreMatches[1][1]);
        if (gpa4Range.min >= req) {
          status = "符合";
          nextStep = null;
        } else {
          const hasLastTwoYears = /最后两年|last two years/i.test(gpaHard);
          status = "待核";
          nextStep = hasLastTwoYears
            ? `累计 GPA 未达 ${req}/4.0，可补充最后两年成绩（要求 ≥ ${altReq}/4.0）后再判断`
            : `当前 GPA 未达 ${req}/4.0，可补充另一项 GPA 条件成绩（参考线 ${altReq}/4.0）后再判断`;
          if (hasLastTwoYears) studentMissing.add("最后两年 GPA 成绩");
        }
      } else if (m && gpa4Range !== null) {
        const req = parseFloat(m[1]);
        status =
          gpa4Range.min >= req
            ? "符合"
            : gpa4Range.max < req
              ? "不符合"
              : "待核";
        nextStep =
          status === "不符合"
            ? `官网要求约 ${req}/4.0，需评估后续提分或替代条件`
            : status === "待核"
              ? "当前 GPA 档位跨过门槛，请补充准确成绩与满分制"
              : null;
      } else {
        status = "待核";
        nextStep = "需人工核对具体学校/院系换算口径";
      }
    }
    gates.push({
      id: "gpa-gate",
      label: "学术成绩 · GPA / 学位等级",
      studentFact,
      projectBasis: gpaHard.slice(0, 140),
      status,
      alternativeNote: program.admissions.gpaCompetitive
        ? `竞争参考（非硬线）：${program.admissions.gpaCompetitive.slice(0, 60)}`
        : null,
      evidenceKind: atomicRules.some((r) => r.category === "学历") ? "规则" : "官网",
      sourceIds: gateSourceIds(["学历"]),
      changeable: true,
      nextStep,
    });
  }

  // 3. English Language (IELTS / TOEFL overall + sub-score)
  const engText = program.admissions.english;
  const ieltsMin = program.admissions.ieltsMin;
  const ieltsSubMin = program.admissions.ieltsSubMin;
  const toeflMin = program.admissions.toeflMin;
  const toeflNewScaleMin = parseToeflNewScaleMin(engText);

  // Separate the admissions route from degree labels and training-track qualifiers.
  const examRoute = program.route
    .replace(/\s+/g, "")
    .replace(/^(?:仅|专硕|学硕|硕士|博士|本科|硕博连读)/, "")
    .replace(/(?:大类|转博培养|硕博连读|（硕博连读\d+年）)$/, "");
  const domesticExam = ["统考", "推免", "统考及推免", "推免及统考"].includes(examRoute);

  if (
    (program.teachingLanguage.includes("中文") || (!engText?.trim() && domesticExam)) &&
    !ieltsSubMin &&
    !ieltsMin &&
    !toeflMin &&
    !toeflNewScaleMin
  ) {
    gates.push({
      id: "english-gate",
      label: "语言要求",
      studentFact: ev.cet6Score ? `六级 ${ev.cet6Score}` : ev.ieltsOverall ? `雅思 ${ev.ieltsOverall}` : "未填写英语成绩",
      projectBasis: engText ? engText.slice(0, 140) : "未列出独立雅思或托福门槛，外语考核以当年招生通知为准",
      status: engText ? "待核" : "不适用",
      alternativeNote: null,
      evidenceKind: engText ? "官网" : "待核",
      sourceIds: gateSourceIds(["语言"]),
      changeable: true,
      nextStep: engText ? "核对六级/雅思/托福是否满足当年豁免线" : null,
    });
  } else if (!engText || isUnknownText(engText) || (program.hasApacDetails && !ieltsMin && !toeflMin)) {
    programMissing.add("官方英语成绩门槛（雅思/托福总分及单项）");
    gates.push({
      id: "english-gate",
      label: "语言要求 · 雅思 / 托福",
      studentFact: formatEnglishFact(ev),
      projectBasis: engText || "官网未公开或待核",
      status: "待核",
      alternativeNote: null,
      evidenceKind: "待核",
      sourceIds: gateSourceIds(["语言"]),
      changeable: true,
      nextStep: "待项目侧核实当年语言最低要求与豁免条件",
    });
  } else if (ieltsMin === null && toeflMin === null && hasNoHardEnglishMinimum(engText)) {
    const advisory = parseAdvisoryEnglishScores(engText);
    const advisoryParts: string[] = [];
    if (advisory.ielts !== null) advisoryParts.push(`IELTS ${advisory.ielts.toFixed(1)}`);
    if (advisory.toefl !== null) advisoryParts.push(`TOEFL ${advisory.toefl}`);
    const advisoryText = advisoryParts.length ? advisoryParts.join(" / ") : "见项目说明";
    const gapNotes: string[] = [];
    if (ev.ieltsOverall !== null && advisory.ielts !== null) {
      if (ev.ieltsOverall < advisory.ielts) {
        const gap = Math.round((advisory.ielts - ev.ieltsOverall) * 10) / 10;
        gapNotes.push(`当前雅思 ${ev.ieltsOverall} 低于建议 ${advisory.ielts.toFixed(1)}（差 ${gap} 分，仅作参考，非硬线缺口）`);
      } else {
        gapNotes.push(`当前雅思 ${ev.ieltsOverall} 已达建议参考 ${advisory.ielts.toFixed(1)}`);
      }
    }
    if (ev.toeflOverall !== null && advisory.toefl !== null) {
      if (ev.toeflOverall < advisory.toefl) {
        gapNotes.push(`当前托福 ${ev.toeflOverall} 低于建议 ${advisory.toefl}（仅作参考，非硬线缺口）`);
      } else {
        gapNotes.push(`当前托福 ${ev.toeflOverall} 已达建议参考 ${advisory.toefl}`);
      }
    }
    const hasScore = ev.ieltsOverall !== null || ev.toeflOverall !== null;
    if (!hasScore) studentMissing.add("语言成绩或豁免证明");
    // 无硬性最低分但文本仍区分提交义务与豁免资格，分数项与提交要求分开说明，
    // 已填成绩也保守判“待核”（待核对证明提交/豁免资格），不因建议分差距判“不符合”。
    const submissionNote = engText.includes("豁免")
      ? "提交要求：需提交语言成绩证明，或核对是否符合英语授课等豁免条件（无分数硬线）"
      : "提交要求：按项目要求提交语言证明（无分数硬线）";
    gates.push({
      id: "english-gate",
      label: "语言要求 · 雅思 / 托福",
      studentFact: formatEnglishFact(ev),
      projectBasis: engText.slice(0, 150),
      status: "待核",
      alternativeNote: `无硬性最低分；建议参考 ${advisoryText}（非硬门槛）${gapNotes.length ? `；${gapNotes.join("；")}` : ""}`,
      evidenceKind: atomicRules.some((r) => r.category === "语言") ? "规则" : "官网",
      sourceIds: sids,
      changeable: true,
      nextStep: hasScore
        ? `${submissionNote}${gapNotes.length ? `；${gapNotes.join("；")}` : `；建议参考 ${advisoryText}`}`
        : `${submissionNote}；建议参考 ${advisoryText}（非硬门槛）`,
    });
  } else {
    let status: GateStatus = "待核";
    let nextStep: string | null = null;
    const altNote =
      toeflMin && ieltsMin
        ? `接受替代：IELTS ${ieltsMin}${ieltsSubMin ? ` (单项 ${ieltsSubMin})` : ""} 或 TOEFL ${toeflMin}`
        : null;

    const ieltsRange =
      ev.ieltsOverall !== null
        ? ev.ieltsOverallRange ?? { min: ev.ieltsOverall, max: ev.ieltsOverall }
        : null;
    type LangOption = {
      status: GateStatus;
      nextStep: string | null;
      missing: string[];
    };
    let ieltsOption: LangOption | null = null;
    if (ieltsRange !== null && ieltsMin !== null) {
      const subScores = [
        ev.ieltsListening,
        ev.ieltsReading,
        ev.ieltsWriting,
        ev.ieltsSpeaking,
      ];
      const knownSubScores = subScores.filter((x): x is number => x !== null);
      const minSub = knownSubScores.length > 0 ? Math.min(...knownSubScores) : null;
      if (minSub !== null && ieltsSubMin !== null && minSub < ieltsSubMin) {
        const weakSubs = (
          [
            ["听力", ev.ieltsListening],
            ["阅读", ev.ieltsReading],
            ["写作", ev.ieltsWriting],
            ["口语", ev.ieltsSpeaking],
          ] as Array<[string, number | null]>
        ).filter((x): x is [string, number] => x[1] !== null && x[1] < ieltsSubMin);
        const detail = weakSubs.length
          ? weakSubs
              .map(([label, s]) => `${label} ${s} < ${ieltsSubMin}（低 ${+(ieltsSubMin - s).toFixed(1)}）`)
              .join("、")
          : `单项最低 ${minSub} < ${ieltsSubMin}`;
        ieltsOption = {
          status: "不符合",
          nextStep: `总分达标但${detail}，建议重考或单项重考`,
          missing: [],
        };
      } else if (ieltsRange.max < ieltsMin) {
        ieltsOption = {
          status: "不符合",
          nextStep: `雅思总分最高 ${ieltsRange.max} < ${ieltsMin}，需补考至目标线以上`,
          missing: [],
        };
      } else if (ieltsRange.min < ieltsMin) {
        ieltsOption = {
          status: "待核",
          nextStep: `当前雅思档位跨过 ${ieltsMin} 门槛，请补充准确总分`,
          missing: ["准确雅思总分"],
        };
      } else if (ieltsSubMin !== null && knownSubScores.length < 4) {
        ieltsOption = {
          status: "待核",
          nextStep: `雅思总分已达 ${ieltsMin}，请补填听/说/读/写单项确认是否均 ≥ ${ieltsSubMin}`,
          missing: ["雅思四个单项成绩"],
        };
      } else {
        ieltsOption = { status: "符合", nextStep: null, missing: [] };
      }
    }

    const toeflOption: LangOption | null = (() => {
      if (ev.toeflOverall === null) return null;
      const studentScale =
        ev.toeflScale == null || ev.toeflScale === "legacy"
          ? "legacy"
          : ev.toeflScale === "new"
            ? "new"
            : null;
      const targetMin =
        studentScale === "new"
          ? toeflNewScaleMin
          : studentScale === "legacy"
            ? toeflMin
            : null;
      if (studentScale === null) {
        return {
          status: "待核",
          nextStep: "请先确认托福成绩所属分制（旧制 0–120 或新制 1–6）后再核对门槛",
          missing: [],
        };
      }
      if (targetMin !== null) {
        if (studentScale === "new") {
          return ev.toeflOverall >= targetMin
            ? { status: "符合", nextStep: null, missing: [] }
            : {
                status: "不符合",
                nextStep: `托福新制总分 ${ev.toeflOverall} < ${targetMin}（1–6 分制），需继续刷分`,
                missing: [],
              };
        }
        const sectionMins = parseToeflSectionMinimums(engText);
        const specs = [
          ["阅读", ev.toeflReading, sectionMins.reading],
          ["听力", ev.toeflListening, sectionMins.listening],
          ["写作", ev.toeflWriting, sectionMins.writing],
          ["口语", ev.toeflSpeaking, sectionMins.speaking],
        ] as const;
        const hasSectionMin = specs.some(([, , min]) => min !== null);
        const below = specs.filter(([, score, min]) => min !== null && score !== null && score < min);
        const belowText = below.map(([, score, min]) => `${score} < ${min}`).join("；");
        const belowLabeled = below
          .map(([label, score, min]) => `${label} ${score} < ${min}，差 ${min! - score!} 分`)
          .join("；");
        const sectionLineText = specs
          .filter(([, , min]) => min !== null)
          .map(([label, , min]) => `${label} ${min}`)
          .join("、");
        if (ev.toeflOverall < targetMin) {
          return {
            status: "不符合",
            nextStep: `托福 ${ev.toeflOverall} < ${targetMin}，需继续刷分${belowLabeled ? `；${belowLabeled}` : ""}`,
            missing: [],
          };
        }
        if (!hasSectionMin) {
          return { status: "符合", nextStep: null, missing: [] };
        }
        if (below.length > 0) {
          return {
            status: "不符合",
            nextStep: `托福总分已达标，但单项未达标：${belowLabeled}`,
            missing: [],
          };
        }
        const missingLabels = specs
          .filter(([, score, min]) => min !== null && score === null)
          .map(([label]) => label);
        if (missingLabels.length > 0) {
          return {
            status: "待核",
            nextStep: `总分已达标（${ev.toeflOverall} ≥ ${targetMin}），四项仍待核对，请补填：${missingLabels.join("、")}；各单项要求：${sectionLineText}`,
            missing: ["托福四个单项成绩"],
          };
        }
        return { status: "符合", nextStep: null, missing: [] };
      }
      const targetLabel = studentScale === "new" ? "新制（1–6 分）" : "旧制（0–120）";
      const listedLine =
        studentScale === "new"
          ? toeflMin !== null
            ? `旧制 TOEFL ${toeflMin}`
            : null
          : toeflNewScaleMin !== null
            ? `新制 ${toeflNewScaleMin}（1–6 分）`
            : null;
      return {
        status: "待核",
        nextStep: listedLine
          ? `请确认托福成绩分制：你填写的是${targetLabel}成绩，该项目仅列${listedLine}，请按官网或 ETS 官方换算口径核对对应分制线`
          : `请确认托福成绩分制并查阅项目官网：未提取到该项目的${targetLabel}总分线，请按官网口径核对`,
        missing: [],
      };
    })();

    const routes = [ieltsOption, toeflOption].filter(
      (r): r is LangOption => r !== null
    );
    if (routes.length > 0) {
      if (routes.some((r) => r.status === "符合")) {
        status = "符合";
        nextStep = null;
      } else {
        const pendingRoutes = routes.filter((r) => r.status === "待核");
        const relevantRoutes = pendingRoutes.length > 0 ? pendingRoutes : routes;
        status = pendingRoutes.length > 0 ? "待核" : "不符合";
        const steps = relevantRoutes
          .map((r) => r.nextStep)
          .filter((x): x is string => x !== null);
        nextStep = steps.length > 0 ? Array.from(new Set(steps)).join("；") : null;
        for (const route of relevantRoutes) {
          for (const item of route.missing) studentMissing.add(item);
        }
      }
    } else if (ev.englishTest === "未考" || (ev.ieltsOverall === null && ev.toeflOverall === null)) {
      studentMissing.add("雅思/托福总分与单项成绩");
      status = "待核";
      nextStep = `请规划语言考试（参考门槛：${ieltsMin ? `IELTS ${ieltsMin}` : ""}${toeflMin ? ` / TOEFL ${toeflMin}` : ""}）`;
    } else {
      status = "待核";
      nextStep = "请核对项目是否接受你所持有的语言成绩类型";
    }

    gates.push({
      id: "english-gate",
      label: "语言要求 · 雅思 / 托福",
      studentFact: formatEnglishFact(ev),
      projectBasis: engText.slice(0, 150),
      status,
      alternativeNote: altNote,
      evidenceKind: atomicRules.some((r) => r.category === "语言") ? "规则" : "官网",
      sourceIds: gateSourceIds(["语言"]),
      changeable: true,
      nextStep,
    });
  }

  // 4. Standardized Tests (GMAT / GRE)
  const policy = program.admissions.testPolicy;
  const testText = program.admissions.standardizedTests;
  if (policy === "免除/不要求") {
    gates.push({
      id: "test-gate",
      label: "标化考试 · GMAT / GRE",
      studentFact: formatTestFact(ev),
      projectBasis: testText.slice(0, 140) || "官网明确不要求 GMAT / GRE",
      status: "不适用",
      alternativeNote: null,
      evidenceKind: "官网",
      sourceIds: gateSourceIds(["标化"]),
      changeable: true,
      nextStep: null,
    });
  } else if (policy === "可选/可豁免") {
    const kind = classifyOptionalTestPolicy(testText);
    const hasMatchScore = hasMatchingTestScore(testText, ev);
    let status: GateStatus = "不适用";
    let nextStep: string | null = null;
    let alternativeNote: string | null = "非硬性必交（明确可选提交）";

    if (kind === "pure_optional") {
      status = "不适用";
      nextStep = hasMatchScore
        ? "提交成绩后需按官网要求官方送分"
        : "可按竞争情况决定是否补充高分标化以增强竞争力";
    } else if (kind === "required_no_waiver") {
      status = hasMatchScore ? "符合" : "待核";
      alternativeNote = "文本显示必交且不提供豁免（与政策标签冲突，按必交口径处理）";
      if (!hasMatchScore) {
        studentMissing.add("GRE 或 GMAT 成绩");
        nextStep = "项目文本要求提交标化成绩且不提供豁免，当前未填写；正式申请前须补交并核对送分要求";
      } else {
        nextStep = "核对成绩有效期及官方送分要求";
      }
    } else if (kind === "conditional_waiver") {
      status = hasMatchScore ? "不适用" : "待核";
      alternativeNote = "满足豁免条件或提交认可考试成绩后可免硬性交标化";
      if (!hasMatchScore) {
        studentMissing.add("标化成绩或豁免条件核验");
        nextStep = "核实是否满足豁免条件并提交证明；若不满足须补交项目认可的标化成绩";
      } else {
        nextStep = "提交成绩或获批豁免后需按官网要求官方送分";
      }
    } else {
      status = hasMatchScore ? "不适用" : "待核";
      alternativeNote = "标化豁免条件或政策口径待核";
      if (!hasMatchScore) {
        studentMissing.add("标化成绩或豁免条件核验");
        nextStep = "豁免条件不明确且未提供标化成绩，请核对官网要求并补充成绩或豁免证明";
      } else {
        nextStep = "核对成绩有效期、接受类型及官方送分要求";
      }
    }

    gates.push({
      id: "test-gate",
      label: "标化考试 · GMAT / GRE",
      studentFact: formatTestFact(ev),
      projectBasis: testText.slice(0, 140),
      status,
      alternativeNote,
      evidenceKind: "官网",
      sourceIds: gateSourceIds(["标化"]),
      changeable: true,
      nextStep,
    });
  } else if (
    policy === "必需" &&
    parseTestOptionGroup(program.admissions).some((o) => o.optionType !== "exam")
  ) {
    const options = parseTestOptionGroup(program.admissions);
    const { examTypes, greAllowed, gmatAllowed } = requiredExamAccess(testText);
    const hasAcceptedScore =
      (greAllowed && ev.greScore !== null) ||
      (gmatAllowed && ev.gmatScore !== null);
    let examState: "met" | "pending" | "unmet" = "pending";
    let examDetail = "";
    if (hasAcceptedScore) {
      const checks = [
        ...(ev.greScore !== null && greAllowed ? [checkExamMinimums("GRE", testText, ev)] : []),
        ...(ev.gmatScore !== null && gmatAllowed ? [checkExamMinimums("GMAT", testText, ev)] : []),
      ];
      const failed = checks.filter((c) => c.below.length > 0);
      const pendingChecks = checks.filter((c) => c.missing.length > 0);
      const passingAlternative = checks.some(
        (c) => c.hasMinimum && c.below.length === 0 && c.missing.length === 0
      );
      if (failed.length > 0 && !passingAlternative) {
        examState = "unmet";
        examDetail = failed.flatMap((c) => c.below.map((item) => `${c.exam} ${item}`)).join("；");
      } else if (failed.length > 0 || pendingChecks.length > 0) {
        examState = "pending";
      } else {
        examState = "met";
      }
    }

    const nonExamLabels = options.filter((o) => o.optionType !== "exam").map((o) => o.label);
    const completedAlternative = ev.quantAssessmentCompleted === true ? nonExamLabels[0] : null;
    const allLabels = options.map((o) => o.label).join(" 或 ");
    let status: GateStatus = "待核";
    let nextStep: string;
    let alternativeNote: string;

    if (examState === "met" || completedAlternative !== null) {
      status = "符合";
      alternativeNote = "各路径为 OR 替代关系，任一可验证选项满足即符合";
      if (completedAlternative && examState !== "met") {
        nextStep = `已完成 ${completedAlternative}，无需再考 ${examTypes.label}；按项目要求提交完成凭证并核对后续材料`;
      } else if (completedAlternative) {
        nextStep = `已完成 ${completedAlternative} 且持有认可标化成绩，任选其一提交验证即可`;
      } else {
        nextStep = `已通过 ${examTypes.label} 成绩路径满足要求，无需再完成 ${nonExamLabels.join("、")}；核对成绩有效期及官方送分要求`;
      }
    } else {
      alternativeNote = "各路径为 OR 替代关系：任一选项完成即满足，当前均未确认完成";
      nextStep =
        examState === "unmet"
          ? `${examDetail}；但仍可选择其他替代路径（${nonExamLabels.join("、")}）或补交达标标化成绩，完成其中任意一项即可`
          : `该项目提供替代路径任选其一：${allLabels}（信息待补而非已不达标）；完成其中任意一项即可满足，无需同时参加所有路径`;
      studentMissing.add(`${allLabels}（任选其一）`);
    }

    gates.push({
      id: "test-gate",
      label: `标化门槛 · ${options.map((o) => o.label).join(" / ")}`,
      studentFact: formatTestFact(ev),
      projectBasis: testText.slice(0, 140),
      status,
      alternativeNote,
      evidenceKind: atomicRules.some((r) => r.category === "标化") ? "规则" : "官网",
      sourceIds: gateSourceIds(["标化"]),
      changeable: true,
      nextStep,
    });
  } else if (policy === "必需") {
    const examTypes = parseAcceptedExamTypes(testText);
    const gmatBlocked =
      /GMAT\s+(?:scores?\s+)?(?:is\s+|are\s+)?(?:not\s+accepted|n\/a)|(?:不接受|未列|不认可)[^。；\n]{0,12}GMAT|GMAT[^。；\n]{0,6}(?:不(?:接受|可替代|被接受)|n\/a)|仅(?:接受|认可)?\s*GRE|只(?:接受|认可)?\s*GRE/i.test(testText);
    const greBlocked =
      /GRE\s+(?:General\s+)?(?:scores?\s+)?(?:is\s+|are\s+)?(?:not\s+accepted|n\/a)|(?:不接受|未列|不认可)[^。；\n]{0,12}GRE(?!\s*Subject)|GRE[^。；\n]{0,6}(?:不(?:接受|可替代|被接受)|n\/a)|仅(?:接受|认可)?\s*GMAT|只(?:接受|认可)?\s*GMAT/i.test(testText);
    const greAllowed =
      examTypes.greGeneral ||
      (!greBlocked && !/GRE/i.test(testText) && !/GMAT\s*(?:必需|required)|(?:必须|须)\s*(?:提交)?\s*GMAT/i.test(testText));
    const gmatAllowed =
      examTypes.gmat ||
      (!gmatBlocked && !/GMAT/i.test(testText) && !/GRE\s*(?:必需|required)|(?:必须|须)\s*(?:提交)?\s*GRE/i.test(testText));
    const hasAcceptedScore =
      (greAllowed && ev.greScore !== null) ||
      (gmatAllowed && ev.gmatScore !== null);
    const hasAnyScore = ev.gmatScore !== null || ev.greScore !== null;
    let status: GateStatus = hasAcceptedScore ? "符合" : "待核";
    let nextStep: string | null = hasAcceptedScore
      ? "核对成绩有效期及官方送分要求"
      : hasAnyScore
        ? `已填写的考试不能替代该项目接受的 ${examTypes.label}，需补交合格成绩并核对官方送分要求`
        : `该项目要求提交 ${examTypes.label}，当前未填写（信息待补而非已不达标）；正式申请前必须补交，请尽早安排备考与出分`;
    if (!hasAcceptedScore) {
      studentMissing.add(`${examTypes.label} 成绩`);
    } else {
      const checks = [
        ...(ev.greScore !== null && greAllowed ? [checkExamMinimums("GRE", testText, ev)] : []),
        ...(ev.gmatScore !== null && gmatAllowed ? [checkExamMinimums("GMAT", testText, ev)] : []),
      ];
      const failed = checks.filter((c) => c.below.length > 0);
      const pending = checks.filter((c) => c.missing.length > 0);
      if (failed.length > 0) {
        const gapText = failed
          .flatMap((c) => c.below.map((item) => `${c.exam} ${item}`))
          .join("；");
        const passingAlternative = checks.some(
          (c) => c.hasMinimum && c.below.length === 0 && c.missing.length === 0 && !failed.includes(c)
        );
        if (passingAlternative) {
          status = "待核";
          nextStep = `${gapText}；另有达到最低线的标化成绩，请核对使用其他合格考试途径及送分要求`;
        } else if (hasExplicitWaiverCondition(testText)) {
          status = "待核";
          nextStep = `${gapText}；项目文本列有豁免条件，请核对豁免资格或补充其他合格考试成绩`;
        } else {
          status = "不符合";
          nextStep = `${gapText}${/waiver|豁免/i.test(testText) ? "；如有已获豁免或其他合格考试成绩，请另行核对" : ""}`;
        }
      } else if (pending.length > 0) {
        status = "待核";
        nextStep = pending
          .map((c) => {
            const label = c.exam === "GRE" ? "GRE" : "GMAT";
            if (c.exam === "GRE") {
              for (const m of c.missing) studentMissing.add(`GRE ${m}成绩`);
            } else {
              studentMissing.add("GMAT 单项成绩");
            }
            return `请补充 ${label} ${c.missing.join("、")}成绩以核对单项最低要求（${c.minimumText}）`;
          })
          .join("；");
      }
    }
    gates.push({
      id: "test-gate",
      label: "标化考试 · GMAT / GRE",
      studentFact: formatTestFact(ev),
      projectBasis: testText.slice(0, 140),
      status,
      alternativeNote: null,
      evidenceKind: atomicRules.some((r) => r.category === "标化") ? "规则" : "官网",
      sourceIds: gateSourceIds(["标化"]),
      changeable: true,
      nextStep,
    });
  } else if (policy === "统考初试") {
    gates.push({
      id: "test-gate",
      label: "入学考核 · 全国统考初试",
      studentFact:
        ev.baoyanStatus === "已获推免" ? "已获推免（可关注推免通道）" : "需参加全国统考",
      projectBasis: testText.slice(0, 140) || "按全国硕士研究生招生考试科目考核",
      status: "待核",
      alternativeNote: null,
      evidenceKind: "官网",
      sourceIds: sids,
      changeable: true,
      nextStep: "核对当年初试科目与复试分数线",
    });
  } else {
    programMissing.add("GMAT / GRE 是否必交");
    gates.push({
      id: "test-gate",
      label: "标化考试 · GMAT / GRE",
      studentFact: formatTestFact(ev),
      projectBasis: testText || "待核",
      status: "待核",
      alternativeNote: null,
      evidenceKind: "待核",
      sourceIds: gateSourceIds(["标化"]),
      changeable: true,
      nextStep: "核实项目官网对标化考试的最新要求",
    });
  }

  // 5. Undergraduate Major & Prerequisites
  const majText = program.admissions.majorRestriction;
  const preText = program.admissions.prerequisites;
  if (majText && !isUnknownText(majText)) {
    const anyMajor = /不限专业|任何专业|all disciplines|any major/i.test(majText);
    const hasPreReq = hasPrerequisiteRequirement(preText);
    const prereqSummary = hasPreReq ? summarizePrerequisiteRequirement(preText) : null;
    const prereqDetail = prereqSummary ?? `原文要求：${preText}`;
    gates.push({
      id: "major-gate",
      label: "本科专业与先修背景",
      studentFact: ev.major
        ? `${ev.major}${ev.prerequisites.length ? `（已修：${ev.prerequisites.slice(0, 4).join("、")}）` : ""}`
        : "未填写本科专业",
      projectBasis:
        anyMajor && hasPreReq
          ? `${majText}｜先修：${preText}`
          : `${majText}${preText ? `｜先修：${preText}` : ""}`.slice(0, 160),
      status: anyMajor && !hasPreReq ? "符合" : "待核",
      alternativeNote: anyMajor
        ? hasPreReq
          ? `本科专业不限；${prereqDetail}`
          : "官网明确不限本科专业"
        : null,
      evidenceKind: "官网",
      sourceIds: gateSourceIds(["先修"]),
      changeable: anyMajor || Boolean(preText),
      nextStep: anyMajor
        ? hasPreReq
          ? ev.prerequisites.length
            ? `请人工核对已修先修课程与要求的相关性；${prereqDetail}`
            : `请补填相关先修课程供人工核对；${prereqDetail}`
          : null
        : ev.major
          ? "由语义层进一步核对专业相关性与先修学分"
          : "填写本科专业及已修数理/经管核心课",
    });
    if (anyMajor && hasPreReq && ev.prerequisites.length === 0) {
      studentMissing.add("相关先修课程");
    }
    if (!ev.major) studentMissing.add("本科专业与先修课程清单");
  }

  // 6. Tuition Budget alignment check (informational, NOT admission gate)
  if (pref.budgetMaxWan !== null && program.tuition.minWan !== null) {
    const over = program.tuition.minWan > pref.budgetMaxWan;
    if (over) {
      gates.push({
        id: "budget-note",
        label: "个人预算边界（非录取门槛）",
        studentFact: `预算上限约 ¥${pref.budgetMaxWan}万`,
        projectBasis: `估算学费 ${program.tuition.display}`,
        status: "不符合",
        alternativeNote: "可核查奖学金、助学资助或低成本替代项目",
        evidenceKind: "推论",
        sourceIds: sids,
        changeable: true,
        nextStep: "确认总预算是否含生活费，或查询该项目奖学金政策",
      });
    }
  }

  // 7. Attach top atomic rules summary if EU has rich rules
  if (atomicRules.length > 0) {
    const keyCats = new Set(["学历", "语言", "标化", "先修", "志愿"]);
    const seenTitle = new Set<string>();
    for (const r of atomicRules) {
      if (!r.isAdmissionGate || !keyCats.has(r.category)) continue;
      if (seenTitle.has(r.title) || gates.length >= 9) continue;
      seenTitle.add(r.title);
      if (
        r.category === "语言" ||
        r.category === "学历" ||
        r.category === "标化"
      ) {
        continue; // Already synthesized cleanly above
      }
      gates.push({
        id: r.id,
        label: `${r.category} · ${r.title}`,
        studentFact:
          r.category === "先修" && ev.prerequisites.length > 0
            ? `已修：${ev.prerequisites.join("、")}`
            : "需结合成绩单逐项核对",
        projectBasis: r.detail.slice(0, 140),
        status: "待核",
        alternativeNote: r.alternativeGroup ? `存在替代选项（组 ${r.alternativeGroup}）` : null,
        evidenceKind: "规则",
        sourceIds: r.sourceIds.length ? r.sourceIds.slice(0, 3) : sids,
        changeable: true,
        nextStep: r.applicability ? `适用范围：${r.applicability}` : null,
      });
    }
  }

  if (program.verificationStatus !== "已核验") {
    programMissing.add("该项目处于「待核验」状态，请二次复核官网原页");
  }
  if (!program.admissions.deadlines || isUnknownText(program.admissions.deadlines)) {
    programMissing.add("2027/28 轮次具体截止日期");
  }

  const mustImprove = gates.filter((g) => g.status === "不符合" && g.changeable);
  const immutableLimits = gates.filter((g) => g.status === "不符合" && !g.changeable);

  return {
    hardRequirements: gates,
    mustImprove,
    immutableLimits,
    studentMissing: Array.from(studentMissing),
    programMissing: Array.from(programMissing),
  };
}

function hasNoHardEnglishMinimum(
  text: string,
  exam?: "ielts" | "toefl"
): boolean {
  const clauses = text.split(/[；;。\n]/).filter((c) => c.trim());
  const hasProgramMin = clauses.some(
    (c) =>
      (/(?:本项目|该项目|项目|专业)[^；;。]{0,15}(?:要求|最低)/.test(c) || /requires?\s+|minimum\s*(?:of\s*)?/i.test(c)) &&
      /(?:IELTS|雅思|TOEFL|托福)[^\d]{0,6}\d/i.test(c)
  );
  for (const c of clauses) {
    const m = c.match(
      /无硬性最低|无最低分要求|不设(?:全校)?最低分|没有最低分要求|no\s+(?:hard\s+|official\s+)?minimum\b/i
    );
    if (!m || m.index === undefined) continue;
    const before = c.slice(0, m.index);
    const ieltsBefore = /IELTS|雅思/i.test(before);
    const toeflBefore = /TOEFL|托福/i.test(before);
    const scope = toeflBefore && !ieltsBefore ? "toefl" : ieltsBefore && !toeflBefore ? "ielts" : null;
    if (exam && scope && scope !== exam) continue;
    if ((/全校/.test(c) || /university level/i.test(c)) && hasProgramMin) continue;
    return true;
  }
  return false;
}

function parseAdvisoryEnglishScores(text: string): { ielts: number | null; toefl: number | null } {
  let ielts: number | null = null;
  let toefl: number | null = null;
  const mi = text.match(/(?:IELTS|雅思)[^\d]{0,12}?(\d(?:\.\d)?)(?![\d.])/i);
  if (mi) {
    const v = parseFloat(mi[1]);
    if (v >= 4.5 && v <= 9) ielts = v;
  }
  const mt = text.match(/(?:TOEFL|托福)[^\d]{0,12}?(\d{2,3})(?!\d)/i);
  if (mt) {
    const v = parseInt(mt[1], 10);
    if (v >= 60 && v <= 120) toefl = v;
  }
  return { ielts, toefl };
}

function parseToeflSectionMinimums(text: string): {
  reading: number | null;
  listening: number | null;
  writing: number | null;
  speaking: number | null;
} {
  const mins = { reading: null as number | null, listening: null as number | null, writing: null as number | null, speaking: null as number | null };
  const label = "(?:阅读|听力|写作|口语|reading|listening|writing|speaking|[RLWS])";
  const strongRe = new RegExp(
    String.raw`(?:^|[^A-Za-z])(${label}(?:\s*(?:\/|、|和|与|及|,|，|and)\s*${label})*)\s*(?:分数)?\s*(?:≥|>=|至少|不低于|最低(?:要求)?)\s*(\d+(?:\.\d+)?)(?![\d.])`,
    "gi"
  );
  const codeRe = /(?:^|[^A-Za-z])([RLWS])\s*(\d+(?:\.\d+)?)(?![\d.])/g;
  const bareLabelRe = new RegExp(String.raw`(?:^|[^A-Za-z])(${label})\s*(\d+(?:\.\d+)?)(?![\d.])`, "gi");
  const skipRe = /平均|均分|班级画像|录取者|policy|目标分|入学后|第1学期|未设最低|无最低|不设最低/i;
  const hasOverallRe = /TOEFL(?:\s+iBT)?\s*(?:总分)?\s*(?:≥|>=|至少)?\s*\d{2,3}|托福(?:总分)?\s*\d{2,3}/i;

  const apply = (labelsText: string, value: number) => {
    for (const token of labelsText.match(new RegExp(label, "gi")) ?? []) {
      const lower = token.toLowerCase();
      if (token === "阅读" || lower === "reading" || token.toUpperCase() === "R") mins.reading = value;
      else if (token === "听力" || lower === "listening" || token.toUpperCase() === "L") mins.listening = value;
      else if (token === "写作" || lower === "writing" || token.toUpperCase() === "W") mins.writing = value;
      else if (token === "口语" || lower === "speaking" || token.toUpperCase() === "S") mins.speaking = value;
    }
  };

  for (const rawClause of text.split(/[；;。\n]/)) {
    if (!rawClause || skipRe.test(rawClause)) continue;
    const tIdx = rawClause.search(/toefl|托福/i);
    if (tIdx < 0) continue;
    const after = rawClause.slice(tIdx);
    const other = after.search(/ielts|雅思|pte|cael|duolingo|多邻国/i);
    const clause = other > 0 ? after.slice(0, other) : after;
    for (const match of clause.matchAll(strongRe)) {
      const value = Number(match[2]);
      if (Number.isInteger(value) && value <= 30) apply(match[1], value);
    }
    if (hasOverallRe.test(clause)) {
      for (const match of clause.matchAll(codeRe)) {
        const value = Number(match[2]);
        if (Number.isInteger(value) && value <= 30) apply(match[1], value);
      }
      for (const match of clause.matchAll(bareLabelRe)) {
        const value = Number(match[2]);
        if (Number.isInteger(value) && value <= 30) apply(match[1], value);
      }
    }
  }
  return mins;

}

function hasPrerequisiteRequirement(text: string): boolean {
  const t = text.trim();
  if (!t || isUnknownText(t)) return false;
  return !/^(?:无|不要求|无需)[^；;，,]{0,12}(?:先修|前置课程)(?:要求|门槛)?\s*(?:[。；;]|$)/.test(t);
}

function parsePrerequisiteCount(raw: string): number | null {
  if (/^\d+$/.test(raw)) return Number(raw);
  const map: Record<string, number> = {
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
  };
  return map[raw] ?? null;
}

function summarizePrerequisiteRequirement(text: string): string | null {
  const num = "(\\d+|[一二两三四五六七八九十]+)";
  const minMatch =
    text.match(new RegExp(`申请时至少完成\\s*${num}\\s*门`)) ??
    text.match(new RegExp(`至少完成\\s*${num}\\s*门`));
  if (!minMatch) return null;
  const minCount = parsePrerequisiteCount(minMatch[1]);
  if (minCount === null) return null;
  const scopeMatch = text.match(new RegExp(`${num}\\s*门(?:前置|先修)?课程`));
  const scopeCount = scopeMatch ? parsePrerequisiteCount(scopeMatch[1]) : null;
  const canMakeUp = text.includes("入学前") && text.includes("补修");
  const scopeText = scopeCount !== null ? `（${scopeCount} 门范围内）` : "";
  const makeupText = canMakeUp ? "，其余可入学前补修" : "";
  return `申请时至少 ${minCount} 门${scopeText}${makeupText}`;
}

function formatEnglishFact(ev: StudentProfile["eligibility"]): string {
  if (ev.ieltsOverall !== null) {
    const subs = [
      ev.ieltsListening !== null ? `L${ev.ieltsListening}` : null,
      ev.ieltsReading !== null ? `R${ev.ieltsReading}` : null,
      ev.ieltsWriting !== null ? `W${ev.ieltsWriting}` : null,
      ev.ieltsSpeaking !== null ? `S${ev.ieltsSpeaking}` : null,
    ].filter(Boolean);
    const ieltsFact = `IELTS ${ev.ieltsOverallRange ? `${ev.ieltsOverallRange.min}–${ev.ieltsOverallRange.max}（档位）` : ev.ieltsOverall}${subs.length ? ` (${subs.join("/")})` : ""}`;
    return ev.toeflOverall !== null ? `${ieltsFact} / TOEFL ${ev.toeflOverall}${ev.toeflScale === "new" ? "（新制）" : ""}` : ieltsFact;
  }
  if (ev.toeflOverall !== null)
    return `TOEFL ${ev.toeflOverall}${ev.toeflScale === "new" ? "（新制）" : ""}`;
  if (ev.cet6Score !== null) return `CET-6 ${ev.cet6Score}`;
  if (ev.englishTest === "未考") return "尚未参加语言考试";
  return "未填写语言成绩";
}

interface ExamMinimumCheck {
  exam: "GRE" | "GMAT";
  hasMinimum: boolean;
  below: string[];
  missing: string[];
  minimumText: string;
}

function extractExamText(text: string, exam: "GRE" | "GMAT"): string {
  const other = exam === "GRE" ? /\bGMAT\b/i : /\bGRE\b/i;
  const pattern = exam === "GRE" ? /\bGRE\b/gi : /\bGMAT\b/gi;
  return Array.from(text.matchAll(pattern))
    .map((m) => {
      const start = m.index ?? 0;
      const afterStart = start + m[0].length;
      const rest = text.slice(afterStart, afterStart + 240);
      const next = rest.search(other);
      return text.slice(start, next >= 0 ? afterStart + next : afterStart + 240);
    })
    .join("；");
}

function checkExamMinimums(
  exam: "GRE" | "GMAT",
  testText: string,
  ev: StudentProfile["eligibility"]
): ExamMinimumCheck {
  const source = extractExamText(testText, exam);
  const label = "(?:quantitative|quant|数学|Q|verbal|语文|V)";
  const sectionPattern = new RegExp(
    `(?:^|[^A-Za-z])(${label}(?:\\s*(?:和|与|及|、|\\/|,|，|and|\\+)\\s*${label})*)\\s*(?:各|均|分别)?\\s*(?:≥|>=|至少|最低(?:分数|分|要求)?|不低于|要求|minimum(?:\\s*score)?|at least|[:：=])?\\s*(\\d{1,3})(?!\\d)`,
    "gi"
  );
  const mins = { overall: null as number | null, quant: null as number | null, verbal: null as number | null };
  for (const match of source.matchAll(sectionPattern)) {
    const value = Number(match[2]);
    const end = (match.index ?? 0) + match[0].length;
    const tail = source.slice(end, end + 18);
    if (/^\s*(?:th|st|nd|rd)?\s*(?:percentile|百分位)|^\s*%/i.test(tail)) continue;
    const maxAllowed = exam === "GRE" ? 170 : 100;
    const minAllowed = exam === "GRE" ? 120 : 1;
    if (value < minAllowed || value > maxAllowed) continue;
    for (const token of match[1].match(new RegExp(label, "gi")) ?? []) {
      const lower = token.toLowerCase();
      if (token === "数学" || lower === "quantitative" || lower === "quant" || lower === "q") {
        mins.quant = mins.quant === null ? value : Math.min(mins.quant, value);
      } else if (token === "语文" || lower === "verbal" || lower === "v") {
        mins.verbal = mins.verbal === null ? value : Math.min(mins.verbal, value);
      }
    }
  }

  const overallPattern = exam === "GRE"
    ? /GRE(?:\s*(?:总分|overall|General))?\s*(?:≥|>=|至少|最低(?:总分|分数|分|要求)?|不低于|minimum(?:\s*score)?(?:\s*of)?|at least)[:：=]?\s*(\d{3})(?!\d)/gi
    : /GMAT(?:\s*(?:Focus(?:\s*Edition)?|General|新版|旧版|总分))?(?:\s*[（(](?:新版|旧版|Focus)[）)])?\s*(?:≥|>=|至少|最低(?:总分|分数|分|要求)?|不低于|minimum(?:\s*score)?(?:\s*of)?|at least)[:：=]?\s*(\d{3})(?!\d)/gi;
  const overallValues = Array.from(source.matchAll(overallPattern))
    .map((m) => Number(m[1]))
    .filter((v) => v >= 200 && v <= (exam === "GRE" ? 340 : 805));
  if (overallValues.length > 0) mins.overall = Math.min(...overallValues);

  const specs = [
    { label: "总分", min: mins.overall, value: exam === "GRE" ? ev.greScore : ev.gmatScore },
    { label: "数学", min: mins.quant, value: exam === "GRE" ? ev.greQuant : null },
    { label: "语文", min: mins.verbal, value: exam === "GRE" ? ev.greVerbal : null },
  ];
  const below = specs
    .filter((s) => s.min !== null && s.value !== null && s.value < s.min)
    .map((s) => `${s.label} ${s.value} < ${s.min}，差 ${s.min! - s.value!} 分`);
  const missing = specs
    .filter((s) => s.min !== null && s.value === null)
    .map((s) => s.label);
  return {
    exam,
    hasMinimum: specs.some((s) => s.min !== null),
    below,
    missing,
    minimumText: specs.filter((s) => s.min !== null).map((s) => `${s.label} ≥ ${s.min}`).join("、"),
  };
}

function hasExplicitWaiverCondition(text: string): boolean {
  return (
    text.includes("豁免") ||
    /(?:gpa|work experience|bachelor|degree|years?)[^.;。；]{0,40}(?:waiv|exempt)|(?:waiv|exempt)[^.;。；]{0,40}(?:gpa|work experience|bachelor|degree|years?)/i.test(text)
  );
}

export function parseTestOptionGroup(
  admissions: { standardizedTests: string; testOptions?: StandardizedTestOption[] }
): StandardizedTestOption[] {
  if (admissions.testOptions && admissions.testOptions.length > 0) {
    return admissions.testOptions;
  }
  const text = admissions.standardizedTests || "";
  const examLabel = parseAcceptedExamTypes(text).label;
  const m = text.match(/((?:[A-Za-z]{2,20}\s+)?Quantitative Assessment|量化测评|定量测评)/i);
  const orWithExam =
    /(?:或|or|either)[^。；]{0,25}(?:GRE|GMAT)|(GRE|GMAT)[^。；]{0,25}(?:或|or)/i.test(text);
  if (m && orWithExam) {
    return [
      { optionType: "assessment", label: m[1] },
      { optionType: "exam", label: examLabel },
    ];
  }
  return [{ optionType: "exam", label: examLabel }];
}

function requiredExamAccess(testText: string): {
  examTypes: ReturnType<typeof parseAcceptedExamTypes>;
  greAllowed: boolean;
  gmatAllowed: boolean;
} {
  const examTypes = parseAcceptedExamTypes(testText);
  const gmatBlocked =
    /GMAT\s+(?:scores?\s+)?(?:is\s+|are\s+)?(?:not\s+accepted|n\/a)|(?:不接受|未列|不认可)[^。；]{0,12}GMAT|GMAT[^。；]{0,6}(?:不(?:接受|可替代|被接受)|n\/a)|仅(?:接受|认可)?\s*GRE|只(?:接受|认可)?\s*GRE/i.test(testText);
  const greBlocked =
    /GRE\s+(?:General\s+)?(?:scores?\s+)?(?:is\s+|are\s+)?(?:not\s+accepted|n\/a)|(?:不接受|未列|不认可)[^。；]{0,12}GRE(?!\s*Subject)|GRE[^。；]{0,6}(?:不(?:接受|可替代|被接受)|n\/a)|仅(?:接受|认可)?\s*GMAT|只(?:接受|认可)?\s*GMAT/i.test(testText);
  const greAllowed =
    examTypes.greGeneral ||
    (!greBlocked && !/GRE/i.test(testText) && !/GMAT\s*(?:必需|required)|(?:必须|须)\s*(?:提交)?\s*GMAT/i.test(testText));
  const gmatAllowed =
    examTypes.gmat ||
    (!gmatBlocked && !/GMAT/i.test(testText) && !/GRE\s*(?:必需|required)|(?:必须|须)\s*(?:提交)?\s*GRE/i.test(testText));
  return { examTypes, greAllowed, gmatAllowed };
}

function formatTestFact(ev: StudentProfile["eligibility"]): string {
  const parts: string[] = [];
  if (ev.gmatScore !== null) parts.push(`GMAT ${ev.gmatScore}`);
  else if (ev.greScore !== null) {
    const subs = [
      ev.greQuant !== null ? `Q${ev.greQuant}` : null,
      ev.greVerbal !== null ? `V${ev.greVerbal}` : null,
    ].filter(Boolean);
    parts.push(`GRE ${ev.greScore}${subs.length ? ` (${subs.join("/")})` : ""}`);
  } else if (ev.standardizedTest === "未考") {
    parts.push("尚未参加标化考试");
  } else {
    parts.push("未填写标化成绩");
  }
  if (ev.quantAssessmentCompleted === true) parts.push("已完成 Quantitative Assessment");
  return parts.join("；");
}

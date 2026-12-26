import type {
  AtomicRule,
  CanonicalProgram,
  GateCheckItem,
  GateStatus,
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

export interface RuleEngineResult {
  hardRequirements: GateCheckItem[];
  mustImprove: GateCheckItem[];
  immutableLimits: GateCheckItem[];
  studentMissing: string[];
  programMissing: string[];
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
  const gpa4 = normalizeGpaTo4(comp.gpa, comp.gpaScale);
  const pct = comp.gpaScale === 100 ? comp.gpa : null;

  if (isUnknownText(gpaHard)) {
    programMissing.add("官方最低 GPA / 学位等级门槛");
    gates.push({
      id: "gpa-gate",
      label: "学术成绩 · GPA 门槛",
      studentFact:
        comp.gpa !== null ? `${comp.gpa} / ${comp.gpaScale ?? "?"}` : "未填写 GPA",
      projectBasis: gpaHard || "官网未明确公布最低 GPA 硬线",
      status: "待核",
      alternativeNote: null,
      evidenceKind: "待核",
      sourceIds: sids,
      changeable: true,
      nextStep: "查阅官网最新录取细则；不可将往年均分当成硬线",
    });
    if (comp.gpa === null) studentMissing.add("GPA 及满分制");
  } else {
    let status: GateStatus = "待核";
    let studentFact =
      comp.gpa !== null
        ? `${comp.gpa} / ${comp.gpaScale ?? "?"}${gpa4 ? `（折算约 ${gpa4.toFixed(2)}/4.0）` : ""}`
        : "未填写 GPA";
    let nextStep: string | null = null;
    if (comp.gpa === null) {
      studentMissing.add("GPA 及满分制");
      nextStep = "补充当前 GPA 与满分制，或提供均分百分制";
    } else if (/2:1|upper second|二等一/i.test(gpaHard)) {
      const ok =
        (gpa4 !== null && gpa4 >= 3.3) || (pct !== null && pct >= 82);
      const borderline =
        (gpa4 !== null && gpa4 >= 3.0) || (pct !== null && pct >= 78);
      status = ok ? "符合" : borderline ? "待核" : "不符合";
      nextStep =
        status === "不符合"
          ? "需关注学校名单分级要求或通过高标化/后续学期提分弥补"
          : status === "待核"
            ? "处于临界区间，需核对该校对中国大陆 985/211 的具体换算线"
            : null;
    } else if (/first class|一等荣誉/i.test(gpaHard)) {
      const ok =
        (gpa4 !== null && gpa4 >= 3.7) || (pct !== null && pct >= 88);
      status = ok ? "符合" : "待核";
      nextStep = ok ? null : "核对该校对国内本科一等荣誉学位的换算口径";
    } else if (/无官方最低|整体评估|不设/.test(gpaHard)) {
      status = "符合";
    } else {
      const m = gpaHard.match(/(\d\.\d{1,2})\s*(?:\/|\s*out of\s*)?\s*4/i);
      if (m && gpa4 !== null) {
        const req = parseFloat(m[1]);
        status = gpa4 >= req ? "符合" : "不符合";
        nextStep = status === "不符合" ? `官网要求约 ${req}/4.0，需评估后续提分或替代条件` : null;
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
      sourceIds: sids,
      changeable: true,
      nextStep,
    });
  }

  // 3. English Language (IELTS / TOEFL overall + sub-score)
  const engText = program.admissions.english;
  const ieltsMin = program.admissions.ieltsMin;
  const ieltsSubMin = program.admissions.ieltsSubMin;
  const toeflMin = program.admissions.toeflMin;

  if (program.teachingLanguage.includes("中文") && !ieltsMin && !toeflMin) {
    gates.push({
      id: "english-gate",
      label: "语言要求",
      studentFact: ev.cet6Score ? `六级 ${ev.cet6Score}` : ev.ieltsOverall ? `雅思 ${ev.ieltsOverall}` : "未填写英语成绩",
      projectBasis: engText ? engText.slice(0, 140) : "中文授课为主，具体英语线以院系推免/统考通知为准",
      status: engText ? "待核" : "不适用",
      alternativeNote: null,
      evidenceKind: engText ? "官网" : "待核",
      sourceIds: sids,
      changeable: true,
      nextStep: engText ? "核对六级/雅思/托福是否满足当年豁免线" : null,
    });
  } else if (!engText || isUnknownText(engText)) {
    programMissing.add("官方英语成绩门槛（雅思/托福总分及单项）");
    gates.push({
      id: "english-gate",
      label: "语言要求 · 雅思 / 托福",
      studentFact: formatEnglishFact(ev),
      projectBasis: engText || "官网未公开或待核",
      status: "待核",
      alternativeNote: null,
      evidenceKind: "待核",
      sourceIds: sids,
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

    if (ev.ieltsOverall !== null && ieltsMin !== null) {
      const subScores = [
        ev.ieltsListening,
        ev.ieltsReading,
        ev.ieltsWriting,
        ev.ieltsSpeaking,
      ].filter((x): x is number => x !== null);
      const minSub = subScores.length > 0 ? Math.min(...subScores) : null;
      if (ev.ieltsOverall >= ieltsMin) {
        if (ieltsSubMin !== null) {
          if (minSub === null) {
            status = "待核";
            studentMissing.add("雅思四个单项成绩");
            nextStep = `总分已达 ${ieltsMin}，请补填听/说/读/写单项确认是否均 ≥ ${ieltsSubMin}`;
          } else if (minSub >= ieltsSubMin) {
            status = "符合";
          } else {
            status = "不符合";
            nextStep = `总分达标但单项最低 ${minSub} < ${ieltsSubMin}，建议重考或单项重考`;
          }
        } else {
          status = "符合";
        }
      } else {
        status = "不符合";
        nextStep = `雅思总分 ${ev.ieltsOverall} < ${ieltsMin}，需补考至目标线以上`;
      }
    } else if (ev.toeflOverall !== null && toeflMin !== null) {
      status = ev.toeflOverall >= toeflMin ? "符合" : "不符合";
      nextStep =
        status === "不符合" ? `托福 ${ev.toeflOverall} < ${toeflMin}，需继续刷分` : null;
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
      sourceIds: sids,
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
      sourceIds: sids,
      changeable: true,
      nextStep: null,
    });
  } else if (policy === "可选/可豁免") {
    const hasScore = ev.gmatScore !== null || ev.greScore !== null;
    gates.push({
      id: "test-gate",
      label: "标化考试 · GMAT / GRE",
      studentFact: formatTestFact(ev),
      projectBasis: testText.slice(0, 140),
      status: hasScore ? "符合" : "待核",
      alternativeNote: "非硬性必交（可选提交或符合条件可豁免）",
      evidenceKind: "官网",
      sourceIds: sids,
      changeable: true,
      nextStep: hasScore ? null : "可按竞争情况决定是否补充高分标化以增强竞争力",
    });
  } else if (policy === "必需") {
    const hasScore = ev.gmatScore !== null || ev.greScore !== null;
    if (!hasScore) {
      studentMissing.add("GMAT 或 GRE 成绩");
    }
    gates.push({
      id: "test-gate",
      label: "标化考试 · GMAT / GRE",
      studentFact: formatTestFact(ev),
      projectBasis: testText.slice(0, 140),
      status: hasScore ? "符合" : "不符合",
      alternativeNote: null,
      evidenceKind: atomicRules.some((r) => r.category === "标化") ? "规则" : "官网",
      sourceIds: sids,
      changeable: true,
      nextStep: hasScore
        ? "核对成绩有效期及官方送分要求"
        : "该项目要求提交 GMAT 或 GRE，需尽早安排备考与出分",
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
      sourceIds: sids,
      changeable: true,
      nextStep: "核实项目官网对标化考试的最新要求",
    });
  }

  // 5. Undergraduate Major & Prerequisites
  const majText = program.admissions.majorRestriction;
  const preText = program.admissions.prerequisites;
  if (majText && !isUnknownText(majText)) {
    const anyMajor = /不限专业|任何专业|all disciplines|any major/i.test(majText);
    gates.push({
      id: "major-gate",
      label: "本科专业与先修背景",
      studentFact: ev.major
        ? `${ev.major}${ev.prerequisites.length ? `（已修：${ev.prerequisites.slice(0, 4).join("、")}）` : ""}`
        : "未填写本科专业",
      projectBasis: `${majText}${preText ? `｜先修：${preText}` : ""}`.slice(0, 160),
      status: anyMajor
        ? "符合"
        : ev.major
          ? "待核"
          : "待核",
      alternativeNote: anyMajor ? "官网明确不限本科专业" : null,
      evidenceKind: "官网",
      sourceIds: sids,
      changeable: anyMajor || Boolean(preText),
      nextStep: anyMajor
        ? null
        : ev.major
          ? "由语义层进一步核对专业相关性与先修学分"
          : "填写本科专业及已修数理/经管核心课",
    });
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
        sourceIds: r.sourceIds.length ? r.sourceIds : sids,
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

function hasNoHardEnglishMinimum(text: string): boolean {
  return /无硬性最低|无最低分要求|不设(?:全校)?最低分|没有最低分要求|no\s+(?:hard\s+|official\s+)?minimum\b/i.test(text);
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

function formatEnglishFact(ev: StudentProfile["eligibility"]): string {
  if (ev.ieltsOverall !== null) {
    const subs = [
      ev.ieltsListening !== null ? `L${ev.ieltsListening}` : null,
      ev.ieltsReading !== null ? `R${ev.ieltsReading}` : null,
      ev.ieltsWriting !== null ? `W${ev.ieltsWriting}` : null,
      ev.ieltsSpeaking !== null ? `S${ev.ieltsSpeaking}` : null,
    ].filter(Boolean);
    return `IELTS ${ev.ieltsOverall}${subs.length ? ` (${subs.join("/")})` : ""}`;
  }
  if (ev.toeflOverall !== null) return `TOEFL ${ev.toeflOverall}`;
  if (ev.cet6Score !== null) return `CET-6 ${ev.cet6Score}`;
  if (ev.englishTest === "未考") return "尚未参加语言考试";
  return "未填写语言成绩";
}

function formatTestFact(ev: StudentProfile["eligibility"]): string {
  if (ev.gmatScore !== null) return `GMAT ${ev.gmatScore}`;
  if (ev.greScore !== null)
    return `GRE ${ev.greScore}${ev.greQuant ? ` (Q${ev.greQuant})` : ""}`;
  if (ev.standardizedTest === "未考") return "尚未参加标化考试";
  return "未填写标化成绩";
}

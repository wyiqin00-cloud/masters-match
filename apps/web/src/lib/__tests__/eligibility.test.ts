import { describe, expect, it } from "vitest";
import { createDemoLingnanProfile, createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { assessEligibility, deriveCompetitiveness } from "../eligibility";
import { discoverPrograms, diagnoseProgram } from "../match-engine";
import { mergeAgentSlotsIntoProfile, mergeSandboxIntoProfile } from "../profile-sync";
import { evaluateRulesDeterministic } from "../rule-engine";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";
import type { CanonicalProgram, GateCheckItem } from "../types";

function makeProgram(
  admissions: Partial<CanonicalProgram["admissions"]> = {}
): CanonicalProgram {
  return {
    id: "test-program",
    schoolId: "test-school",
    schoolNameEn: "Test School",
    schoolNameZh: "测试学校",
    region: "欧洲",
    country: "英国",
    branch: "",
    kind: "master",
    name: "Test Program",
    nameZh: "测试项目",
    aliases: [],
    discipline: "金融与投资",
    disciplineRaw: "金融与投资",
    careerTracks: [],
    degreeType: "授课型",
    cultivationType: "全日制",
    route: "境外申请",
    unit: "",
    tracks: [],
    verificationStatus: "已核验",
    focusLevel: "",
    riskNotes: "",
    intake: "2027 秋",
    deadlineStatus: "开放中",
    durationText: "1 年",
    durationMonths: 12,
    campus: "",
    format: "全日制",
    teachingLanguage: "英文",
    stem: "",
    tuition: { minWan: null, maxWan: null, display: "待核", note: "" },
    tuitionRaw: "",
    admissions: {
      gpaHard: "3.3/4",
      gpaCompetitive: "",
      majorRestriction: "",
      prerequisites: "",
      english: "IELTS 7.5",
      ieltsMin: 7.5,
      ieltsSubMin: null,
      toeflMin: null,
      standardizedTests: "不要求",
      testPolicy: "免除/不要求",
      research: "",
      internship: "",
      recommendations: "",
      materials: "",
      deadlines: "2027-01-01",
      internationalEligibility: "",
      lingnanPrep: "",
      evidenceExcerpt: "",
      ...admissions,
    },
    curriculum: { overview: "", practicum: "", classProfile: "" },
    outcomes: {
      evidenceType: "",
      industries: "",
      roles: "",
      employers: "",
      regions: "",
      salary: "",
      summary: "",
    },
    provenance: { checkedAt: "", sourceUrl: "", sourceIds: [], ruleCount: 0, caseCount: 0 },
    events: [],
    lingnan: null,
  };
}

function hardGate(program: CanonicalProgram, profile: ReturnType<typeof createEmptyProfile>, id: string) {
  const gates = evaluateRulesDeterministic(program, [], profile).hardRequirements;
  return { gates, gate: gates.find((item) => item.id === id)! };
}

function gate(status: GateCheckItem["status"], label: string): GateCheckItem {
  return {
    id: label,
    label,
    studentFact: "",
    projectBasis: "",
    status,
    alternativeNote: null,
    evidenceKind: "待核",
    sourceIds: [],
    changeable: true,
    nextStep: null,
  };
}

describe("eligibility and competitiveness are separate", () => {
  it("derives 符合 / 不符合 / 待核验 from hard gates and lists requirements", () => {
    expect(
      assessEligibility([
        gate("符合", "GPA"),
        gate("待核", "语言成绩"),
        gate("待核", "先修课"),
      ])
    ).toEqual({ status: "待核验", unmet: [], pending: ["语言成绩", "先修课"] });

    expect(assessEligibility([gate("不符合", "语言成绩")])).toEqual({
      status: "不符合",
      unmet: ["语言成绩"],
      pending: [],
    });
    expect(assessEligibility([gate("符合", "GPA")])).toEqual({
      status: "符合",
      unmet: [],
      pending: [],
    });
  });

  it("never calls an unresolved hard-gate profile 相对稳妥", () => {
    const signals = {
      eligibilityCertainty: 0.95,
      experienceFit: 0.95,
      preferenceFit: 0.95,
    };
    expect(deriveCompetitiveness(signals, "符合")).toBe("相对稳妥");
    expect(deriveCompetitiveness(signals, "待核验")).toBe("匹配");
    expect(deriveCompetitiveness(signals, "不符合")).toBe("匹配");
  });

  it("shows pending requirements on highly-fit discover items and matches detail", async () => {
    const profile = createDemoLingnanProfile();
    const { active } = discoverPrograms(profile, { limit: 120 });
    const sample = active.find(
      (item) => item.tier === "高度适配" && item.pendingGates > 0
    );
    expect(sample).toBeTruthy();
    expect(sample!.eligibility.status).toBe("待核验");
    expect(sample!.eligibility.pending.length).toBe(sample!.pendingGates);
    expect(sample!.competitiveness).not.toBe("相对稳妥");

    for (const item of active) {
      if (item.eligibility.status !== "符合") {
        expect(item.competitiveness).not.toBe("相对稳妥");
      }
    }

    const report = await diagnoseProgram(sample!.program.id, profile, {
      useRemoteAI: false,
    });
    expect(report!.eligibility).toEqual(sample!.eligibility);
    expect(report!.competitiveness).toBe(sample!.competitiveness);
  });
});

describe("eligibility boundary regressions", () => {
  it("marks a 7.0+ IELTS band pending when the requirement is 7.5", () => {
    const program = makeProgram();
    const exact = createEmptyProfile();
    exact.eligibility.englishTest = "IELTS";
    exact.eligibility.ieltsOverall = 7.5;
    exact.competitiveness.gpa = 89;
    exact.competitiveness.gpaScale = 100;
    expect(hardGate(program, exact, "english-gate").gate.status).toBe("符合");

    const banded = mergeSandboxIntoProfile(createEmptyProfile(), {
      ...DEFAULT_SANDBOX_STATE,
      gpaBand: "85-90",
      language: "7.0+",
    });
    expect(hardGate(program, banded, "english-gate").gate.status).toBe("待核");
  });

  it("does not treat the midpoint of the 80-85 GPA band as an exact score", () => {
    const profile = mergeSandboxIntoProfile(createEmptyProfile(), {
      ...DEFAULT_SANDBOX_STATE,
      gpaBand: "80-85",
      language: "7.0+",
    });
    const program = makeProgram({ english: "IELTS 7", ieltsMin: 7 });
    expect(hardGate(program, profile, "gpa-gate").gate.status).toBe("待核");
  });

  it("does not make an explicitly optional GMAT a hard eligibility gap", () => {
    const profile = createEmptyProfile();
    profile.eligibility.englishTest = "IELTS";
    profile.eligibility.ieltsOverall = 7.5;
    profile.competitiveness.gpa = 90;
    profile.competitiveness.gpaScale = 100;
    const program = makeProgram({
      standardizedTests: "GMAT is optional",
      testPolicy: "可选/可豁免",
    });
    const { gates, gate } = hardGate(program, profile, "test-gate");
    expect(gate.status).toBe("不适用");
    expect(assessEligibility(gates).status).toBe("符合");
  });

  it("requires all four IELTS subscores before confirming a subscore gate", () => {
    const profile = createEmptyProfile();
    profile.eligibility.englishTest = "IELTS";
    profile.eligibility.ieltsOverall = 7.5;
    profile.eligibility.ieltsListening = 7.5;
    profile.competitiveness.gpa = 90;
    profile.competitiveness.gpaScale = 100;
    const program = makeProgram({ ieltsMin: 7, ieltsSubMin: 7 });
    expect(hardGate(program, profile, "english-gate").gate.status).toBe("待核");

    profile.eligibility.ieltsReading = 7;
    profile.eligibility.ieltsWriting = 6.5;
    profile.eligibility.ieltsSpeaking = 7;
    expect(hardGate(program, profile, "english-gate").gate.status).toBe("不符合");

    profile.eligibility.ieltsWriting = 7;
    expect(hardGate(program, profile, "english-gate").gate.status).toBe("符合");
  });

  it("treats unverified conditional test waivers as pending rather than optional", () => {
    const profile = createEmptyProfile();
    profile.eligibility.englishTest = "IELTS";
    profile.eligibility.ieltsOverall = 7.5;
    profile.competitiveness.gpa = 90;
    profile.competitiveness.gpaScale = 100;
    const program = makeProgram({
      standardizedTests:
        "GMAT required unless applicant has at least five years of relevant work experience",
      testPolicy: "可选/可豁免",
    });
    const { gates, gate } = hardGate(program, profile, "test-gate");
    expect(gate.status).toBe("待核");
    expect(assessEligibility(gates).status).toBe("待核验");

    const domesticWaiver = makeProgram({
      standardizedTests:
        "须提交 GMAT 或 GRE（5 年内有效）；仅在美国机构取得学士学位者可申请豁免（非美国本科不可豁免）",
      testPolicy: "可选/可豁免",
    });
    expect(hardGate(domesticWaiver, profile, "test-gate").gate.status).toBe("待核");

    profile.eligibility.gmatScore = 650;
    expect(hardGate(domesticWaiver, profile, "test-gate").gate.status).toBe("不适用");

    const optionalProgram = makeProgram({
      standardizedTests: "GMAT is optional",
      testPolicy: "可选/可豁免",
    });
    expect(hardGate(optionalProgram, createEmptyProfile(), "test-gate").gate.status).toBe("不适用");
  });

  it("flags a known failing IELTS subscore even when the overall band crosses the threshold", () => {
    const profile = createEmptyProfile();
    profile.eligibility.englishTest = "IELTS";
    profile.eligibility.ieltsOverall = 7.5;
    profile.eligibility.ieltsOverallRange = { min: 7, max: 9 };
    profile.eligibility.ieltsWriting = 6;
    const program = makeProgram({ ieltsMin: 7.5, ieltsSubMin: 7 });
    expect(hardGate(program, profile, "english-gate").gate.status).toBe("不符合");
  });

  it("handles Toronto MFE and Georgia Tech MSA policy/text conflicts conservatively", () => {
    const { programById } = getData();
    const toronto = programById.get("masters.reczz28mcAKhXwHC")!;
    const gtech = programById.get("masters.reczz28lQgITsZhW")!;
    expect(toronto.admissions.testPolicy).toBe("可选/可豁免");
    expect(gtech.admissions.testPolicy).toBe("必需");
    const gtechConflict: typeof gtech = {
      ...gtech,
      admissions: { ...gtech.admissions, testPolicy: "可选/可豁免" },
    };

    const empty = createEmptyProfile();
    const torontoEmpty = hardGate(toronto, empty, "test-gate");
    expect(torontoEmpty.gate.status).toBe("待核");
    expect(assessEligibility(torontoEmpty.gates).status).toBe("待核验");
    expect(
      evaluateRulesDeterministic(toronto, [], empty).studentMissing.length
    ).toBeGreaterThan(0);

    const gtechEmpty = hardGate(gtechConflict, empty, "test-gate");
    expect(gtechEmpty.gate.status).toBe("待核");
    expect(assessEligibility(gtechEmpty.gates).status).toBe("待核验");

    const withGre = createEmptyProfile();
    withGre.eligibility.greScore = 320;
    expect(hardGate(gtechConflict, withGre, "test-gate").gate.status).toBe("符合");
    expect(hardGate(gtech, withGre, "test-gate").gate.status).toBe("符合");
  });

  it("separates pure optional, conditional waiver, no waiver, and unknown waiver cases", () => {
    const profile = createEmptyProfile();
    profile.eligibility.englishTest = "IELTS";
    profile.eligibility.ieltsOverall = 7.5;
    profile.competitiveness.gpa = 90;
    profile.competitiveness.gpaScale = 100;

    const pureOpt = makeProgram({ testPolicy: "可选/可豁免", standardizedTests: "GMAT is optional" });
    expect(hardGate(pureOpt, profile, "test-gate").gate.status).toBe("不适用");

    const unknownWaiver = makeProgram({ testPolicy: "可选/可豁免", standardizedTests: "豁免条件以院系审核为准" });
    expect(hardGate(unknownWaiver, profile, "test-gate").gate.status).toBe("待核");

    const gmatRequiredUnless = makeProgram({
      testPolicy: "可选/可豁免",
      standardizedTests: "GMAT required unless applicant has at least five years of relevant work experience",
    });
    const onlyGre = createEmptyProfile();
    onlyGre.eligibility.greScore = 320;
    expect(hardGate(gmatRequiredUnless, onlyGre, "test-gate").gate.status).toBe("待核");

    const withGmat = createEmptyProfile();
    withGmat.eligibility.gmatScore = 650;
    expect(hardGate(gmatRequiredUnless, withGmat, "test-gate").gate.status).toBe("不适用");
  });

  it("combines IELTS and TOEFL alternative routes with OR semantics", () => {
    const program = makeProgram({
      english: "IELTS 7.5（单项不低于7）或 TOEFL 100",
      ieltsMin: 7.5,
      ieltsSubMin: 7,
      toeflMin: 100,
      testPolicy: "免除/不要求",
    });
    const profile = createEmptyProfile();
    profile.eligibility.englishTest = "IELTS";
    profile.eligibility.ieltsOverall = 6.5;
    profile.eligibility.ieltsListening = 6.5;
    profile.eligibility.ieltsReading = 6.5;
    profile.eligibility.ieltsWriting = 6;
    profile.eligibility.ieltsSpeaking = 6.5;
    profile.eligibility.toeflOverall = 105;
    profile.competitiveness.gpa = 90;
    profile.competitiveness.gpaScale = 100;

    const orPass = hardGate(program, profile, "english-gate");
    expect(orPass.gate.status).toBe("符合");
    expect(orPass.gate.nextStep).toBeNull();
    expect(assessEligibility(orPass.gates).status).toBe("符合");
    expect(evaluateRulesDeterministic(program, [], profile).studentMissing).not.toContain("雅思四个单项成绩");

    profile.eligibility.toeflOverall = 98;
    expect(hardGate(program, profile, "english-gate").gate.status).toBe("不符合");

    profile.eligibility.toeflOverall = 105;
    profile.eligibility.ieltsOverall = 7.5;
    profile.eligibility.ieltsOverallRange = { min: 7, max: 8 };
    profile.eligibility.ieltsWriting = 7;
    expect(hardGate(program, profile, "english-gate").gate.status).toBe("符合");

    profile.eligibility.ieltsListening = 7;
    profile.eligibility.ieltsReading = 7;
    profile.eligibility.ieltsSpeaking = 7;
    profile.eligibility.toeflOverall = 90;
    expect(hardGate(program, profile, "english-gate").gate.status).toBe("待核");
  });

  it("uses exact agent scores instead of stale sandbox ranges", () => {
    const banded = mergeSandboxIntoProfile(createEmptyProfile(), {
      ...DEFAULT_SANDBOX_STATE,
      gpaBand: "80-85",
      language: "7.0+",
    });
    const exact = mergeAgentSlotsIntoProfile(banded, {
      gpa: "85",
      gpa_scale: "100分制",
      language: "雅思 7.5",
    });
    const program = makeProgram();
    expect(hardGate(program, exact, "gpa-gate").gate.status).toBe("符合");
    expect(hardGate(program, exact, "english-gate").gate.status).toBe("符合");
  });
});

describe("domestic exam routes with unknown teaching language", () => {
  const emptyEnglish = { english: "", ieltsMin: null };
  it.each(["仅推免", "仅统考", "硕博连读统考", "硕博连读推免", "学硕统考大类",
    "学硕推免转博培养", "仅推免硕博连读", "推免及统考（硕博连读6年）", "专硕推免"])(
    "does not infer an IELTS requirement for %s", (route) => {
      const program = { ...makeProgram(emptyEnglish), route, teachingLanguage: "待核" };
      const result = evaluateRulesDeterministic(program, [], createEmptyProfile());
      expect(result.hardRequirements.find(g => g.id === "english-gate")?.status).toBe("不适用");
      expect(result.programMissing.join(" ")).not.toContain("官方英语成绩门槛");
    }
  );

  it("keeps unknown routes and explicit exam thresholds under review", () => {
    const profile = createEmptyProfile();
    const program = { ...makeProgram(emptyEnglish), route: "待核", teachingLanguage: "待核" };
    expect(hardGate(program, profile, "english-gate").gate.status).toBe("待核");
    for (const evidence of [{ ieltsMin: 7 }, { toeflMin: 90 }, { ieltsSubMin: 6 }, { english: "英语要求待核" }]) {
      const exam = { ...program, route: "仅统考", admissions: { ...program.admissions, ...evidence } };
      expect(hardGate(exam, profile, "english-gate").gate.status).not.toBe("不适用");
    }
  });
});

it("checks every catalog exam route without a standalone English threshold", () => {
  const profile = createEmptyProfile();
  const programs = getData().programs.filter(p =>
    /统考|推免/.test(p.route) && !p.admissions.english?.trim() &&
    !p.admissions.ieltsMin && !p.admissions.toeflMin && !p.admissions.ieltsSubMin
  );
  expect(programs.length).toBeGreaterThan(0);
  expect(programs.filter(p => hardGate(p, profile, "english-gate").gate.status !== "不适用").map(p => p.id)).toEqual([]);
});

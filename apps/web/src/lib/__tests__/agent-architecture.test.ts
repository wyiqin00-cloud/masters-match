import { describe, expect, it } from "vitest";
import {
  hasBannedFluff,
  hasFabricatedRate,
  sanitizeAgentText,
  sanitizeToolOutput,
  sanitizeUserInput,
} from "../agent/guardrails";
import {
  parseGpa,
  parseInternships,
  parseLanguage,
  parseTargetRegions,
  slotsToStudentProfile,
} from "../agent/profile-parser";
import { executeAgentTool } from "../agent/tools";
import { classifyProgramTier, deriveStudentStrengthSignals } from "../tiering";

describe("agent profile parser (P0-2)", () => {
  it("preserves explicit inline GPA scale such as 4.5/5", () => {
    expect(parseGpa("绩点排名前10%")).toEqual({ gpa: null, gpaScale: null });
    expect(parseGpa("绩点排名前10%，GPA 3.7/4")).toEqual({ gpa: 3.7, gpaScale: 4 });
    expect(parseGpa("4.5/5")).toEqual({ gpa: 4.5, gpaScale: 5 });
    expect(parseGpa("3.7 / 4.0")).toEqual({ gpa: 3.7, gpaScale: 4 });
    expect(parseGpa("88分")).toEqual({ gpa: 88, gpaScale: 100 });
  });

  it("extracts IELTS overall and per-skill or uniform subscores", () => {
    const uniform = parseLanguage("雅思 7.0", "单项不低于 6.5");
    expect(uniform.englishTest).toBe("IELTS");
    expect(uniform.ieltsOverall).toBe(7.0);
    expect(uniform.ieltsListening).toBe(6.5);
    expect(uniform.ieltsSpeaking).toBe(6.5);

    const perSkill = parseLanguage("IELTS 6.5 (L6.5 R7.0 W6.0 S6.0)");
    expect(perSkill.ieltsOverall).toBe(6.5);
    expect(perSkill.ieltsReading).toBe(7.0);
    expect(perSkill.ieltsWriting).toBe(6.0);
  });

  it("splits multiple internships and preserves explicit durations without guessing", () => {
    const items = parseInternships("中信证券行研 3个月；某咨询公司暑期；校内助研");
    expect(items).toHaveLength(3);
    expect(items[0].durationMonths).toBe(3);
    expect(items[0].quality).toBe("头部机构");
    expect(items[1].durationMonths).toBe(2);
    expect(items[2].durationMonths).toBeNull();
  });

  it("does not misclassify Singapore as North America", () => {
    expect(parseTargetRegions("考虑新加坡，想控制家庭负荷")).toEqual(["新加坡"]);
    expect(parseTargetRegions("想去香港读金融精英班")).toEqual(["香港"]);
    expect(parseTargetRegions("英港联申")).toEqual(["欧洲", "香港"]);
    expect(parseTargetRegions("英国/新加坡")).toEqual(["欧洲", "新加坡"]);
    expect(parseTargetRegions("香港、新加坡")).toEqual(["香港", "新加坡"]);
    expect(parseTargetRegions("美国/加拿大")).toEqual(["北美"]);
  });

  it("builds a complete StudentProfile from slots", () => {
    const profile = slotsToStudentProfile({
      school: "985高校",
      major: "金融学",
      gpa: "4.4/5.0",
      language: "雅思 7.0，小分 6.5",
      internships: "中金暑期实习 2个月；普华永道审计 3个月",
      regions_pref: "新加坡/英国",
      budget: "50-80万",
    });
    expect(profile.competitiveness.gpa).toBe(4.4);
    expect(profile.competitiveness.gpaScale).toBe(5);
    expect(profile.eligibility.ieltsOverall).toBe(7.0);
    expect(profile.eligibility.ieltsWriting).toBe(6.5);
    expect(profile.competitiveness.internships).toHaveLength(2);
    expect(profile.preferences.targetRegions).toEqual(["英国", "新加坡"]);
    expect(profile.preferences.budgetMaxWan).toBe(80);
  });
});

describe("unified tiering model (P1-1)", () => {
  it("separates hard-gate blockage from competition tier", () => {
    const strongStudent = deriveStudentStrengthSignals({
      undergradSchool: "中山大学",
      gpa: 91,
      gpaScale: 100,
      ieltsOverall: 7.5,
      internshipCount: 2,
    });
    const blocked = classifyProgramTier({
      schoolId: "university-of-warwick",
      qsRank: "QS 69",
      failedGates: 1,
      student: strongStudent,
    });
    expect(blocked.hardGateBlocked).toBe(true);
    expect(blocked.tier).toBe("冲刺");

    const openElite = classifyProgramTier({
      schoolId: "london-school-of-economics-and-political-science",
      qsRank: "QS 50",
      testPolicy: "可选",
      failedGates: 0,
      student: strongStudent,
    });
    expect(openElite.hardGateBlocked).toBe(false);
    expect(openElite.tier).toBe("匹配");
  });
});

describe("agent output guardrails (P1-2)", () => {
  it("blocks fabricated acceptance rates and banned fluff phrases", () => {
    expect(hasFabricatedRate("该项目录取率约 35%")).toBe(true);
    expect(hasFabricatedRate("这个背景稳录 LSE")).toBe(true);
    expect(hasBannedFluff("别慌，底子挺扎实的")).toBe(true);

    expect(sanitizeAgentText("你有 80% 上岸概率", "回退文案")).toBe("回退文案");
    expect(sanitizeAgentText("别慌，完全没关系", "回退文案")).toBe("回退文案");
    expect(sanitizeAgentText("先补齐雅思小分再申首轮。", "回退文案")).toBe(
      "先补齐雅思小分再申首轮。"
    );
    expect(sanitizeToolOutput("预计录取率约为 40%，请准备面试。")).toContain(
      "不预测录取概率"
    );
  });

  it("clamps oversized user input and strips control characters", () => {
    const out = sanitizeUserInput(`hello\u0000world ${"a".repeat(200)}`, 50);
    expect(out.length).toBe(50);
    expect(out).not.toContain("\u0000");
  });
});

describe("read-only agent tools (P0-1)", () => {
  it("searches real programs and verifies eligibility with sourceIds", () => {
    const found = executeAgentTool(
      "search_programs",
      { query: "LSE", region: "欧洲", limit: 3 },
      {}
    );
    expect(found.citedProgramIds.length).toBeGreaterThan(0);

    const pid = found.citedProgramIds[0];
    const detail = executeAgentTool("get_program_detail", { programId: pid }, {});
    expect(detail.payload.programId).toBe(pid);
    expect(Array.isArray(detail.payload.sourceIds)).toBe(true);

    const check = executeAgentTool(
      "check_eligibility",
      { programId: pid },
      { gpa: "3.7/4.0", language: "雅思 7.0，小分 6.5" }
    );
    expect(check.payload.programId).toBe(pid);
    expect(Array.isArray(check.payload.gates)).toBe(true);
  });
});

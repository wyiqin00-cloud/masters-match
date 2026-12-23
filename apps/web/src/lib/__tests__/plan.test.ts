import { describe, expect, it } from "vitest";
import {
  buildPlanProfile,
  buildPlanTodos,
  filterRecommendations,
  type PlanForm,
} from "../plan";
import type { DiagnosisReport, DiscoverResultItem } from "../types";

describe("plan flow helpers", () => {
  it("maps the homepage form into a StudentProfile", () => {
    const form: PlanForm = {
      school: "中山大学",
      gpa: "88",
      gpaScale: "100",
      language: "IELTS",
      langScore: "7.0",
      budgetWan: "50",
      targetMajor: "金融与投资",
    };
    const profile = buildPlanProfile(form);
    expect(profile.confirmed).toBe(true);
    expect(profile.eligibility.undergradSchool).toBe("中山大学");
    expect(profile.eligibility.englishTest).toBe("IELTS");
    expect(profile.eligibility.ieltsOverall).toBe(7.0);
    expect(profile.competitiveness.gpa).toBe(88);
    expect(profile.competitiveness.gpaScale).toBe(100);
    expect(profile.preferences.budgetMaxWan).toBe(50);
    expect(profile.preferences.careerDirections).toEqual(["金融与投资"]);

    const unknown = buildPlanProfile({
      ...form,
      school: "  ",
      language: "未考",
      langScore: "",
      targetMajor: "全部",
    });
    expect(unknown.eligibility.undergradSchool).toBeNull();
    expect(unknown.eligibility.englishTest).toBe("未考");
    expect(unknown.preferences.careerDirections).toEqual([]);
  });

  it("filters recommendations by target major only when one is chosen", () => {
    const items = [
      { program: { discipline: "金融与投资" } },
      { program: { discipline: "经济学" } },
    ] as DiscoverResultItem[];
    expect(filterRecommendations(items, "全部")).toHaveLength(2);
    expect(filterRecommendations(items, "金融与投资")).toHaveLength(1);
  });

  it("turns failed/pending gates and missing items into actionable todos", () => {
    const report = {
      mustImprove: [
        {
          id: "english-gate",
          label: "语言要求 · 雅思 / 托福",
          studentFact: "雅思 6.5",
          projectBasis: "",
          status: "不符合",
          alternativeNote: null,
          evidenceKind: "规则",
          sourceIds: [],
          changeable: true,
          nextStep: "需补考至目标线以上",
        },
      ],
      hardRequirements: [
        {
          id: "gpa-gate",
          label: "学术成绩 · GPA / 学位等级",
          studentFact: "88 / 100",
          projectBasis: "",
          status: "待核",
          alternativeNote: null,
          evidenceKind: "官网",
          sourceIds: [],
          changeable: true,
          nextStep: "需人工核对具体学校换算口径",
        },
        {
          id: "ok-gate",
          label: "已满足项",
          studentFact: "",
          projectBasis: "",
          status: "符合",
          alternativeNote: null,
          evidenceKind: "官网",
          sourceIds: [],
          changeable: true,
          nextStep: null,
        },
      ],
      pendingItems: {
        studentMissing: ["雅思四个单项成绩"],
        programMissing: ["官方申请截止日期"],
      },
    } as unknown as DiagnosisReport;

    const todos = buildPlanTodos("p1", report);
    expect(todos.map((t) => t.kind)).toEqual([
      "补齐",
      "核验",
      "补充信息",
      "核验",
    ]);
    expect(todos[0].detail).toBe("需补考至目标线以上");
    expect(todos.some((t) => t.label === "已满足项")).toBe(false);
  });
});

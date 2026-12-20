import { describe, it, expect } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { evaluateHomeFlow, summarizeEvaluationDiff } from "../home-flow/route-engine";

describe("HomeFlow route-engine acceptance invariants", () => {
  it("Scenario 1 & 2: empty/incomplete profile returns bounded guidance without faking certainty", () => {
    const empty = createEmptyProfile();
    const res = evaluateHomeFlow(empty);

    expect(res.knownFactsCount).toBe(0);
    expect(res.unknownHighlights.length).toBeGreaterThan(0);
    expect(res.routes.length).toBeGreaterThan(0);
    expect(res.routes.length).toBeLessThanOrEqual(3);
    for (const r of res.routes) {
      for (const p of r.programs) {
        expect(p.feasibility).not.toBe("已提供的信息满足已核对要求");
      }
    }
  });

  it("Scenario 4: future_phd keeps master programs rather than switching to direct PhD", () => {
    const p = createEmptyProfile();
    p.confirmed = true;
    p.eligibility.undergradSchool = "中山大学";
    p.eligibility.major = "经济学";
    p.goals = {
      targetDegree: "master_then_phd",
      primaryGoal: "future_phd",
      targetDisciplines: [],
      goalNote: null,
    };

    const res = evaluateHomeFlow(p);
    expect(res.routes.length).toBeGreaterThan(0);
    for (const route of res.routes) {
      for (const prog of route.programs) {
        expect(prog.kind).toBe("master");
      }
    }
  });

  it("Scenario 5: prefer_1yr does not exclude 2yr programs, while max_1yr enforces hard limit", () => {
    const base = createEmptyProfile();
    base.confirmed = true;
    base.eligibility.major = "金融学";
    base.constraints = {
      budgetWan: null,
      budgetScope: null,
      budgetStrictness: null,
      intake: null,
      excludedRegions: [],
      durationLimit: "prefer_1yr",
    };

    const preferRes = evaluateHomeFlow(base);
    expect(preferRes.routes.length).toBeGreaterThan(0);

    const strict = createEmptyProfile();
    strict.confirmed = true;
    strict.eligibility.major = "金融学";
    strict.constraints = {
      budgetWan: null,
      budgetScope: null,
      budgetStrictness: null,
      intake: null,
      excludedRegions: [],
      durationLimit: "max_1yr",
    };
    const strictRes = evaluateHomeFlow(strict);
    for (const route of strictRes.routes) {
      for (const prog of route.programs) {
        if (prog.durationMonths !== null) {
          expect(prog.durationMonths).toBeLessThanOrEqual(15);
        }
      }
    }
  });

  it("Fictional test user (SYSU Digital Economy, 83/100, ~30w, no language yet) gets relevant routes without fake rejections", () => {
    const p = createEmptyProfile();
    p.confirmed = true;
    p.eligibility.undergradSchool = "中山大学";
    p.eligibility.major = "数字经济";
    p.eligibility.academicStage = "大三";
    p.eligibility.englishTest = "未考";
    p.eligibility.prerequisites = ["概率统计", "Python"];
    p.competitiveness.gpa = 83;
    p.competitiveness.gpaScale = 100;
    p.competitiveness.internships = [
      {
        org: "数据分析实习",
        role: "实习生",
        durationMonths: 3,
        highlight: "数据分析",
        quality: "常规实习",
      },
    ];
    p.constraints = {
      budgetWan: 30,
      budgetScope: "total",
      budgetStrictness: "approx",
      intake: "2027 秋",
      excludedRegions: [],
      durationLimit: null,
    };
    p.goals = {
      targetDegree: "master",
      primaryGoal: "career_boost",
      targetDisciplines: [],
      goalNote: "希望探索数据相关工作",
    };

    const res = evaluateHomeFlow(p);
    expect(res.routes.length).toBeGreaterThanOrEqual(2);
    expect(res.routes.length).toBeLessThanOrEqual(3);
    expect(res.routes[0].id).toBe("quant_data");
    expect(res.profileSummary).toContain("中山大学");
    expect(res.profileSummary).toContain("数字经济");

    // Diff stays honest when unchanged
    const sameDiff = summarizeEvaluationDiff(res, res, "测试确认");
    expect(sameDiff.routesChanged).toBe(false);
    expect(sameDiff.summary).toContain("目前仍建议先看原来的路线");
  });
});

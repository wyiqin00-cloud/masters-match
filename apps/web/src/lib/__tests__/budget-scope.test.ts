import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { diagnoseProgram } from "../match-engine";
import { computeLocalHeuristic } from "../decision-provider";
import { mergeSandboxIntoProfile } from "../profile-sync";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";
import { evaluateSandbox } from "../agent/sandbox";
import { estimateAnnualLivingWan, estimateTotalCostWan } from "../agent/sandbox-shared";
import { findCityForSchool } from "../agent/cities";

function budgetStatus(report: NonNullable<Awaited<ReturnType<typeof diagnoseProgram>>>) {
  return report.goalFit.dimensions.find((d) => d.label === "学费预算");
}

describe("budget scope across sandbox and diagnosis", () => {
  const programId = "masters.eu-dfb273a7094d";

  it("keeps includeLiving when merging sandbox state into the profile", () => {
    const profile = mergeSandboxIntoProfile(createEmptyProfile(), {
      ...DEFAULT_SANDBOX_STATE,
      budgetWan: 20,
      includeLiving: true,
    });
    expect(profile.preferences.budgetMaxWan).toBe(20);
    expect(profile.preferences.budgetIncludeLiving).toBe(true);
  });

  it("compares total cost when includeLiving is on and tuition only when off", async () => {
    const base = createEmptyProfile();
    const tuitionOnly = mergeSandboxIntoProfile(base, {
      ...DEFAULT_SANDBOX_STATE,
      budgetWan: 20,
      includeLiving: false,
    });
    const withLiving = mergeSandboxIntoProfile(base, {
      ...DEFAULT_SANDBOX_STATE,
      budgetWan: 20,
      includeLiving: true,
    });

    const offReport = await diagnoseProgram(programId, tuitionOnly, {
      useRemoteAI: false,
    });
    const onReport = await diagnoseProgram(programId, withLiving, {
      useRemoteAI: false,
    });

    expect(budgetStatus(offReport!)?.status).toBe("契合");
    expect(budgetStatus(onReport!)?.status).toBe("权衡");
    expect(budgetStatus(onReport!)?.detail).toContain("含生活费");
  });

  it("marks total cost as 待核 when tuition cannot be estimated", async () => {
    const { programs } = getData();
    const pending = programs.find((p) => p.tuition.minWan === null);
    expect(pending).toBeTruthy();

    const profile = mergeSandboxIntoProfile(createEmptyProfile(), {
      ...DEFAULT_SANDBOX_STATE,
      budgetWan: 50,
      includeLiving: true,
    });
    const report = await diagnoseProgram(pending!.id, profile, {
      useRemoteAI: false,
    });
    expect(budgetStatus(report!)?.status).toBe("项目待核");
    expect(budgetStatus(report!)?.detail).toContain("总价待核");
  });

  it("uses total cost in heuristic preference fit when living is included", () => {
    const { programById } = getData();
    const program = programById.get("masters.eu-93fcb823af89");
    expect(program).toBeTruthy();
    expect(program!.tuition.minWan).toBeCloseTo(46.3, 5);
    const tuitionOnly = createEmptyProfile();
    tuitionOnly.preferences.budgetMaxWan = 50;
    tuitionOnly.preferences.budgetIncludeLiving = false;
    const withLiving = createEmptyProfile();
    withLiving.preferences.budgetMaxWan = 50;
    withLiving.preferences.budgetIncludeLiving = true;

    expect(computeLocalHeuristic(program!, tuitionOnly, []).preferenceFit).toBe(1);
    expect(computeLocalHeuristic(program!, withLiving, []).preferenceFit).toBe(0);
  });

  it("does not give a certain budget fit when duration is unknown", () => {
    const { programById } = getData();
    const program = programById.get("masters.eu-93fcb823af89")!;
    const profile = createEmptyProfile();
    profile.preferences.budgetMaxWan = 70;
    profile.preferences.budgetIncludeLiving = true;
    const unknownDuration = { ...program, durationMonths: null, durationText: "待核" };
    expect(computeLocalHeuristic(unknownDuration, profile, []).preferenceFit).toBeNull();
  });

  it("keeps budget pending visible in score and rationale when another preference matches", () => {
    const { programById } = getData();
    const program = programById.get("masters.eu-93fcb823af89")!;
    const profile = createEmptyProfile();
    profile.preferences.targetRegions = [program.region];
    profile.preferences.budgetMaxWan = 70;
    profile.preferences.budgetIncludeLiving = true;
    const unknownDuration = { ...program, durationMonths: null, durationText: "待核" };
    const signals = computeLocalHeuristic(unknownDuration, profile, []);
    expect(signals.preferenceFit).toBeLessThan(1);
    expect(signals.rationale).toContain("预算总价待核");
  });

  it("treats verified zero tuition as known zero in budget-only sandbox filtering", () => {
    const { listItems } = getData();
    const free = listItems.find((item) => item.id === "masters.eu-0211f8952309");
    expect(free?.tuitionWan).toBe(0);
    const result = evaluateSandbox({
      ...DEFAULT_SANDBOX_STATE,
      discipline: "全部",
      regionFilter: "全球",
      rankingFloor: 999,
      budgetWan: 50,
      includeLiving: false,
      rejectedIds: listItems.filter((item) => item.id !== free!.id).map((item) => item.id),
    });
    expect(result.matchedCount).toBe(1);
    expect(result.unknownFeeCount).toBe(0);
  });

  it("marks diagnosis total cost pending when program duration is unknown", async () => {
    const { programs } = getData();
    const pending = programs.find(
      (program) => program.durationMonths === null && program.tuition.minWan !== null
    );
    expect(pending).toBeTruthy();
    const profile = createEmptyProfile();
    profile.preferences.budgetMaxWan = 70;
    profile.preferences.budgetIncludeLiving = true;
    const report = await diagnoseProgram(pending!.id, profile, { useRemoteAI: false });
    expect(budgetStatus(report!)?.status).toBe("项目待核");
    expect(budgetStatus(report!)?.detail).toContain("学制");
    expect(budgetStatus(report!)?.detail).toContain("总价待核");
  });

  it("keeps unknown-duration totals out of definitive sandbox budget matches", () => {
    const { listItems } = getData();
    const target = listItems.find(
      (item) =>
        item.kind === "master" &&
        item.durationMonths === null &&
        item.tuitionWan !== null &&
        item.tuitionWan > 0 &&
        item.deadlineStatus !== "已截止"
    );
    expect(target).toBeTruthy();
    const result = evaluateSandbox({
      ...DEFAULT_SANDBOX_STATE,
      discipline: "全部",
      regionFilter: "全球",
      rankingFloor: 999,
      budgetWan: 70,
      includeLiving: true,
      rejectedIds: listItems.filter((item) => item.id !== target!.id).map((item) => item.id),
    });
    expect(result.matchedCount).toBe(0);
    expect(result.unknownFeeCount).toBe(1);
    expect(result.unknownFeeSamples[0]?.id).toBe(target!.id);
    expect(result.unknownFeeSamples[0]?.estimatedTotalWan).toBeNull();
  });

  it("prorates MIT DEDP 8-month living cost to 14.4 and passes a 40 万 living-inclusive budget everywhere", async () => {
    const id = "masters.reczz28lQgITsSC9";
    const { programById, listItems } = getData();
    const program = programById.get(id)!;
    const item = listItems.find((i) => i.id === id)!;
    expect(program.durationMonths).toBe(8);
    expect(program.tuition.minWan).toBeCloseTo(24, 5);

    const annual = estimateAnnualLivingWan(
      findCityForSchool(program.schoolId, program.country),
      program.country
    );
    expect(annual).toBeCloseTo(21.6, 5);
    const estimate = estimateTotalCostWan(program.tuition.minWan, annual, 8);
    expect(estimate.livingWan).toBeCloseTo(14.4, 5);
    expect(estimate.totalWan).toBeCloseTo(38.4, 5);

    const sandbox = evaluateSandbox({
      ...DEFAULT_SANDBOX_STATE,
      discipline: "全部",
      regionFilter: "全球",
      rankingFloor: 999,
      budgetWan: 40,
      includeLiving: true,
      rejectedIds: listItems.filter((i) => i.id !== id).map((i) => i.id),
    });
    expect(sandbox.matchedCount).toBe(1);
    expect(sandbox.overBudgetCount).toBe(0);

    const profile = createEmptyProfile();
    profile.preferences.budgetMaxWan = 40;
    profile.preferences.budgetIncludeLiving = true;
    const report = await diagnoseProgram(id, profile, { useRemoteAI: false });
    expect(budgetStatus(report!)?.status).toBe("契合");
    expect(budgetStatus(report!)?.detail).toContain("38.4");
    expect(computeLocalHeuristic(program, profile, []).preferenceFit).toBe(1);
    expect(item.durationMonths).toBe(8);
  });

  it("keeps a real 6-month program consistent across sandbox, detail and preferenceFit", async () => {
    const id = "masters.reczz28lQgITsdEJ";
    const { programById, listItems } = getData();
    const program = programById.get(id)!;
    expect(program.durationMonths).toBe(6);

    const annual = estimateAnnualLivingWan(
      findCityForSchool(program.schoolId, program.country),
      program.country
    );
    const estimate = estimateTotalCostWan(program.tuition.minWan, annual, 6);
    const total = estimate.totalWan!;
    expect(estimate.livingWan!).toBeLessThan(annual * 0.75 - 1e-6);

    const budget = Math.ceil(total);
    const sandbox = evaluateSandbox({
      ...DEFAULT_SANDBOX_STATE,
      discipline: "全部",
      regionFilter: "全球",
      rankingFloor: 999,
      budgetWan: budget,
      includeLiving: true,
      rejectedIds: listItems.filter((i) => i.id !== id).map((i) => i.id),
    });
    expect(sandbox.matchedCount).toBe(1);
    expect(sandbox.overBudgetCount).toBe(0);

    const profile = createEmptyProfile();
    profile.preferences.budgetMaxWan = budget;
    profile.preferences.budgetIncludeLiving = true;
    const report = await diagnoseProgram(id, profile, { useRemoteAI: false });
    expect(budgetStatus(report!)?.status).toBe("契合");
    expect(computeLocalHeuristic(program, profile, []).preferenceFit).toBe(1);
  });
});

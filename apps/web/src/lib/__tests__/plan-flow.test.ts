import { describe, expect, it } from "vitest";
import { createDemoLingnanProfile } from "../client-profile";
import { getData } from "../data";
import { diagnoseProgram, discoverPrograms } from "../match-engine";
import {
  buildPlanProfile,
  buildPlanTodos,
  createInitialPlanFlowState,
  filterRecommendations,
  getPlanDiagnosisView,
  gpaMaxForScale,
  isGpaInRange,
  isLanguageScoreInRange,
  planFlowReducer,
  validatePlanFormScores,
  type PlanDiscoverResult,
  type PlanFlowState,
  type PlanForm,
} from "../plan";
import type { DiagnosisReport } from "../types";

const validForm: PlanForm = {
  school: "中山大学",
  gpa: "3.8",
  gpaScale: "4.0",
  language: "IELTS",
  langScore: "7.5",
  budgetWan: "50",
  targetMajor: "全部",
};

function emptyReport(): DiagnosisReport {
  return {
    mustImprove: [],
    hardRequirements: [],
    pendingItems: { studentMissing: [], programMissing: [] },
  } as unknown as DiagnosisReport;
}

describe("score range, scale and step validation", () => {
  it("enforces 4.0/5.0/100 caps and rejects unsupported scales", () => {
    expect(gpaMaxForScale(4)).toBe(4.0);
    expect(gpaMaxForScale(5)).toBe(5.0);
    expect(gpaMaxForScale(100)).toBe(100);
    expect(gpaMaxForScale(4.3)).toBeNull();
    expect(gpaMaxForScale(0)).toBeNull();
    expect(gpaMaxForScale(null)).toBeNull();

    expect(isGpaInRange(4.0, 4)).toBe(true);
    expect(isGpaInRange(4.2, 4)).toBe(false);
    expect(isGpaInRange(4.8, 4.3)).toBe(false);
    expect(isGpaInRange(3.5, 0)).toBe(false);
    expect(isGpaInRange(3.5, null)).toBe(false);
    expect(isGpaInRange(5, 5)).toBe(true);
    expect(isGpaInRange(5.2, 5)).toBe(false);
  });

  it("enforces IELTS 0.5 steps and TOEFL integer steps", () => {
    expect(isLanguageScoreInRange("IELTS", 7.5)).toBe(true);
    expect(isLanguageScoreInRange("IELTS", 7.3)).toBe(false);
    expect(isLanguageScoreInRange("IELTS", 9.5)).toBe(false);
    expect(isLanguageScoreInRange("TOEFL", 100)).toBe(true);
    expect(isLanguageScoreInRange("TOEFL", 99.5)).toBe(false);

    expect(validatePlanFormScores({ ...validForm, gpa: "4.2" })).toBeTruthy();
    expect(validatePlanFormScores({ ...validForm, langScore: "7.3" })).toBeTruthy();
    expect(
      validatePlanFormScores({ ...validForm, language: "TOEFL", langScore: "99.5" })
    ).toBeTruthy();
  });

  it("rejects each invalid score case via the shared route validators", () => {
    expect(isGpaInRange(4.2, 4)).toBe(false);
    expect(isGpaInRange(3.5, 0)).toBe(false);
    expect(isLanguageScoreInRange("IELTS", 7.3)).toBe(false);
    expect(isLanguageScoreInRange("TOEFL", 99.5)).toBe(false);

    const ok = buildPlanProfile(validForm);
    expect(isGpaInRange(ok.competitiveness.gpa!, ok.competitiveness.gpaScale)).toBe(true);
    expect(isLanguageScoreInRange("IELTS", ok.eligibility.ieltsOverall!)).toBe(true);
  });
});

describe("subscore retention and targetMajor edit tracking", () => {
  it("only keeps IELTS subscores when both test type and overall score are unchanged", () => {
    const existing = createDemoLingnanProfile();
    existing.preferences.careerDirections = ["金融与投资", "商业分析"];
    const same = buildPlanProfile(
      { ...validForm, langScore: "7.0" },
      existing,
      { targetMajorEdited: false }
    );
    expect(same.eligibility.ieltsWriting).toBe(6.5);
    expect(same.eligibility.ieltsListening).toBe(7.5);
    expect(same.preferences.careerDirections).toEqual(["金融与投资", "商业分析"]);

    const raised = buildPlanProfile(
      { ...validForm, langScore: "8.0" },
      existing,
      { targetMajorEdited: false }
    );
    for (const k of ["ieltsListening", "ieltsReading", "ieltsWriting", "ieltsSpeaking"] as const) {
      expect(raised.eligibility[k]).toBeNull();
    }

    const switched = buildPlanProfile(
      { ...validForm, language: "TOEFL", langScore: "100" },
      existing,
      { targetMajorEdited: true, ...{} }
    );
    expect(switched.eligibility.toeflOverall).toBe(100);
    expect(switched.eligibility.ieltsOverall).toBeNull();
    expect(switched.eligibility.ieltsWriting).toBeNull();

    const editedMajor = buildPlanProfile(
      { ...validForm, targetMajor: "经济学" },
      existing,
      { targetMajorEdited: true }
    );
    expect(editedMajor.preferences.careerDirections).toEqual(["经济学"]);
  });
});

describe("planFlowReducer version isolation and failure expiry", () => {
  it("clears stale recommendations after edit + failed regenerate and ignores late responses", () => {
    let s = createInitialPlanFlowState();
    const formA = { ...validForm, school: "中山大学", gpa: "3.7" };
    const oldResult: PlanDiscoverResult = {
      active: [{ program: { id: "old-project" } } as PlanDiscoverResult["active"][number]],
    };

    s = planFlowReducer(s, { type: "discover_start", version: 1 });
    s = planFlowReducer(s, { type: "discover_success", version: 1, result: oldResult, savedForm: formA });
    expect(s.result?.active[0]?.program.id).toBe("old-project");

    s = planFlowReducer(s, { type: "toggle_todo", key: "todo-1" });
    s = planFlowReducer(s, { type: "diagnose_start", batchId: 1, roundVersion: s.roundVersion, ids: ["old-project"] });
    s = planFlowReducer(s, {
      type: "diagnose_complete",
      batchId: 1,
      roundVersion: s.roundVersion,
      results: [{ id: "old-project", report: emptyReport(), program: null }],
    });
    expect(s.reports["old-project"]).toBeTruthy();
    expect(s.checkedTodos["todo-1"]).toBe(true);

    // User edits form to B school and triggers a new request that returns HTTP 500
    s = planFlowReducer(s, { type: "form_edited" });
    expect(s.result).toBeNull();
    expect(s.reports).toEqual({});
    expect(s.checkedTodos).toEqual({});

    s = planFlowReducer(s, { type: "discover_start", version: 2 });
    // Late success from request 1 arriving after request 2 started must be ignored
    s = planFlowReducer(s, { type: "discover_success", version: 1, result: oldResult, savedForm: formA });
    expect(s.result).toBeNull();

    s = planFlowReducer(s, { type: "discover_failure", version: 2 });
    expect(s.result).toBeNull();
    expect(s.savedForm.school).toBe("中山大学");
    expect(s.reports).toEqual({});
    expect(s.failedDiagIds).toEqual([]);
  });

  it("marks failed retries as failed even if an old report were still present and hides zero-gap copy", () => {
    let s = createInitialPlanFlowState();
    s = planFlowReducer(s, { type: "discover_start", version: 1 });
    s = planFlowReducer(s, {
      type: "discover_success",
      version: 1,
      result: { active: [{ program: { id: "p1" } } as PlanDiscoverResult["active"][number]] },
      savedForm: validForm,
    });
    const round = s.roundVersion;

    s = planFlowReducer(s, { type: "diagnose_start", batchId: 1, roundVersion: round, ids: ["p1"] });
    s = planFlowReducer(s, {
      type: "diagnose_complete",
      batchId: 1,
      roundVersion: round,
      results: [{ id: "p1", report: emptyReport(), program: null }],
    });
    const okView = getPlanDiagnosisView(s.reports, s.failedDiagIds, "p1", null, false);
    expect(okView.failed).toBe(false);
    expect(okView.emptyText).toContain("没有发现需要补齐");

    // Retry fails with HTTP 500 (report null)
    s = planFlowReducer(s, { type: "diagnose_start", batchId: 2, roundVersion: round, ids: ["p1"] });
    s = planFlowReducer(s, {
      type: "diagnose_complete",
      batchId: 2,
      roundVersion: round,
      results: [{ id: "p1", report: null, program: null }],
    });
    expect(s.failedDiagIds).toContain("p1");
    const failView = getPlanDiagnosisView(s.reports, s.failedDiagIds, "p1", null, false);
    expect(failView.failed).toBe(true);
    expect(failView.todos.length).toBeGreaterThan(0);
    expect(failView.emptyText ?? "").not.toContain("没有发现需要补齐");

    // Even if an old report object remains in the map alongside failedDiagIds
    const viewWithStaleReport = getPlanDiagnosisView(
      { p1: emptyReport() },
      ["p1"],
      "p1",
      null,
      false
    );
    expect(viewWithStaleReport.failed).toBe(true);
    expect(viewWithStaleReport.emptyText ?? "").not.toContain("没有发现需要补齐");
    expect(viewWithStaleReport.todos.some((t) => t.label.includes("待重试"))).toBe(true);
  });

  it("ignores superseded same-program batches and stale-round diagnoses", () => {
    let s = createInitialPlanFlowState();
    s = planFlowReducer(s, { type: "discover_start", version: 1 });
    s = planFlowReducer(s, {
      type: "discover_success",
      version: 1,
      result: { active: [] },
      savedForm: validForm,
    });
    const round = s.roundVersion;

    s = planFlowReducer(s, { type: "diagnose_start", batchId: 1, roundVersion: round, ids: ["p1"] });
    s = planFlowReducer(s, { type: "diagnose_start", batchId: 2, roundVersion: round, ids: ["p1"] });
    // Older batch 1 completes after batch 2 started: ignored
    s = planFlowReducer(s, {
      type: "diagnose_complete",
      batchId: 1,
      roundVersion: round,
      results: [{ id: "p1", report: emptyReport(), program: null }],
    });
    expect(s.reports["p1"]).toBeUndefined();

    // Start a new recommendation round, then an old-round diagnosis completes: ignored
    s = planFlowReducer(s, { type: "discover_start", version: 2 });
    s = planFlowReducer(s, {
      type: "diagnose_complete",
      batchId: 2,
      roundVersion: round,
      results: [{ id: "p1", report: null, program: null }],
    });
    expect(s.failedDiagIds).toEqual([]);
    expect(s.reports).toEqual({});
  });
});

describe("four-step flow with real matching and diagnosis engines", () => {
  it("runs step1 generate -> step2 filter -> step3 compare -> step4 diagnosis and todos", async () => {
    let state: PlanFlowState = createInitialPlanFlowState();
    const profile = buildPlanProfile(validForm, undefined, { targetMajorEdited: true });

    // Step 1: build profile and run real discoverPrograms engine
    const discoverJson = discoverPrograms(profile, { limit: 120 });
    expect(discoverJson.active.length).toBeGreaterThan(2);

    state = planFlowReducer(state, { type: "discover_start", version: 1 });
    state = planFlowReducer(state, {
      type: "discover_success",
      version: 1,
      result: discoverJson as unknown as PlanDiscoverResult,
      savedForm: validForm,
    });

    // Step 2: filter recommendations
    const recommendations = filterRecommendations(state.result!.active, state.savedForm.targetMajor);
    const chosen = recommendations.slice(0, 2);
    const chosenIds = chosen.map((item) => item.program.id);
    expect(chosenIds).toHaveLength(2);

    // Step 3: compare items resolved from current result
    const compareItems = chosenIds
      .map((id) => state.result?.active.find((item) => item.program.id === id))
      .filter(Boolean);
    expect(compareItems).toHaveLength(2);

    // Step 4: real diagnoseProgram engine for chosen items
    const round = state.roundVersion;
    state = planFlowReducer(state, { type: "diagnose_start", batchId: 1, roundVersion: round, ids: chosenIds });
    const results = await Promise.all(
      chosenIds.map(async (id) => ({
        id,
        report: (await diagnoseProgram(id, profile, { useRemoteAI: false })) ?? null,
        program: null,
      }))
    );
    expect(results.every((r) => r.report !== null)).toBe(true);
    state = planFlowReducer(state, {
      type: "diagnose_complete",
      batchId: 1,
      roundVersion: round,
      results,
    });

    for (const id of chosenIds) {
      const view = getPlanDiagnosisView(state.reports, state.failedDiagIds, id, null, false);
      expect(view.failed).toBe(false);
      expect(view.todos).toEqual(buildPlanTodos(id, state.reports[id]));
    }

    // Reset test sanity: real canonical data loaded
    expect(getData().programs.length).toBeGreaterThan(0);
  });
});

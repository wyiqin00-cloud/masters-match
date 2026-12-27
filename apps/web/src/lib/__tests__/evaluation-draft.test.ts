import { it, expect } from "vitest";
import { EvaluationDraft, changedFiltersFor } from "../agent/evaluation-draft";
import { DEFAULT_SANDBOX_STATE as initial } from "../agent/sandbox-shared";

it("merges rapid edits and ignores late successes and failures", () => {
  const draft = new EvaluationDraft(initial);
  const region = draft.begin({ ...draft.pending, regionFilter: "新加坡" });
  const rank = draft.begin({ ...draft.pending, rankingFloor: 50 });
  expect(draft.committed).toBe(initial);
  expect(rank.commit()).toBe(true);
  expect(region.commit()).toBe(false);
  expect(region.rollback()).toBe(false);
  expect(draft.committed).toMatchObject({ regionFilter: "新加坡", rankingFloor: 50 });
});

it("rolls back to the last success and retries the entire failed draft", () => {
  const draft = new EvaluationDraft(initial);
  const stale = draft.begin({ ...initial, budgetWan: 33 });
  const failed = { ...draft.pending, rankingFloor: 50 };
  expect(draft.begin(failed).rollback()).toBe(true);
  expect(draft.pending).toBe(initial);
  expect(stale.commit()).toBe(false);
  expect(draft.begin(failed).commit()).toBe(true);
  expect(draft.committed).toMatchObject({ budgetWan: 33, rankingFloor: 50 });
});

it("describes all differences from the last successful filters, including grades", () => {
  expect(changedFiltersFor(initial, { ...initial, gpaBand: "90+" })).toEqual(["成绩"]);
  const draft = new EvaluationDraft(initial);
  draft.begin({ ...initial, regionFilter: "新加坡" });
  draft.begin({ ...draft.pending, rankingFloor: 50 });
  expect(changedFiltersFor(draft.committed, draft.pending)).toEqual(["地区", "排名"]);
});

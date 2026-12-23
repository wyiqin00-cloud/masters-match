import { describe, expect, it } from "vitest";
import {
  DEFAULT_SANDBOX_STATE,
  detectTimelineConflicts,
} from "../agent/sandbox-shared";

const baseState = {
  ...DEFAULT_SANDBOX_STATE,
  language: "7.0+" as const,
  regionFilter: "全球" as const,
};

describe("detectTimelineConflicts language order", () => {
  it("flags a language test scheduled after the first application round", () => {
    const conflicts = detectTimelineConflicts(
      { ielts: "winter", apply: "autumn", shortlist: "now", essay: "summer" },
      baseState
    );
    const lang = conflicts.find((c) => /语言考试/.test(c.title));
    expect(lang).toBeTruthy();
    expect(lang!.title).toContain("晚于网申");
    expect(lang!.advice).toContain("补交");
    expect(lang!.advice).toContain("政策未知");
  });

  it("still flags language test and application in the same window", () => {
    const conflicts = detectTimelineConflicts(
      { ielts: "autumn", apply: "autumn", shortlist: "now", essay: "summer" },
      baseState
    );
    expect(conflicts.some((c) => c.title.includes("撞在同一窗口"))).toBe(true);
  });

  it("does not flag a language test completed before application", () => {
    const conflicts = detectTimelineConflicts(
      { ielts: "summer", apply: "autumn", shortlist: "now", essay: "summer" },
      baseState
    );
    expect(conflicts.some((c) => /语言考试/.test(c.title))).toBe(false);
  });
});

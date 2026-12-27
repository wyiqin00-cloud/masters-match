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

describe("detectTimelineConflicts preparation after submission", () => {
  it("flags the reported schedule where essays and recommendations follow first-round submission", () => {
    const conflicts = detectTimelineConflicts(
      {
        shortlist: "now",
        ielts: "summer",
        apply: "autumn",
        essay: "winter",
        gmat: "winter",
      },
      baseState
    );
    expect(conflicts.length).toBeGreaterThan(0);
    const essay = conflicts.find((c) => c.title.includes("文书"));
    expect(essay).toBeTruthy();
    expect(essay!.severity).toBe("high");
    expect(essay!.advice).toContain("提前");
    expect(essay!.advice).toContain("推荐信");
    expect(essay!.advice).toContain("核对");
  });

  it("gives a verification note for GMAT/GRE scheduled after submission without assuming late submission is allowed", () => {
    const conflicts = detectTimelineConflicts(
      { ielts: "summer", shortlist: "now", essay: "summer", apply: "autumn", gmat: "winter" },
      baseState
    );
    const gmat = conflicts.find((c) => /GMAT/.test(c.title) && /网申/.test(c.title));
    expect(gmat).toBeTruthy();
    expect(gmat!.severity).toBe("mid");
    expect(gmat!.advice).toContain("核对");
    expect(gmat!.advice).toContain("后补");
  });

  it("keeps the essay-later flag on recommendation-focused wording when essay task is late", () => {
    const conflicts = detectTimelineConflicts(
      { ielts: "summer", apply: "autumn", shortlist: "now", essay: "winter" },
      baseState
    );
    expect(conflicts.some((c) => c.advice.includes("推荐信") && c.advice.includes("后补"))).toBe(true);
  });

  it("returns an empty array when all preparation tasks precede application and nothing else conflicts", () => {
    const conflicts = detectTimelineConflicts(
      {
        shortlist: "now",
        ielts: "summer",
        gmat: "summer",
        essay: "summer",
        apply: "autumn",
      },
      baseState
    );
    expect(conflicts).toEqual([]);
  });

  it("does not flag essay or GMAT in the same window as application as late", () => {
    const conflicts = detectTimelineConflicts(
      { shortlist: "now", ielts: "summer", essay: "autumn", gmat: "autumn", apply: "autumn" },
      baseState
    );
    expect(conflicts).toEqual([]);
  });
});

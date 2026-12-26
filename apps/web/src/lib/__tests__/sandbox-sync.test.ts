import { describe, expect, it } from "vitest";
import {
  applyAgentSlotsToSandbox,
  toSandboxBudgetWan,
  toSandboxGpaBand,
  toSandboxLanguage,
} from "../agent/sandbox-sync";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";
import { slotsToStudentProfile } from "../agent/profile-parser";
import { deriveStudentStrengthSignals } from "../tiering";
import type { SlotKey } from "../agent/types";

type Slots = Partial<Record<SlotKey, string>>;
const apply = (slots: Slots) => applyAgentSlotsToSandbox(DEFAULT_SANDBOX_STATE, slots);

describe("sandbox levers follow the unified parser", () => {
  it("maps language scores the way the tiering model does, including IELTS 8.0", () => {
    expect(apply({ language: "IELTS 8.0" }).state.language).toBe("7.0+");
    expect(apply({ language: "雅思 8" }).state.language).toBe("7.0+");
    expect(apply({ language: "雅思已出分", language_score: "IELTS 7.5" }).state.language).toBe("7.0+");
    expect(apply({ language: "雅思 6.5，小分 6.0" }).state.language).toBe("6.5");
    expect(apply({ language: "托福 105" }).state.language).toBe("7.0+");
    expect(apply({ language: "托福 88" }).state.language).toBe("6.5");
    expect(apply({ language: "还没考" }).state.language).toBe("未考");
  });

  it("leaves the language lever alone for wording without a usable score", () => {
    expect(apply({ language: "英语六级 580" })).toEqual({
      state: DEFAULT_SANDBOX_STATE,
      changed: false,
      unrecognized: ["语言成绩"],
    });
  });

  it("agrees with the diagnose profile on strong vs. not-strong language", () => {
    const cases: Slots[] = [
      { language: "IELTS 8.0" },
      { language: "雅思 6.5" },
      { language: "托福 100" },
      { language: "托福 99" },
    ];
    for (const slots of cases) {
      const eligibility = slotsToStudentProfile(slots).eligibility;
      const strong = deriveStudentStrengthSignals({
        ieltsOverall: eligibility.ieltsOverall,
        toeflOverall: eligibility.toeflOverall,
      }).strongLanguage;
      expect(apply(slots).state.language).toBe(strong ? "7.0+" : "6.5");
    }
  });

  it("uses the upper end of a budget range, like the diagnose profile", () => {
    expect(apply({ budget: "50-80万" }).state.budgetWan).toBe(80);
    expect(slotsToStudentProfile({ budget: "50-80万" }).preferences.budgetMaxWan).toBe(80);
    expect(apply({ budget: "30万以内" }).state.budgetWan).toBe(30);
    expect(apply({ budget: "60 万（含参考生活费）" }).state.budgetWan).toBe(60);
  });

  it("keeps the stated ceiling even outside the slider range", () => {
    expect(apply({ budget: "120万" }).state.budgetWan).toBe(120);
    expect(apply({ budget: "20万" }).state.budgetWan).toBe(20);
    expect(apply({ budget: "不限" }).state.budgetWan).toBe(999);
    expect([80, 63, 10, 95, 100].map(toSandboxBudgetWan)).toEqual([80, 65, 25, 95, 999]);
  });

  it.each([
    [{ gpa: "3.6", gpa_scale: "5分制" }, "<80"],
    [{ gpa: "4.2", gpa_scale: "5分制" }, "80-85"],
    [{ gpa: "3.6", gpa_scale: "4分制" }, "90+"],
    [{ gpa: "3.6", gpa_scale: "5 制" }, "<80"],
    [{ gpa: "88" }, "85-90"],
    [{ gpa: "3.7/4.0" }, "90+"],
  ])("bands GPA %o as %s, same as the diagnose profile", (slots, band) => {
    expect(apply(slots).state.gpaBand).toBe(band);
    const competitiveness = slotsToStudentProfile(slots).competitiveness;
    expect(deriveStudentStrengthSignals(competitiveness).gpaBand).toBe(band);
  });

  it("round-trips a band the sandbox itself wrote into a slot", () => {
    expect(apply({ gpa: "<80" }).state.gpaBand).toBe("<80");
    expect(apply({ gpa: "85-90" }).state.gpaBand).toBe("85-90");
    expect(apply({ gpa: "还没出" })).toEqual({ state: DEFAULT_SANDBOX_STATE, changed: false, unrecognized: [] });
  });

  it("still syncs school, internship and region slots", () => {
    const applied = apply({
      school: "中山大学岭南学院",
      internships: "中金暑期实习",
      regions_pref: "英国/新加坡",
    });
    expect(applied.changed).toBe(true);
    expect(applied.state.school).toBe("中山大学");
    expect(applied.state.hasInternship).toBe(true);
    expect(applied.state.regionFilter).toBe("欧洲");

    const custom = apply({ school: "复旦大学经济学院" });
    expect(custom.state.school).toBe("其他");
    expect(custom.state.customSchool).toBe("复旦大学经济学院");
    expect(apply({ internships: "暂时没有" }).state.hasInternship).toBe(false);
  });
});

describe("resume-upload helpers share the same banding", () => {
  it("uses the explicit GPA scale instead of assuming 4.0 for anything at or below 4", () => {
    expect(toSandboxGpaBand({ gpa: 3.6, gpaScale: 5 })).toBe("<80");
    expect(toSandboxGpaBand({ gpa: 3.6, gpaScale: 4 })).toBe("90+");
    expect(toSandboxGpaBand({ gpa: 86, gpaScale: 100 })).toBe("85-90");
    expect(toSandboxGpaBand({ gpa: null, gpaScale: 4 })).toBeNull();
  });

  it("applies the same 7.0 / TOEFL 100 line as the tiering model", () => {
    expect(toSandboxLanguage({ ieltsOverall: 8.5, toeflOverall: null })).toBe("7.0+");
    expect(toSandboxLanguage({ ieltsOverall: 6.5, toeflOverall: null })).toBe("6.5");
    expect(toSandboxLanguage({ ieltsOverall: null, toeflOverall: 105 })).toBe("7.0+");
    expect(toSandboxLanguage({ ieltsOverall: null, toeflOverall: 99 })).toBe("6.5");
    expect(toSandboxLanguage({ ieltsOverall: null, toeflOverall: null })).toBeNull();
  });
});

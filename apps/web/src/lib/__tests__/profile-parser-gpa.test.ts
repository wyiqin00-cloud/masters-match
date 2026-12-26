import { describe, expect, it } from "vitest";
import { executeAgentTool } from "../agent/tools";
import { parseGpa, slotsToStudentProfile } from "../agent/profile-parser";
import { deriveStudentStrengthSignals } from "../tiering";
import { getData } from "../data";

describe("parseGpa scale detection", () => {
  it("keeps 4分制 / 5分制 on their own scale instead of reading them as 百分制", () => {
    expect(parseGpa("3.6", "4分制")).toEqual({ gpa: 3.6, gpaScale: 4 });
    expect(parseGpa("4.0", "5分制")).toEqual({ gpa: 4.0, gpaScale: 5 });
    expect(parseGpa("3.6，5分制")).toEqual({ gpa: 3.6, gpaScale: 5 });
    expect(parseGpa("86", "百分制")).toEqual({ gpa: 86, gpaScale: 100 });
    expect(parseGpa("85", "100分制")).toEqual({ gpa: 85, gpaScale: 100 });
  });

  it("reads every wording the scale slot can carry", () => {
    // question-bank options, resume-upload hints, free text from the model
    expect(parseGpa("3.6", "4.0 制").gpaScale).toBe(4);
    expect(parseGpa("3.6", "5.0 制").gpaScale).toBe(5);
    expect(parseGpa("88", "100 制").gpaScale).toBe(100);
    expect(parseGpa("3.6", "5 制").gpaScale).toBe(5);
    expect(parseGpa("4.2", "五分制").gpaScale).toBe(5);
    expect(parseGpa("3.6", "满分 4.0").gpaScale).toBe(4);
  });

  it("never mistakes the tail of the score for a declared scale", () => {
    expect(parseGpa("3.85分")).toEqual({ gpa: 3.85, gpaScale: 4 });
    expect(parseGpa("88分")).toEqual({ gpa: 88, gpaScale: 100 });
    expect(parseGpa("3.7+ / 88+")).toEqual({ gpa: 3.7, gpaScale: 4 });
    expect(parseGpa("3.4–3.6 / 83–87")).toEqual({ gpa: 3.4, gpaScale: 4 });
  });

  it("lets an inline fraction win and ignores a stated scale the score cannot fit", () => {
    expect(parseGpa("4.5/5.0", "4.0 制")).toEqual({ gpa: 4.5, gpaScale: 5 });
    // 3.6 out of 100 is not a real score, and neither is 88 out of 4.0
    expect(parseGpa("3.6", "100 制")).toEqual({ gpa: 3.6, gpaScale: 4 });
    expect(parseGpa("88", "4.0 制")).toEqual({ gpa: 88, gpaScale: 100 });
  });

  it("still returns nothing for empty or non-numeric text", () => {
    expect(parseGpa("", "4分制")).toEqual({ gpa: null, gpaScale: null });
    expect(parseGpa("还没出", "4分制")).toEqual({ gpa: null, gpaScale: null });
  });
});

describe("GPA scale reaches the tiering model and the hard-gate check", () => {
  it("bands a 4分制 3.6 as 90+ instead of <80", () => {
    const profile = slotsToStudentProfile({ gpa: "3.6", gpa_scale: "4分制" });
    expect(profile.competitiveness.gpaScale).toBe(4);
    expect(
      deriveStudentStrengthSignals({
        gpa: profile.competitiveness.gpa,
        gpaScale: profile.competitiveness.gpaScale,
      }).gpaBand
    ).toBe("90+");
  });

  it("lets a 4分制 3.6 pass a 2:1 GPA gate", () => {
    const program = getData().programs.find((p) =>
      /2:1|upper second|二等一/i.test(p.admissions.gpaHard)
    );
    expect(program).toBeTruthy();

    const check = executeAgentTool(
      "check_eligibility",
      { programId: program!.id },
      { gpa: "3.6", gpa_scale: "4分制" }
    );
    const gates = check.payload.gates as { label: string; status: string }[];
    const gpaGate = gates.find((g) => /学术成绩/.test(g.label));
    expect(gpaGate?.status).toBe("符合");
  });
});

it("preserves declared decimal scales and refuses impossible fractions", () => {
  expect(parseGpa("4.2/4.3")).toEqual({ gpa: 4.2, gpaScale: 4.3 });
  expect(parseGpa("4.8/4").gpa).toBeNull();
  expect(parseGpa("4.8", "满分4").gpa).toBeNull();
  expect(parseGpa("3.6", "满分5").gpaScale).toBe(5);
});

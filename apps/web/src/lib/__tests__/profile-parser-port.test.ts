import { describe, expect, it } from "vitest";
import { parseBudgetWan, parseGpa, parseLanguage, parseTargetRegions } from "../agent/profile-parser";
import { GPA_BAND_MIDPOINTS } from "../agent/profile-parser";

const noScore = {
  ieltsOverall: null,
  ieltsListening: null,
  ieltsReading: null,
  ieltsWriting: null,
  ieltsSpeaking: null,
  toeflOverall: null,
};

describe("parseGpa guards (ported from PR #20)", () => {
  it("parses an explicit denominator and skips pure rank text", () => {
    expect(parseGpa("3.6/5.0")).toEqual({ gpa: 3.6, gpaScale: 5 });
    expect(parseGpa("3.6/4.0")).toEqual({ gpa: 3.6, gpaScale: 4 });
    expect(parseGpa("88", "100分制")).toEqual({ gpa: 88, gpaScale: 100 });
    expect(parseGpa("专业前10%")).toEqual({ gpa: null, gpaScale: null });
  });

  it("drops a percentage rank even when a real score follows it", () => {
    expect(parseGpa("排名前10%，GPA3.7")).toEqual({ gpa: 3.7, gpaScale: 4 });
    expect(parseGpa("前 15% 的学生，均分 86")).toEqual({ gpa: 86, gpaScale: 100 });
    // a ratio rank is not a score either
    expect(parseGpa("排名 5/120，GPA 3.8")).toEqual({ gpa: 3.8, gpaScale: 4 });
    expect(parseGpa("GPA 3.6/4.0，排名前10%")).toEqual({ gpa: 3.6, gpaScale: 4 });
    expect(parseGpa("GPA不高，排名前30%，均分82")).toEqual({ gpa: 82, gpaScale: 100 });
  });

  it("maps the band labels the sandbox lever writes into a slot", () => {
    expect(parseGpa("<80")).toEqual({ gpa: 78, gpaScale: 100 });
    expect(parseGpa("80-85")).toEqual({ gpa: 82.5, gpaScale: 100 });
    expect(parseGpa("85-90")).toEqual({ gpa: 87.5, gpaScale: 100 });
    expect(parseGpa("90+")).toEqual({ gpa: 92, gpaScale: 100 });
    // and profile-sync bands the same representative averages back out
    expect(GPA_BAND_MIDPOINTS["85-90"]).toBe(87.5);
  });

  it("does not trust an impossible fraction or an out-of-range number", () => {
    // 4.5 out of 4.0 cannot be a 4.0-scale score
    expect(parseGpa("4.5/4.0").gpaScale).not.toBe(4);
    expect(parseGpa("150")).toEqual({ gpa: null, gpaScale: null });
    expect(parseGpa("0")).toEqual({ gpa: null, gpaScale: null });
  });

  it("never reads inherited object members as a band label", () => {
    expect(parseGpa("constructor")).toEqual({ gpa: null, gpaScale: null });
    expect(parseGpa("toString")).toEqual({ gpa: null, gpaScale: null });
  });
});

describe("parseLanguage is date-safe and ignores target scores", () => {
  it("does not read years or months as scores", () => {
    expect(parseLanguage("2027年考雅思")).toEqual({ ...noScore, englishTest: "IELTS" });
    expect(parseLanguage("2026年9月准备考")).toEqual({ ...noScore, englishTest: "未考" });
    expect(parseLanguage("雅思 7.0")).toEqual({ ...noScore, englishTest: "IELTS", ieltsOverall: 7.0 });
    expect(parseLanguage("托福 95")).toEqual({ ...noScore, englishTest: "TOEFL", toeflOverall: 95 });
    expect(parseLanguage("还没考")).toEqual({ ...noScore, englishTest: "未考" });
  });

  it("treats a not-taken statement as 未考 even with a target score next to it", () => {
    expect(parseLanguage("雅思还没考，目标7分")).toEqual({ ...noScore, englishTest: "未考" });
    expect(parseLanguage("雅思准备中，目标6.5")).toEqual({ ...noScore, englishTest: "未考" });
    expect(parseLanguage("雅思目标7.0，目前6.0")).toEqual({
      ...noScore,
      englishTest: "IELTS",
      ieltsOverall: 6.0,
    });
  });

  it("still takes a real score from a student who did sit the test", () => {
    expect(parseLanguage("雅思之前没考好，二战 7.5")).toEqual({
      ...noScore,
      englishTest: "IELTS",
      ieltsOverall: 7.5,
    });
  });

  it("reads the bare score or band the sandbox lever bridge writes", () => {
    expect(parseLanguage("7.0+")).toEqual({ ...noScore, englishTest: "IELTS", ieltsOverall: 7.0 });
    expect(parseLanguage("6.5")).toEqual({ ...noScore, englishTest: "IELTS", ieltsOverall: 6.5 });
  });
});

describe("parseTargetRegions avoids single-character false positives", () => {
  // the five cases from the PR #20 review, plus the ones this parser used to get wrong
  it.each([
    ["性价比高的新加坡项目", ["新加坡"]],
    ["比较想去香港", ["香港"]],
    ["意向港三", ["香港"]],
    ["奥克兰大学", []],
    ["想去西安", []],
    ["没想法，都可以", []],
    ["英语授课的项目", []],
    ["德语授课的项目", []],
    ["完美的项目", []],
  ])("parses %s as %j", (raw, expected) => {
    expect(parseTargetRegions(raw)).toEqual(expected);
  });

  it("still recognizes abbreviations and full names", () => {
    expect(parseTargetRegions("英港联申")).toEqual(["欧洲", "香港"]);
    expect(parseTargetRegions("英语授课，目标英国")).toEqual(["欧洲"]);
    expect(parseTargetRegions("法国或德国")).toEqual(["欧洲"]);
    expect(parseTargetRegions("美国/加拿大")).toEqual(["北美"]);
    expect(parseTargetRegions("美本，想申英校")).toEqual(["北美", "欧洲"]);
  });
});

describe("parseBudgetWan ranges", () => {
  it("extracts the upper bound of any range and ignores calendar years", () => {
    expect(parseBudgetWan("30-50万")).toBe(50);
    expect(parseBudgetWan("50–80 万")).toBe(80);
    expect(parseBudgetWan("40-60万")).toBe(60);
    expect(parseBudgetWan("30到50万")).toBe(50);
    expect(parseBudgetWan("30万以内")).toBe(30);
    expect(parseBudgetWan("2027入学，预算不限")).toBeNull();
    expect(parseBudgetWan("2027入学")).toBeNull();
  });

  it("keeps a stated ceiling ahead of a vague 都可以", () => {
    expect(parseBudgetWan("30万以内都可以")).toBe(30);
    expect(parseBudgetWan("都可以，最好50万")).toBe(50);
  });
});

import { it, expect } from "vitest";
import { comparisonRows, comparisonCost } from "../comparison";
import { getData } from "../data";

it("retains route, accepted tests, funding and complete deadlines", () => {
  const duke = getData().programById.get("phd.reczz28mcTelvyFi")!;
  const matrix = comparisonRows.map(row => row.render(duke)).join(" ");
  expect(matrix).toContain("无硕士学位要求");
  expect(matrix).toContain("GRE");
  expect(matrix).toContain(duke.curriculum.practicum);
  expect(matrix).toContain(duke.admissions.deadlines);
  expect(comparisonCost(duke)).not.toContain("0 万元");
  const nus = getData().programs.find(p => p.country === "新加坡" && p.admissions.deadlines.includes("2027-02-15"))!;
  expect(comparisonRows.map(row => row.render(nus)).join(" ")).toContain("2027-02-15");
});

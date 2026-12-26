import { expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { simulateProfile } from "../simulation";
import { evaluateRulesDeterministic } from "../rule-engine";

it("does not invent subscores when only the IELTS total changes", () => {
  const base = createEmptyProfile();
  Object.assign(base.eligibility, { englishTest: "IELTS", ieltsOverall: 6.5, ieltsWriting: 5.5 });
  const { profile, summary } = simulateProfile(base, { ielts: 7 });
  expect(summary).toHaveLength(1);
  expect(profile.eligibility).toEqual({ ...base.eligibility, ieltsOverall: 7 });
  expect(base.eligibility.ieltsOverall).toBe(6.5);
  const { programs, rulesByProgram } = getData();
  const target = programs.find(p => p.admissions.ieltsMin === 7 && p.admissions.ieltsSubMin === 6)!;
  const gates = evaluateRulesDeterministic(target, rulesByProgram[target.id] ?? [], profile);
  expect(gates.hardRequirements.find(g => g.id === "english-gate")?.status).toBe("不符合");
});

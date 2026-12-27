import type { StudentProfile } from "./types";

export type Simulation = { ielts?: number; gpa?: number; gre?: boolean; budget?: number };
export type PoolChange = { name: string; direction: string; reason: string };

export function simulateProfile(profile: StudentProfile, changes: Simulation) {
  const eligibility = { ...profile.eligibility };
  const competitiveness = { ...profile.competitiveness };
  const preferences = { ...profile.preferences };
  const summary: string[] = [];
  if (changes.ielts != null) {
    summary.push(`雅思总分 ${eligibility.ieltsOverall ?? "未填"} → ${changes.ielts}（单项不变）`);
    eligibility.englishTest = "IELTS";
    eligibility.ieltsOverall = changes.ielts;
  }
  if (changes.gpa != null) {
    summary.push(`GPA ${competitiveness.gpa ?? "未填"}/${competitiveness.gpaScale ?? "待核"} → ${changes.gpa}/4`);
    competitiveness.gpa = changes.gpa;
    competitiveness.gpaScale = 4;
  }
  if (changes.budget != null) {
    summary.push(`预算上限 ${preferences.budgetMaxWan ?? "未填"} → ${changes.budget} 万`);
    preferences.budgetMaxWan = changes.budget;
  }
  if (changes.gre != null) {
    summary.push(`标化 ${eligibility.standardizedTest ?? "未填"} → ${changes.gre ? "GRE 325" : "未考"}`);
    eligibility.greScore = changes.gre ? 325 : null;
    eligibility.gmatScore = null;
    eligibility.standardizedTest = changes.gre ? "GRE" : "未考";
  }
  return { profile: { ...profile, eligibility, competitiveness, preferences }, summary };
}

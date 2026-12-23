import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { diagnoseProgram } from "../match-engine";

function profileWithDirection(direction: string) {
  const profile = createEmptyProfile();
  profile.preferences.careerDirections = [direction];
  return profile;
}

function careerStatus(report: NonNullable<Awaited<ReturnType<typeof diagnoseProgram>>>) {
  return report.goalFit.dimensions.find((d) => d.label === "职业方向")?.status;
}

describe("career direction goal fit", () => {
  it("marks pending career evidence as 项目待核 instead of 契合", async () => {
    const report = await diagnoseProgram(
      "masters.eu-dfb273a7094d",
      profileWithDirection("金融与投资"),
      { useRemoteAI: false }
    );
    expect(report).not.toBeNull();
    expect(careerStatus(report!)).toBe("项目待核");
  });

  it("marks a matching direction as 契合 when the program has usable evidence", async () => {
    const { programs } = getData();
    const program = programs.find(
      (p) =>
        /金融/.test(p.outcomes.industries) &&
        !/^(待核|待补充|未核验|未公开|官网未公开|未知|暂无)/.test(
          p.outcomes.industries.trim()
        )
    );
    expect(program).toBeTruthy();

    const report = await diagnoseProgram(
      program!.id,
      profileWithDirection("金融与投资"),
      { useRemoteAI: false }
    );
    expect(report).not.toBeNull();
    expect(careerStatus(report!)).toBe("契合");
  });

  it("marks a non-matching direction as 冲突 when the program has usable evidence", async () => {
    const { programs } = getData();
    const program = programs.find((p) => p.outcomes.industries === "高校教职／研究机构");
    expect(program).toBeTruthy();

    const report = await diagnoseProgram(
      program!.id,
      profileWithDirection("金融与投资"),
      { useRemoteAI: false }
    );
    expect(report).not.toBeNull();
    expect(careerStatus(report!)).toBe("冲突");
  });
});

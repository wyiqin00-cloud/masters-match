import { describe, expect, it } from "vitest";
import { createEmptyProfile } from "../client-profile";
import { getData } from "../data";
import { diagnoseProgram } from "../match-engine";
import { mergeSandboxIntoProfile } from "../profile-sync";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";

function budgetStatus(report: NonNullable<Awaited<ReturnType<typeof diagnoseProgram>>>) {
  return report.goalFit.dimensions.find((d) => d.label === "学费预算");
}

describe("budget scope across sandbox and diagnosis", () => {
  const programId = "masters.eu-dfb273a7094d";

  it("keeps includeLiving when merging sandbox state into the profile", () => {
    const profile = mergeSandboxIntoProfile(createEmptyProfile(), {
      ...DEFAULT_SANDBOX_STATE,
      budgetWan: 20,
      includeLiving: true,
    });
    expect(profile.preferences.budgetMaxWan).toBe(20);
    expect(profile.preferences.budgetIncludeLiving).toBe(true);
  });

  it("compares total cost when includeLiving is on and tuition only when off", async () => {
    const base = createEmptyProfile();
    const tuitionOnly = mergeSandboxIntoProfile(base, {
      ...DEFAULT_SANDBOX_STATE,
      budgetWan: 20,
      includeLiving: false,
    });
    const withLiving = mergeSandboxIntoProfile(base, {
      ...DEFAULT_SANDBOX_STATE,
      budgetWan: 20,
      includeLiving: true,
    });

    const offReport = await diagnoseProgram(programId, tuitionOnly, {
      useRemoteAI: false,
    });
    const onReport = await diagnoseProgram(programId, withLiving, {
      useRemoteAI: false,
    });

    expect(budgetStatus(offReport!)?.status).toBe("契合");
    expect(budgetStatus(onReport!)?.status).toBe("权衡");
    expect(budgetStatus(onReport!)?.detail).toContain("含生活费");
  });

  it("marks total cost as 待核 when tuition cannot be estimated", async () => {
    const { programs } = getData();
    const pending = programs.find((p) => p.tuition.minWan === null);
    expect(pending).toBeTruthy();

    const profile = mergeSandboxIntoProfile(createEmptyProfile(), {
      ...DEFAULT_SANDBOX_STATE,
      budgetWan: 50,
      includeLiving: true,
    });
    const report = await diagnoseProgram(pending!.id, profile, {
      useRemoteAI: false,
    });
    expect(budgetStatus(report!)?.status).toBe("项目待核");
    expect(budgetStatus(report!)?.detail).toContain("总价待核");
  });
});

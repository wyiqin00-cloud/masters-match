import { describe, it, expect } from "vitest";
import {
  createDemoLingnanProfile,
  createEmptyProfile,
  countProfileFilled,
} from "../client-profile";
import { diagnoseProgram } from "../match-engine";
import {
  mergeAgentSlotsIntoProfile,
  mergeSandboxIntoProfile,
} from "../profile-sync";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";
import type { StudentProfile } from "../types";

import { describe, it, expect } from "vitest";
import {
  createDemoLingnanProfile,
  createEmptyProfile,
  countProfileFilled,
  toOutboundProfile,
} from "../client-profile";
import { diagnoseProgram } from "../match-engine";
import {
  mergeAgentSlotsIntoProfile,
  mergeSandboxIntoProfile,
} from "../profile-sync";
import { DEFAULT_SANDBOX_STATE } from "../agent/sandbox-shared";
import type { StudentProfile } from "../types";

describe("nickname is a display-only field (#156)", () => {
  it("never leaves the browser: outbound request bodies exclude it", () => {
    const local: StudentProfile = {
      ...createDemoLingnanProfile(),
      nickname: "小林",
    };

    // The exact serialization shape used by /api/discover (评审样本)…
    const discoverBody = JSON.stringify({
      profile: toOutboundProfile(local),
      limit: 100,
    });
    // …and the /api/diagnose payload.
    const diagnoseBody = JSON.stringify({
      programId: "masters.eu-dfb273a7094d",
      profile: toOutboundProfile(local),
      useRemoteAI: false,
    });

    for (const body of [discoverBody, diagnoseBody]) {
      expect(body).not.toContain("nickname");
      expect(body).not.toContain("小林");
    }

    // Everything the server legitimately needs still travels.
    const outbound = toOutboundProfile(local);
    expect(outbound.eligibility.undergradSchool).toBe(
      local.eligibility.undergradSchool
    );
    expect(outbound.competitiveness.gpa).toBe(3.72);
    expect(outbound.preferences.budgetMaxWan).toBe(50);
    expect(JSON.parse(discoverBody).profile.competitiveness.internships).toHaveLength(2);
  });
  it("starts as null and is not counted by profile completeness", () => {
    const empty = createEmptyProfile();
    expect(empty.nickname).toBeNull();

    const withNickname: StudentProfile = { ...empty, nickname: "小林" };
    expect(countProfileFilled(withNickname)).toEqual(countProfileFilled(empty));
  });

  it("survives sandbox and agent-slot merges without touching other fields", () => {
    const base: StudentProfile = { ...createDemoLingnanProfile(), nickname: "小林" };

    // The sandbox merge maps lever positions into profile fields as before;
    // adding a nickname must not change any of that mapping's output.
    const viaSandbox = mergeSandboxIntoProfile(base, DEFAULT_SANDBOX_STATE);
    const viaSandboxPlain = mergeSandboxIntoProfile(
      createDemoLingnanProfile(),
      DEFAULT_SANDBOX_STATE
    );
    expect(viaSandbox.nickname).toBe("小林");
    const { nickname: _kept, updatedAt: _t1, ...sandboxRest } = viaSandbox;
    const { updatedAt: _t2, ...sandboxPlainRest } = viaSandboxPlain;
    expect(sandboxRest).toEqual(sandboxPlainRest);

    const viaSlots = mergeAgentSlotsIntoProfile(base, {
      target_major: "商业分析",
    });
    const viaSlotsPlain = mergeAgentSlotsIntoProfile(createDemoLingnanProfile(), {
      target_major: "商业分析",
    });
    expect(viaSlots.nickname).toBe("小林");
    const { nickname: _kept2, updatedAt: _t3, ...slotsRest } = viaSlots;
    const { updatedAt: _t4, ...slotsPlainRest } = viaSlotsPlain;
    expect(slotsRest).toEqual(slotsPlainRest);
  });

  it("keeps archives saved before the nickname field fully usable", () => {
    // Simulate an old archive: no nickname key at all.
    const legacy = JSON.parse(JSON.stringify(createDemoLingnanProfile()));
    delete legacy.nickname;
    const merged = mergeSandboxIntoProfile(legacy, DEFAULT_SANDBOX_STATE);
    expect(merged.nickname).toBeUndefined();
    expect(merged.eligibility.undergradSchool).toBeTruthy();
  });

  it("does not change matching or diagnosis results", async () => {
    const profile = createDemoLingnanProfile();
    const renamed: StudentProfile = { ...profile, nickname: "阿桉" };
    const { active } = (await import("../match-engine")).discoverPrograms(
      renamed,
      { limit: 5 }
    );
    expect(active.length).toBeGreaterThan(0);

    for (const item of active.slice(0, 3)) {
      const plain = await diagnoseProgram(item.program.id, profile, {
        useRemoteAI: false,
      });
      const nicked = await diagnoseProgram(item.program.id, renamed, {
        useRemoteAI: false,
      });
      expect(nicked).not.toBeNull();
      expect(plain).not.toBeNull();
      expect(nicked!.signals).toEqual(plain!.signals);
    }
  });
});

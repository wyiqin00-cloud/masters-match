import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/agent/diagnose/route";
import type { AgentDiagnosisPayload } from "../agent/types";
import { parseGpa } from "../agent/profile-parser";

afterEach(() => { vi.unstubAllEnvs(); });

it("returns identical ordered diagnosis buckets for a separate and an inline GPA scale", async () => {
  vi.stubEnv("DEEPSEEK_API_KEY", "");
  expect(parseGpa("3.7", "4分制")).toEqual({ gpa: 3.7, gpaScale: 4 });
  expect(parseGpa("4.5", "5分制")).toEqual({ gpa: 4.5, gpaScale: 5 });
  const slots = {
    school: "985", major: "金融学", language: "雅思 7.0，小分6.5", internships: "中金实习3个月",
    regions_pref: "欧洲", target_major: "金融", budget: "50-80万",
  };
  async function diagnose(gpa: string, gpa_scale?: string) {
    const res = await POST(new NextRequest("http://localhost/api/agent/diagnose", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ slots: { ...slots, gpa, gpa_scale } }),
    }));
    expect(res.status).toBe(200);
    const { buckets }: AgentDiagnosisPayload = await res.json();
    expect(buckets.flatMap(b => b.items).length).toBeGreaterThan(0);
    return buckets.map(b => ({ label: b.label, ids: b.items.map(i => i.id) }));
  }
  const four = await diagnose("3.6", "4分制");
  const five = await diagnose("3.6", "5分制");
  expect(four).toEqual(await diagnose("3.6/4"));
  expect(five).toEqual(await diagnose("3.6/5"));
  expect(four).not.toEqual(five);
  expect(parseGpa("4.8/4").gpa).toBeNull();
  expect(await diagnose("4.5", "5分制")).toEqual(await diagnose("4.5/5"));
});

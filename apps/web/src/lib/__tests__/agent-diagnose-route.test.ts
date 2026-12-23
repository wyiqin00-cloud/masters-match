import { afterAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/agent/diagnose/route";

// Keep the gap/priority text deterministic: no model call from these tests.
const previousKey = process.env.DEEPSEEK_API_KEY;
process.env.DEEPSEEK_API_KEY = "";
afterAll(() => {
  if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY;
  else process.env.DEEPSEEK_API_KEY = previousKey;
});

async function diagnose(slots: Record<string, string>, ip: string) {
  const res = await POST(
    new NextRequest("http://localhost/api/agent/diagnose", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ slots }),
    })
  );
  expect(res.status).toBe(200);
  const payload = await res.json();
  const bucket = (label: string) =>
    payload.buckets.find((b: { label: string }) => b.label === label).items as {
      advice: string;
      whyTier: string;
      name: string;
    }[];
  return { payload, reach: bucket("冲刺"), match: bucket("匹配"), safety: bucket("保底") };
}

describe("/api/agent/diagnose buckets", () => {
  it("never labels a program that failed a hard gate as 保底, even when 保底 is short", async () => {
    // A weak profile with no language score: most programs fail a hard gate and
    // genuinely safe ones are scarce, which is exactly when the bucket used to be padded.
    const { reach, safety } = await diagnose(
      {
        school: "双非",
        major: "金融学",
        gpa: "70",
        gpa_scale: "百分制",
        language: "还没考",
        regions_pref: "英国",
      },
      "10.0.0.1"
    );

    expect(safety.length).toBeGreaterThan(0);
    expect(safety.length).toBeLessThanOrEqual(3);
    for (const item of safety) {
      expect(item.advice).not.toBe("补齐后申");
      expect(item.whyTier).not.toMatch(/待补硬项/);
    }
    expect(reach.length).toBeGreaterThan(0);
  });

  it("fills 保底 with true safety programs for a strong profile", async () => {
    const { safety } = await diagnose(
      {
        school: "中山大学",
        major: "金融学",
        gpa: "3.8",
        gpa_scale: "4.0 制",
        language: "雅思 7.5",
        internships: "中金暑期实习 3个月",
        regions_pref: "英国/香港",
      },
      "10.0.0.2"
    );

    expect(safety.length).toBeGreaterThan(0);
    for (const item of safety) {
      expect(["建议申", "谨慎考虑"]).toContain(item.advice);
      expect(item.whyTier).not.toMatch(/保底项不足/);
    }
  });
});

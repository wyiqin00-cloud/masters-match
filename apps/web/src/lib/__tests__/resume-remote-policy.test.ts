import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "../../app/api/extract-profile/route";

const calls = vi.hoisted(() => vi.fn());
vi.mock("../ai", () => ({
  isAIConfigured: () => true, generateAIObject: calls, generateAIObjectWith: calls,
  resolveBYOKOverride: vi.fn(), classifyAIError: vi.fn(),
}));

it.each(["json", "form"])("never calls the configured model for a rules-only %s import", async kind => {
  const text = "合成测试材料，已修微积分与统计学，雅思 7.5，GPA 3.5/5";
  const form = new FormData();
  form.set("text", text);
  form.set("useRemoteAI", "false");
  const req = new NextRequest("https://example.com/api/extract-profile", {
    method: "POST", body: kind === "form" ? form : JSON.stringify({ text, useRemoteAI: false }),
  });
  const response = await POST(req);
  expect(response.status).toBe(kind === "form" ? 415 : 200);
  if (kind === "json") expect((await response.json()).provider).toBe("local-regex");
  expect(calls).not.toHaveBeenCalled();
});

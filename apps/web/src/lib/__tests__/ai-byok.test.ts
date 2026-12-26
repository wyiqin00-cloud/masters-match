import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  normalizeBYOKBaseUrl,
  validateBYOKConfig,
  isPrivateHost,
  byokHost,
} from "../ai-byok";

describe("normalizeBYOKBaseUrl (#63)", () => {
  it("keeps provider path prefixes and never duplicates /v1", () => {
    expect(normalizeBYOKBaseUrl("https://example.com/team/v1")).toBe(
      "https://example.com/team/v1"
    );
    expect(normalizeBYOKBaseUrl("https://example.com/team/v1/")).toBe(
      "https://example.com/team/v1"
    );
  });

  it("collapses a full chat-completions URL to its base", () => {
    expect(
      normalizeBYOKBaseUrl("https://example.com/team/v1/chat/completions")
    ).toBe("https://example.com/team/v1");
    expect(
      normalizeBYOKBaseUrl("https://api.deepseek.com/chat/completions")
    ).toBe("https://api.deepseek.com");
  });

  it("accepts the DeepSeek official base and appends nothing", () => {
    expect(normalizeBYOKBaseUrl("https://api.deepseek.com")).toBe(
      "https://api.deepseek.com"
    );
  });

  it("refuses non-https, embedded credentials, queries and private targets", () => {
    expect(normalizeBYOKBaseUrl("http://api.example.com")).toBeNull();
    expect(normalizeBYOKBaseUrl("https://user:pass@example.com/v1")).toBeNull();
    expect(normalizeBYOKBaseUrl("https://example.com/v1?token=x")).toBeNull();
    expect(normalizeBYOKBaseUrl("https://localhost:3000/v1")).toBeNull();
    expect(normalizeBYOKBaseUrl("https://127.0.0.1/v1")).toBeNull();
    expect(normalizeBYOKBaseUrl("https://192.168.1.5/v1")).toBeNull();
    expect(normalizeBYOKBaseUrl("https://10.0.0.9/v1")).toBeNull();
    expect(normalizeBYOKBaseUrl("not a url")).toBeNull();
    expect(normalizeBYOKBaseUrl("")).toBeNull();
  });

  it("also guards isPrivateHost and byokHost directly", () => {
    expect(isPrivateHost("localhost")).toBe(true);
    expect(isPrivateHost("db.internal")).toBe(true);
    expect(isPrivateHost("api.deepseek.com")).toBe(false);
    expect(byokHost("https://api.deepseek.com/v1")).toBe("api.deepseek.com");
  });
});

describe("validateBYOKConfig (#63)", () => {
  const valid = {
    provider: "deepseek",
    model: "deepseek-chat",
    baseUrl: "https://api.deepseek.com",
    apiKey: "sk-test-123",
  };

  it("passes a well-formed config through with a trimmed key", () => {
    const cfg = validateBYOKConfig({ ...valid, apiKey: "  sk-test-123  " });
    expect(cfg).not.toBeNull();
    expect(cfg!.apiKey).toBe("sk-test-123");
    expect(cfg!.model).toBe("deepseek-chat");
  });

  it("defaults the provider by host so unknown providers stay compatible", () => {
    const cfg = validateBYOKConfig({
      model: "gpt-test",
      baseUrl: "https://relay.example.com/v1",
      apiKey: "sk-test-123",
    });
    expect(cfg?.provider).toBe("openai-compatible");
    const deep = validateBYOKConfig({
      model: "deepseek-chat",
      baseUrl: "https://api.deepseek.com",
      apiKey: "sk-test-123",
    });
    expect(deep?.provider).toBe("deepseek");
  });

  it("rejects missing pieces, junk inputs and oversized keys", () => {
    expect(validateBYOKConfig(null)).toBeNull();
    expect(validateBYOKConfig("byok")).toBeNull();
    expect(validateBYOKConfig({ ...valid, apiKey: "  " })).toBeNull();
    expect(validateBYOKConfig({ ...valid, model: "" })).toBeNull();
    expect(validateBYOKConfig({ ...valid, baseUrl: "http://x.example.com" })).toBeNull();
    expect(
      validateBYOKConfig({ ...valid, apiKey: "x".repeat(500) })
    ).toBeNull();
  });
});

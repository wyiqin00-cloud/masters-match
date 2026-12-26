import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

/**
 * model-settings keeps the personal key in tab memory only and the
 * non-sensitive settings in localStorage. These tests stub a minimal
 * window so the store can be exercised outside a browser (#63).
 */

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  clear() {
    this.map.clear();
  }
}

const storage = new MemoryStorage();
const listeners = new Set<(ev: { key?: string }) => void>();

function installWindow(hostname: string) {
  const win = {
    location: { hostname },
    localStorage: storage,
    dispatchEvent: () => true,
    addEventListener: (_: string, fn: (ev: { key?: string }) => void) => {
      listeners.add(fn);
    },
    removeEventListener: (_: string, fn: (ev: { key?: string }) => void) => {
      listeners.delete(fn);
    },
  };
  (globalThis as Record<string, unknown>).window = win;
}

async function freshStores(hostname = "school.example.com") {
  vi.resetModules();
  storage.clear();
  listeners.clear();
  installWindow(hostname);
  return import("../model-settings");
}

describe("model-settings store (#63)", () => {
  beforeEach(() => {
    installWindow("school.example.com");
  });
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).window;
  });

  it("persists non-sensitive settings per site but never the key", async () => {
    const ms = await freshStores();
    ms.saveModelSettings({
      mode: "personal",
      provider: "deepseek",
      model: "deepseek-chat",
      baseUrl: "https://api.deepseek.com",
    });
    ms.setModelKey("sk-secret");

    const saved = JSON.parse(
      storage.getItem("xunjin_model_settings_v1") as string
    );
    expect(saved.mode).toBe("personal");
    expect(saved.model).toBe("deepseek-chat");
    expect(JSON.stringify(saved)).not.toContain("sk-secret");

    expect(ms.getModelKey()).toBe("sk-secret");
    ms.clearModelKey();
    expect(ms.getModelKey()).toBe("");
  });

  it("first use without a deployment default can start in rules mode", async () => {
    const ms = await freshStores();
    ms.saveModelSettings({ mode: "rules" });
    expect(ms.buildAIRequestBase()).toEqual({ useRemoteAI: false });
  });

  it("default mode just asks for the deployment model", async () => {
    const ms = await freshStores();
    ms.saveModelSettings({ mode: "default" });
    expect(ms.buildAIRequestBase()).toEqual({ useRemoteAI: true });
  });

  it("personal mode blocks without a key and explains why", async () => {
    const ms = await freshStores();
    ms.saveModelSettings({ mode: "personal" });
    ms.clearModelKey();
    const req = ms.buildAIRequestBase();
    expect(ms.isAIBlockedRequest(req)).toBe(true);
    if (ms.isAIBlockedRequest(req)) {
      expect(req.blocked).toBe("key");
      expect(ms.aiBlockedMessage(req.blocked)).toContain("设置");
    }
  });

  it("personal mode with a key still needs relay consent on a remote origin", async () => {
    const ms = await freshStores();
    ms.saveModelSettings({
      mode: "personal",
      provider: "deepseek",
      model: "deepseek-chat",
      baseUrl: "https://api.deepseek.com",
    });
    ms.setModelKey("sk-secret");
    const blocked = ms.buildAIRequestBase();
    expect(ms.isAIBlockedRequest(blocked)).toBe(true);
    if (ms.isAIBlockedRequest(blocked)) expect(blocked.blocked).toBe("consent");

    ms.grantRelayConsent();
    const ok = ms.buildAIRequestBase();
    expect(ms.isAIBlockedRequest(ok)).toBe(false);
    if ("byok" in ok && ok.byok) {
      expect(ok.byok.apiKey).toBe("sk-secret");
      expect(ok.byok.baseUrl).toBe("https://api.deepseek.com");
      expect(ok.useRemoteAI).toBe(true);
    } else {
      throw new Error("expected a byok payload after consent");
    }

    ms.revokeRelayConsent();
    expect(ms.isAIBlockedRequest(ms.buildAIRequestBase())).toBe(true);
  });

  it("needs no relay consent on a local deployment", async () => {
    const ms = await freshStores("localhost");
    ms.saveModelSettings({
      mode: "personal",
      provider: "deepseek",
      model: "deepseek-chat",
      baseUrl: "https://api.deepseek.com",
    });
    ms.setModelKey("sk-secret");
    expect(ms.hasRelayConsent(ms.getModelSettings())).toBe(true);
    expect(ms.isAIBlockedRequest(ms.buildAIRequestBase())).toBe(false);
  });

  it("stores consent per hostname so another site's consent does not apply", async () => {
    const ms = await freshStores();
    ms.saveModelSettings({ relayConsentHost: "other.example.com", mode: "personal" });
    ms.setModelKey("sk-secret");
    expect(ms.hasRelayConsent(ms.getModelSettings())).toBe(false);
  });
});

it("does not persist credential-bearing addresses or reuse a key for another endpoint", async () => {
  installWindow("school.example.com");
  const ms = await freshStores();
  ms.saveModelSettings({ mode: "personal", baseUrl: "https://a.example.com/v1" });
  ms.setModelKey("test-only");
  ms.saveModelSettings({ baseUrl: "https://b.example.com/v1" });
  expect(ms.getModelKey()).toBe("");
  ms.saveModelSettings({ baseUrl: "https://example.com/?key=never-store" });
  expect(ms.getModelSettings().baseUrl).toBe("");
});

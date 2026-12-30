import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { StudentProfile } from "../types";

/**
 * #72: resume files are read in the browser and extraction follows the
 * selected model mode. These tests stub a minimal window + fetch to pin
 * the network contract: which host is called, with what payload, and
 * that failures never fall back to another path.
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
let fetchCalls: Array<{ url: string; init?: RequestInit }> = [];
let fetchImpl: ((url: string, init?: RequestInit) => Promise<unknown>) | null = null;

function installWindow(hostname = "school.example.com") {
  (globalThis as Record<string, unknown>).window = {
    location: { hostname },
    localStorage: storage,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

const originalFetch = globalThis.fetch;

beforeEach(() => {
  storage.clear();
  fetchCalls = [];
  fetchImpl = null;
  installWindow();
  (globalThis as Record<string, unknown>).fetch = (url: string, init?: RequestInit) => {
    fetchCalls.push({ url: String(url), init });
    if (!fetchImpl) throw new Error("unexpected fetch: " + String(url));
    return fetchImpl(String(url), init) as Promise<unknown>;
  };
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).fetch = originalFetch;
  vi.restoreAllMocks();
});

async function freshModules() {
  vi.resetModules();
  const settings = await import("../model-settings");
  const resume = await import("../resume-client");
  return { settings, resume };
}

function modeAwarePersonalSetup(settings: typeof import("../model-settings")) {
  settings.saveModelSettings({
    mode: "personal",
    provider: "deepseek",
    model: "deepseek-chat",
    baseUrl: "https://api.deepseek.com",
    relayConsentHost: "school.example.com",
  });
  settings.setModelKey("sk-secret");
}

const VALID_EXTRACT = {
  eligibility: {
    undergradSchool: "中山大学（岭南学院）",
    major: "经济学",
    rankScope: null,
    rankPercent: 15,
    baoyanStatus: null,
    englishTest: "IELTS",
    ieltsOverall: 7.0,
    ieltsListening: 7.5,
    ieltsReading: 8.0,
    ieltsWriting: 6.0,
    ieltsSpeaking: 6.5,
    toeflOverall: null,
    cet6Score: null,
    standardizedTest: "GRE",
    gmatScore: null,
    greScore: 325,
    greQuant: 168,
    prerequisites: ["微积分", "Python"],
  },
  competitiveness: {
    gpa: 3.74,
    gpaScale: 4,
    internships: [{ org: "某券商", role: "实习生", durationMonths: 4, highlight: "因子回测" }],
    research: [],
    competitions: [],
    overseasExperience: null,
  },
  preferences: {
    careerDirections: ["行研"],
    targetRegions: ["香港"],
    budgetMaxWan: 45,
    preferredDurationMaxMonths: 12,
    degreePreference: null,
  },
  snippets: {},
  unknownFields: [],
};

describe("readResumeFileInBrowser (#72)", () => {
  it("reads TXT/MD locally without any fetch", async () => {
    const { resume } = await freshModules();
    const file = new File(["GPA 3.74 雅思 7.0"], "resume.txt", { type: "text/plain" });
    const { text, kind } = await resume.readResumeFileInBrowser(file);
    expect(text).toContain("GPA 3.74");
    expect(kind).toBe("text");
    expect(fetchCalls.length).toBe(0);
  });

  it("refuses files over 8MB", async () => {
    const { resume } = await freshModules();
    const big = new File(["x"], "resume.txt");
    Object.defineProperty(big, "size", { value: 9 * 1024 * 1024 });
    await expect(resume.readResumeFileInBrowser(big)).rejects.toThrow("8MB");
  });
});

describe("extractProfileModeAware (#72)", () => {
  it("runs fully locally in rules mode — zero network", async () => {
    const { settings, resume } = await freshModules();
    settings.saveModelSettings({ mode: "rules" });
    const result = await resume.extractProfileModeAware("GPA 3.74/4.0 雅思 7.0 中山大学 微积分");
    expect(result.via).toBe("local-regex");
    expect(result.host).toBeNull();
    expect(result.profile.eligibility.undergradSchool).toBe("中山大学");
    expect(result.profile.eligibility.ieltsOverall).toBe(7);
    expect(result.profile.eligibility.prerequisites).toContain("微积分");
    expect(fetchCalls.length).toBe(0);
  });

  it("sends only the confirmed text to this site's backend in default mode", async () => {
    const { settings, resume } = await freshModules();
    settings.saveModelSettings({ mode: "default" });
    fetchImpl = async () => ({
      ok: true,
      json: async () => ({
        profile: { ...VALID_EXTRACT, confirmed: false },
        provider: "deepseek (deepseek-chat)",
      }),
    });
    const result = await resume.extractProfileModeAware("GPA 3.74 雅思 7.0 中山大学");
    expect(result.via).toBe("site-api");
    expect(result.host).toBe("school.example.com");
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe("/api/extract-profile");
    const body = JSON.parse(String(fetchCalls[0].init?.body));
    expect(Object.keys(body)).toEqual(["text"]);
  });

  it("calls the user's provider directly with their key in personal mode", async () => {
    const { settings, resume } = await freshModules();
    modeAwarePersonalSetup(settings);
    fetchImpl = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify(VALID_EXTRACT) } }],
      }),
    });
    const result = await resume.extractProfileModeAware("GPA 3.74 雅思 7.0 中山大学");

    expect(result.via).toBe("browser-direct");
    expect(result.host).toBe("api.deepseek.com");
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe("https://api.deepseek.com/chat/completions");
    const init = fetchCalls[0].init as { headers: Record<string, string>; body: string };
    expect(init.headers.Authorization).toBe("Bearer sk-secret");
    const payload = JSON.parse(init.body);
    expect(payload.model).toBe("deepseek-chat");
    // The site never receives the resume or the key.
    expect(fetchCalls[0].url).not.toContain("api/extract-profile");
    expect(JSON.stringify(init.body)).not.toContain("/api/");

    const profile = result.profile as StudentProfile;
    expect(profile.eligibility.undergradSchool).toBe("中山大学（岭南学院）");
    expect(profile.competitiveness.gpa).toBe(3.74);
    expect(profile.extractionMeta?.provider).toContain("browser-direct");
  });

  it("reports provider auth errors without retrying another path", async () => {
    const { settings, resume } = await freshModules();
    modeAwarePersonalSetup(settings);
    fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({}) });
    await expect(
      resume.extractProfileModeAware("GPA 3.74 雅思 7.0 中山大学")
    ).rejects.toThrow("401/403");
    expect(fetchCalls.length).toBe(1);
  });

  it("fails explicitly when the provider blocks browser connections — never relays through the site", async () => {
    const { settings, resume } = await freshModules();
    modeAwarePersonalSetup(settings);
    fetchImpl = async () => {
      throw new TypeError("Failed to fetch (CORS)");
    };
    await expect(
      resume.extractProfileModeAware("GPA 3.74 雅思 7.0 中山大学")
    ).rejects.toThrow("无法直连");
    // Only the provider call was attempted; /api/* was never contacted.
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toContain("api.deepseek.com");
  });

  it("rejects invalid model output instead of downgrading to regex", async () => {
    const { settings, resume } = await freshModules();
    modeAwarePersonalSetup(settings);
    fetchImpl = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: "not json" } }] }),
    });
    await expect(
      resume.extractProfileModeAware("GPA 3.74 雅思 7.0 中山大学")
    ).rejects.toThrow("JSON");
  });

  it("requires at least 20 chars and refuses to silently truncate long resumes", async () => {
    const { settings, resume } = await freshModules();
    settings.saveModelSettings({ mode: "rules" });
    await expect(resume.extractProfileModeAware("太短")).rejects.toThrow("未读取到足够");
    await expect(
      resume.extractProfileModeAware("微积分".repeat(7000))
    ).rejects.toThrow("不会静默截断");
  });

  it("explains the receiver for each mode", async () => {
    const { resume } = await freshModules();
    expect(resume.extractionReceiverNotice("browser-direct", "api.deepseek.com")).toContain(
      "直接发送至 api.deepseek.com，本站不接收简历和密钥"
    );
    expect(resume.extractionReceiverNotice("site-api", "x.test")).toContain("本站 x.test");
    expect(resume.extractionReceiverNotice("local-regex", null)).toContain("不发送任何请求");
  });
});

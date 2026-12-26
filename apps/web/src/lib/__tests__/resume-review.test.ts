import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

/**
 * #72 评审补充：选文件只做本地读取（零请求）；正文进入可编辑预览；
 * 取消丢弃（零请求）；确认后才发送且只发送编辑后的文本。
 * 两个入口（顾问对话 / 背景沙盘）共用本会话，故在会话层直接锁定契约。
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
let fetchCalls: Array<{ url: string; body?: unknown }> = [];
let fetchImpl: ((url: string, init?: RequestInit) => Promise<unknown>) | null = null;
const originalFetch = globalThis.fetch;

beforeEach(() => {
  storage.clear();
  fetchCalls = [];
  fetchImpl = null;
  (globalThis as Record<string, unknown>).window = {
    location: { hostname: "school.example.com" },
    localStorage: storage,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as Record<string, unknown>).fetch = (url: string, init?: RequestInit) => {
    fetchCalls.push({ url: String(url), body: init?.body });
    if (!fetchImpl) throw new Error("unexpected fetch: " + String(url));
    return fetchImpl(String(url), init) as Promise<unknown>;
  };
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).fetch = originalFetch;
  vi.restoreAllMocks();
});

async function fresh() {
  vi.resetModules();
  const settings = await import("../model-settings");
  const review = await import("../resume-review");
  const session = review.createResumeReviewSession();
  return { settings, review, session };
}

const RESUME_TEXT =
  "张三 中山大学岭南学院 经济学 GPA 3.74/4.0 雅思 7.0 实习：券商行研 微积分 线性代数";

describe("resume review session (#72 评审)", () => {
  it("selecting a file only reads locally — zero requests in every mode", async () => {
    for (const mode of ["rules", "default", "personal"] as const) {
      const { settings, session } = await fresh();
      settings.saveModelSettings({ mode });
      if (mode === "personal") {
        settings.saveModelSettings({
          mode: "personal",
          provider: "deepseek",
          model: "deepseek-chat",
          baseUrl: "https://api.deepseek.com",
          relayConsentHost: "school.example.com",
        });
        settings.setModelKey("sk-secret");
      }
      const file = new File([RESUME_TEXT], "resume.txt", { type: "text/plain" });
      await session.selectFile(file);
      const st = session.getState();
      expect(st.status).toBe("reviewing");
      expect(st.fileName).toBe("resume.txt");
      expect(st.text).toContain("GPA 3.74");
      expect(st.receiverNotice.length).toBeGreaterThan(0);
    }
    expect(fetchCalls.length).toBe(0);
  });

  it("cancel discards the review with zero requests", async () => {
    const { session } = await fresh();
    await session.selectFile(
      new File([RESUME_TEXT], "resume.txt", { type: "text/plain" })
    );
    session.cancel();
    expect(session.getState().status).toBe("idle");
    expect(fetchCalls.length).toBe(0);
    // confirm after cancel is a no-op — nothing can be sent from idle.
    const result = await session.confirm();
    expect(result).toBeNull();
    expect(fetchCalls.length).toBe(0);
  });

  it("confirm sends only the edited text, nothing else", async () => {
    const { settings, session } = await fresh();
    settings.saveModelSettings({ mode: "default" });
    fetchImpl = async () => ({
      ok: true,
      json: async () => ({ profile: { confirmed: false }, provider: "x (y)" }),
    });

    await session.selectFile(
      new File([RESUME_TEXT], "resume.txt", { type: "text/plain" })
    );
    // The user deletes their name and phone from the preview.
    const edited = RESUME_TEXT.replace("张三 ", "").replace("GPA 3.74/4.0", "GPA 3.74 / 4.0 制");
    session.setText(edited);
    const profile = await session.confirm();

    expect(profile).not.toBeNull();
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe("/api/extract-profile");
    expect(JSON.parse(String(fetchCalls[0].body))).toEqual({ text: edited });
    expect(session.getState().status).toBe("idle");
  });

  it("personal mode sends the edited text directly to the provider — never this site", async () => {
    const { settings, session } = await fresh();
    settings.saveModelSettings({
      mode: "personal",
      provider: "deepseek",
      model: "deepseek-chat",
      baseUrl: "https://api.deepseek.com",
      relayConsentHost: "school.example.com",
    });
    settings.setModelKey("sk-secret");

    const valid = {
      eligibility: {
        undergradSchool: null, major: null, rankScope: null, rankPercent: null,
        baoyanStatus: null, englishTest: "IELTS", ieltsOverall: 7, ieltsListening: null,
        ieltsReading: null, ieltsWriting: null, ieltsSpeaking: null, toeflOverall: null,
        cet6Score: null, standardizedTest: null, gmatScore: null, greScore: null,
        greQuant: null, prerequisites: [],
      },
      competitiveness: {
        gpa: null, gpaScale: null, internships: [], research: [],
        competitions: [], overseasExperience: null,
      },
      preferences: {
        careerDirections: [], targetRegions: [], budgetMaxWan: null,
        preferredDurationMaxMonths: null, degreePreference: null,
      },
    };
    fetchImpl = async () => ({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify(valid) } }],
      }),
    });

    await session.selectFile(
      new File([RESUME_TEXT], "resume.txt", { type: "text/plain" })
    );
    const edited = RESUME_TEXT.replace("张三 ", "");
    session.setText(edited);
    const profile = await session.confirm();

    expect(profile).not.toBeNull();
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe("https://api.deepseek.com/chat/completions");
    const payload = JSON.parse(String(fetchCalls[0].body)) as {
      messages: Array<{ content: string }>;
    };
    expect(payload.messages[payload.messages.length - 1].content).toBe(edited);
    expect(fetchCalls[0].url).not.toContain("/api/");
  });

  it("rules mode confirms with zero network", async () => {
    const { settings, session } = await fresh();
    settings.saveModelSettings({ mode: "rules" });
    await session.selectFile(
      new File([RESUME_TEXT], "resume.txt", { type: "text/plain" })
    );
    const profile = await session.confirm();
    expect(profile).not.toBeNull();
    expect(fetchCalls.length).toBe(0);
  });

  it("a failed extraction returns to reviewing with the error shown", async () => {
    const { settings, session } = await fresh();
    settings.saveModelSettings({ mode: "default" });
    fetchImpl = async () => ({ ok: false, json: async () => ({ error: "服务暂不可用" }) });

    await session.selectFile(
      new File([RESUME_TEXT], "resume.txt", { type: "text/plain" })
    );
    const edited = RESUME_TEXT.replace("张三 ", "");
    session.setText(edited);
    const profile = await session.confirm();

    expect(profile).toBeNull();
    const st = session.getState();
    expect(st.status).toBe("reviewing");
    expect(st.error).toBeTruthy();
    // The edited text is preserved so the user can retry.
    expect(st.text).toBe(edited);
    expect(fetchCalls.length).toBe(1);
    // Confirm calls the same single endpoint again with the same edited text.
    fetchImpl = async () => ({
      ok: true,
      json: async () => ({ profile: { confirmed: false }, provider: "x (y)" }),
    });
    await session.confirm();
    expect(fetchCalls.length).toBe(2);
    expect(JSON.parse(String(fetchCalls[1].body))).toEqual({ text: edited });
  });

  it("an unreadable short file lands in idle with an error and zero requests", async () => {
    const { session } = await fresh();
    await session.selectFile(new File(["太短"], "resume.txt", { type: "text/plain" }));
    const st = session.getState();
    expect(st.status).toBe("idle");
    expect(st.error).toContain("未读取到足够");
    expect(fetchCalls.length).toBe(0);
  });

  it("the receiver notice names the right destination per mode", async () => {
    const { settings, review } = await fresh();
    settings.saveModelSettings({ mode: "rules" });
    expect(review.currentReceiverNotice()).toContain("不发送任何请求");
    settings.saveModelSettings({ mode: "default" });
    expect(review.currentReceiverNotice()).toContain("本站 school.example.com");
    settings.saveModelSettings({
      mode: "personal",
      provider: "deepseek",
      model: "deepseek-chat",
      baseUrl: "https://api.deepseek.com",
    });
    expect(review.currentReceiverNotice()).toContain(
      "直接发送至 api.deepseek.com，本站不接收简历和密钥"
    );
  });
});

it.each(["rules", "host", "model", "path"])("requires fresh confirmation after a %s change", async scenario => {
  const { settings, session } = await fresh();
  settings.saveModelSettings({ mode: scenario === "rules" ? "rules" : "personal",
    baseUrl: "https://a.example.com/team/v1", model: "first" });
  await session.selectFile(new File([RESUME_TEXT], "local.txt"));
  session.setText(RESUME_TEXT + " edited");
  if (scenario === "rules") settings.saveModelSettings({ mode: "default" });
  else if (scenario === "model") settings.saveModelSettings({ model: "second" });
  else settings.saveModelSettings({ baseUrl: scenario === "host"
    ? "https://b.example.com/team/v1" : "https://a.example.com/other/v1" });
  settings.setModelKey("test-only");
  expect(await session.confirm()).toBeNull();
  expect(fetchCalls).toHaveLength(0);
  expect(session.getState()).toMatchObject({ status: "reviewing", text: RESUME_TEXT + " edited",
    error: expect.stringContaining("再次确认") });
  await session.confirm();
  expect(fetchCalls).toHaveLength(1);
  expect(fetchCalls[0].url).toBe(scenario === "rules" ? "/api/extract-profile"
    : settings.getModelSettings().baseUrl + "/chat/completions");
});

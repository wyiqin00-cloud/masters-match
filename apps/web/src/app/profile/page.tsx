"use client";

import { AGENT_STORAGE_KEY, SANDBOX_STORAGE_KEY } from "@/lib/profile-sync";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Upload,
  FileText,
  Sparkles,
  CheckCircle2,
  RotateCcw,
  Plus,
  Trash2,
  ArrowRight,
  ShieldAlert,
} from "lucide-react";
import { useApp } from "@/components/AppContext";
import { currentReceiverNotice } from "@/lib/resume-review";
import {
  extractProfileModeAware,
  readResumeFileInBrowser,
} from "@/lib/resume-client";
import {
  aiBlockedMessage,
  isAIBlockedRequest,
  buildAIRequestBase,
} from "@/lib/model-settings";
import {
  DEMO_RESUME_SAMPLE,
  countProfileFilled,
  createDemoLingnanProfile,
  createEmptyProfile,
  mergeProfileWithDefaults,
  isSubstantiveInternship,
} from "@/lib/client-profile";
import type { StudentProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

const PRESET_PREREQS = [
  "微积分",
  "线性代数",
  "概率统计",
  "计量经济学",
  "宏微观经济学",
  "公司金融",
  "会计学",
  "Python",
  "R / Stata",
  "SQL",
];

import { PROFILE_REGIONS as REGION_OPTIONS, profileRegions } from "@/lib/regions";

export default function ProfilePage() {
  const { profileReady } = useApp();
  if (!profileReady) return <p role="status" className="p-6">正在读取本机档案…</p>;
  return <ProfileEditor />;
}

function ProfileEditor() {
  const router = useRouter();
  const { profile, setProfile, resetProfile, account } = useApp();
  const [draft, setDraft] = useState<StudentProfile>(profile);
  const [mode, setMode] = useState<"resume" | "manual">("resume");
  const [resumeText, setResumeText] = useState("");
  const generation = useRef(0);
  const [extracting, setExtracting] = useState(false);
  const [extractNote, setExtractNote] = useState<string | null>(null);
  const [rawPreview, setRawPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);
  const [newPrereq, setNewPrereq] = useState("");
  const [newResearch, setNewResearch] = useState("");
  const [newComp, setNewComp] = useState("");
  const [newCareer, setNewCareer] = useState("");

  const { filled, total } = countProfileFilled(draft);

  const [receiverNotice, setReceiverNotice] = useState(currentReceiverNotice);

  const handleExtractText = async () => {
    if (!resumeText.trim()) return;
    const destination = currentReceiverNotice();
    if (destination !== receiverNotice) {
      setReceiverNotice(destination);
      setError("接收方或模型已变化，请核对说明后再次确认。");
      return;
    }
    const attempt = ++generation.current;
    setExtracting(true);
    setError(null);
    setExtractNote(null);
    try {
      // Mode-aware (#72): personal model → browser direct; rules → local
      // regex; default → this site's backend. The text is exactly what the
      // user sees and edited in the textarea above.
      const result = await extractProfileModeAware(resumeText);
      setDraft(mergeProfileWithDefaults(result.profile));
      setRawPreview(resumeText);
      setExtractNote(
        `已完成结构化拆分（引擎：${result.provider}）。未提及的字段已留空标为「未知」，请你逐项核对纠错后再点击确认。`
      );
      setMode("manual");
    } catch (err) {
      if (attempt !== generation.current) return;
      setError(err instanceof Error ? err.message : "解析失败");
    } finally {
      if (attempt === generation.current) setExtracting(false);
    }
  };

  const handlePdfUpload = async (file: File) => {
    const attempt = ++generation.current;
    setError(null);
    setExtractNote(null);
    try {
      // The file is read in this browser only (#72) — nothing is uploaded.
      const { text, kind } = await readResumeFileInBrowser(file);
      if (!text.trim() || text.trim().length < 20) {
        throw new Error(
          "未读取到足够的文字内容（扫描版 PDF 无法识别）。请直接粘贴文本，或改用文字版 PDF。"
        );
      }
      setReceiverNotice(currentReceiverNotice());
      setResumeText(text);
      setExtractNote(
        `已在浏览器本地读取${kind === "pdf" ? "PDF 文字层" : "文件"}（原件未上传本站服务器）。请核对下方正文、删去不愿发送的内容，再点击「由 AI 按字段拆分」。`
      );
    } catch (err) {
      if (attempt !== generation.current) return;
      setError(err instanceof Error ? err.message : "文件读取失败");
    }
  };

  const regions = profileRegions(draft.preferences.targetRegions);
  const saveAndGo = (goDiscover: boolean) => {
    const toeflValues = [
      draft.eligibility.toeflReading,
      draft.eligibility.toeflListening,
      draft.eligibility.toeflWriting,
      draft.eligibility.toeflSpeaking,
    ];
    if (
      (draft.eligibility.toeflOverall !== null &&
        (!Number.isInteger(draft.eligibility.toeflOverall) ||
          draft.eligibility.toeflOverall < 0 ||
          draft.eligibility.toeflOverall > 120)) ||
      toeflValues.some((v) => v !== null && (!Number.isInteger(v) || v < 0 || v > 30))
    ) {
      setError("托福总分须为 0–120 的整数，单项成绩须为 0–30 的整数");
      return;
    }
    setError(null);
    const confirmed: StudentProfile = {
      ...draft,
      preferences: { ...draft.preferences, targetRegions: regions },
      confirmed: true,
      updatedAt: new Date().toISOString(),
      competitiveness: {
        ...draft.competitiveness,
        internships: draft.competitiveness.internships.filter(isSubstantiveInternship),
      },
    };
    setProfile(confirmed);
    setDraft(confirmed);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2000);
    if (goDiscover) {
      router.push("/discover");
    }
  };

  const loadDemo = () => {
    generation.current++;
    setExtracting(false);
    const demo = createDemoLingnanProfile();
    setDraft({ ...demo, confirmed: false });
    setRawPreview(null);
    setSavedToast(false);
    setMode("manual");
    setExtractNote("正在预览岭南学院示例。只有点击保存才会替换本机档案。");
  };

  const updateElig = (patch: Partial<StudentProfile["eligibility"]>) =>
    setDraft((d) => ({ ...d, eligibility: { ...d.eligibility, ...patch } }));
  const updateComp = (patch: Partial<StudentProfile["competitiveness"]>) =>
    setDraft((d) => ({
      ...d,
      competitiveness: { ...d.competitiveness, ...patch },
    }));
  const updatePref = (patch: Partial<StudentProfile["preferences"]>) =>
    setDraft((d) => ({ ...d, preferences: { ...d.preferences, ...patch } }));

  const togglePrereq = (item: string) => {
    const exists = draft.eligibility.prerequisites.includes(item);
    updateElig({
      prerequisites: exists
        ? draft.eligibility.prerequisites.filter((x) => x !== item)
        : [...draft.eligibility.prerequisites, item],
    });
  };

  const toggleRegion = (r: string) => {
    const exists = regions.includes(r);
    updatePref({
      targetRegions: exists
        ? regions.filter((x) => x !== r)
        : [...regions, r],
    });
  };

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 pb-28">
      {/* Header */}
      <div className="pt-8 pb-6 border-b border-rule flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-brass mb-1.5">
            Student Profile · Document-to-Decision
          </div>
          <h1 className="font-serif text-[34px] text-ink leading-tight">
            三层可编辑个人档案
          </h1>
          <p className="text-[13px] text-ink-secondary mt-1.5 max-w-[640px]">
            两条匹配路径共用同一份档案。简历未提及的字段会被严格标记为「未知」——系统不会替你填充默认值，也不会把未知算作短板。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadDemo}
            className="h-9 px-3.5 text-[12.5px] border border-brass-border bg-brass-soft text-brass rounded-full hover:border-brass transition-colors"
          >
            载入岭院示例档案
          </button>
          <button
            onClick={() => {
              generation.current++;
              setExtracting(false);
              setError(null);
              setResumeText("");
              setSavedToast(false);
              setNewPrereq("");
              setNewResearch("");
              setNewComp("");
              setNewCareer("");
              if (!account) {
                try {
                  localStorage.removeItem(AGENT_STORAGE_KEY);
                  localStorage.removeItem(SANDBOX_STORAGE_KEY);
                  for (const key of Object.keys(sessionStorage)) {
                    if (key.startsWith("#shortlist-")) sessionStorage.removeItem(key);
                  }
                } catch { /* Storage may be disabled. Still clear in-memory data. */ }
              }
              resetProfile();
              setDraft(createEmptyProfile());
              setRawPreview(null);
              setExtractNote(null);
            }}
            className="h-9 px-3 text-[12.5px] border border-rule bg-paper-card text-ink-muted rounded-full hover:text-ink hover:border-rule-strong flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>清空</span>
          </button>
        </div>
      </div>

      <div className="my-4 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>{account ? "账号模式 · 本次修改需手动同步，刷新后请重新登录" : "游客模式 · 仅保存在此浏览器"}</span>
        <Link href="/account" className="underline underline-offset-4 text-oxford">
          {account ? "同步档案或退出账号" : "登录找回档案"}
        </Link>
      </div>
      {/* Nickname — optional, local-only salutation (#156) */}
      <div className="py-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule/60">
        <label htmlFor="profile-nickname" className="text-[13px] font-medium text-ink">
          怎么称呼你？
        </label>
        <input
          id="profile-nickname"
          value={draft.nickname ?? ""}
          onChange={(e) =>
            setDraft((d) => ({ ...d, nickname: e.target.value.trim() || null }))
          }
          placeholder="选填 · 如：小林。仅保存在本机，用于下次访问时欢迎你"
          maxLength={20}
          className="h-9 px-3 w-80 max-w-full bg-paper border border-dashed border-rule-strong rounded-[3px] text-[13px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-oxford transition-colors"
        />
        <span className="text-[11.5px] text-ink-faint">
          不计入完整度，也不影响匹配结果；旧档案没有昵称可继续留空。
        </span>
      </div>

      {/* Mode Switch */}
      <div className="py-5 flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 bg-paper-well border border-rule rounded-[4px]">
          <button
            onClick={() => setMode("resume")}
            className={cn(
              "px-4 py-1.5 text-[13px] rounded-[3px] flex items-center gap-1.5 transition-all",
              mode === "resume"
                ? "bg-paper-card text-oxford font-medium border border-rule shadow-sm"
                : "text-ink-secondary hover:text-ink"
            )}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>简历智能拆分</span>
          </button>
          <button
            onClick={() => setMode("manual")}
            className={cn(
              "px-4 py-1.5 text-[13px] rounded-[3px] flex items-center gap-1.5 transition-all",
              mode === "manual"
                ? "bg-paper-card text-oxford font-medium border border-rule shadow-sm"
                : "text-ink-secondary hover:text-ink"
            )}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>核对 / 手动编辑</span>
          </button>
        </div>

        <div className="flex items-center gap-3 font-mono text-[11px] text-ink-muted">
          <span>完整度</span>
          <div className="w-28 h-1.5 bg-paper-dark rounded-full overflow-hidden">
            <div
              className="h-full bg-oxford transition-all duration-300"
              style={{ width: `${Math.round((filled / total) * 100)}%` }}
            />
          </div>
          <span className="tabular-nums text-oxford font-medium">
            {filled}/{total}
          </span>
        </div>
      </div>

      {extractNote && (
        <div className="mb-6 p-3.5 bg-status-passBg border border-status-pass/25 rounded-[4px] text-[13px] text-status-pass flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{extractNote}</span>
        </div>
      )}

      {error && (
        <div className="mb-6 p-3.5 bg-status-failBg border border-status-fail/25 rounded-[4px] text-[13px] text-status-fail flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {mode === "resume" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* PDF Upload Zone */}
          <div className="lg:col-span-5">
            <label className="block vellum-card p-8 rounded-[4px] border-dashed border-2 border-rule-strong hover:border-oxford cursor-pointer transition-colors text-center h-full flex flex-col items-center justify-center">
              <input
                type="file"
                accept=".pdf,.txt,.md"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handlePdfUpload(f);
                }}
              />
              <span className="w-12 h-12 rounded-full bg-oxford-soft border border-oxford-border text-oxford flex items-center justify-center mb-4">
                <Upload className="w-5 h-5" />
              </span>
              <h2 className="font-serif text-[22px] text-ink">
                拖入或点击上传简历
              </h2>
              <p className="text-[12.5px] text-ink-muted mt-2 max-w-[280px] leading-relaxed">
                支持文字版 PDF / TXT / MD（不超过 8MB）。文件在浏览器本地读取，原件不上传本站服务器；正文经你核对删改后才会用于解析。
              </p>
              <span className="mt-5 px-4 py-1.5 text-[12px] border border-oxford text-oxford rounded-full">
                选择本地文件
              </span>
            </label>
          </div>

          {/* Paste Text Zone */}
          <div className="lg:col-span-7 vellum-card p-6 rounded-[4px]">
            <div className="flex items-center justify-between mb-3">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-muted">
                或直接粘贴简历正文
              </span>
              <button
                type="button"
                onClick={() => setResumeText(DEMO_RESUME_SAMPLE)}
                className="text-[12px] text-oxford hover:underline"
              >
                填入岭院示例简历
              </button>
            </div>
            <textarea
              value={resumeText}
              onChange={(e) => setResumeText(e.target.value)}
              rows={10}
              placeholder="在此粘贴教育背景、GPA/排名、语言与标化成绩、已修先修课、实习与科研经历、申请意向..."
              className="w-full p-3.5 bg-paper border border-rule rounded-[4px] text-[13px] leading-relaxed text-ink placeholder:text-ink-faint focus:outline-none focus:border-oxford resize-y"
            />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11.5px] text-ink-faint">
                若无简历，也可直接切到「核对 / 手动编辑」从空白开始填写。
              </span>
              <span className="w-full text-[11.5px] text-ink-secondary order-first">
                {receiverNotice}
              </span>
              <button
                onClick={handleExtractText}
                disabled={extracting || resumeText.trim().length < 20}
                className="h-10 px-5 bg-oxford text-paper-light rounded-[4px] text-[13px] font-medium hover:bg-oxford-hover disabled:opacity-45 flex items-center gap-2 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{extracting ? "AI 正在拆分字段..." : "由 AI 按字段拆分"}</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Optional Resume Preview on the left */}
          {rawPreview && (
            <div className="lg:col-span-4 lg:sticky lg:top-[76px] vellum-card p-5 rounded-[4px]">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-brass mb-2">
                原文切片对照（仅本地可见）
              </div>
              <pre className="whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-ink-secondary max-h-[60vh] overflow-y-auto p-3 bg-paper border border-rule rounded-[3px]">
                {rawPreview}
              </pre>
            </div>
          )}

          <div
            className={cn(
              "space-y-6",
              rawPreview ? "lg:col-span-8" : "lg:col-span-12"
            )}
          >
            {/* L1: 申请资格 */}
            <section className="vellum-card p-6 rounded-[4px]">
              <div className="flex items-baseline justify-between pb-3 mb-5 border-b border-rule">
                <div>
                  <span className="font-mono text-[10.5px] uppercase tracking-[0.15em] text-oxford">
                    Layer 01 · Eligibility
                  </span>
                  <h2 className="font-serif text-[23px] text-ink mt-0.5">
                    申请资格（决定能否申请）
                  </h2>
                </div>
                <span className="text-[11.5px] text-ink-faint">未填项保持未知</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <Field label="本科院校">
                  <input
                    value={draft.eligibility.undergradSchool ?? ""}
                    onChange={(e) =>
                      updateElig({ undergradSchool: e.target.value || null })
                    }
                    placeholder="如：中山大学（岭南学院）"
                    className={inputCls(Boolean(draft.eligibility.undergradSchool))}
                  />
                </Field>
                <Field label="本科专业">
                  <input
                    value={draft.eligibility.major ?? ""}
                    onChange={(e) =>
                      updateElig({ major: e.target.value || null })
                    }
                    placeholder="如：经济学 / 金融学"
                    className={inputCls(Boolean(draft.eligibility.major))}
                  />
                </Field>
                <Field label="推免状态">
                  <select
                    value={draft.eligibility.baoyanStatus ?? ""}
                    onChange={(e) =>
                      updateElig({
                        baoyanStatus:
                          (e.target.value as StudentProfile["eligibility"]["baoyanStatus"]) ||
                          null,
                      })
                    }
                    className={inputCls(Boolean(draft.eligibility.baoyanStatus))}
                  >
                    <option value="">未知</option>
                    <option value="已获推免">已获推免</option>
                    <option value="有望推免">有望推免</option>
                    <option value="走统考/境外">走统考 / 境外</option>
                    <option value="不确定">不确定</option>
                  </select>
                </Field>
                <Field label="排名口径 & 百分比 (%)">
                  <div className="flex gap-2">
                    <select
                      value={draft.eligibility.rankScope ?? ""}
                      onChange={(e) =>
                        updateElig({
                          rankScope:
                            (e.target.value as StudentProfile["eligibility"]["rankScope"]) ||
                            null,
                        })
                      }
                      className={cn(
                        inputCls(Boolean(draft.eligibility.rankScope)),
                        "w-24 shrink-0"
                      )}
                    >
                      <option value="">口径</option>
                      <option value="专业">专业</option>
                      <option value="年级">年级</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={draft.eligibility.rankPercent ?? ""}
                      onChange={(e) =>
                        updateElig({
                          rankPercent: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      placeholder="前 %（如 15）"
                      className={inputCls(draft.eligibility.rankPercent !== null)}
                    />
                  </div>
                </Field>
                <Field label="雅思总分 (IELTS)">
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={9}
                    value={draft.eligibility.ieltsOverall ?? ""}
                    onChange={(e) =>
                      updateElig({
                        englishTest: e.target.value ? "IELTS" : draft.eligibility.englishTest,
                        ieltsOverall: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder="未知（如 7.0）"
                    className={inputCls(draft.eligibility.ieltsOverall !== null)}
                  />
                </Field>
                <Field label="雅思单项 (听/读/写/说)">
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        ["ieltsListening", "听"],
                        ["ieltsReading", "读"],
                        ["ieltsWriting", "写"],
                        ["ieltsSpeaking", "说"],
                      ] as const
                    ).map(([k, lbl]) => (
                      <input
                        key={k}
                        type="number"
                        step="0.5"
                        min={0}
                        max={9}
                        value={draft.eligibility[k] ?? ""}
                        onChange={(e) =>
                          updateElig({
                            [k]: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        placeholder={lbl}
                        className={cn(inputCls(draft.eligibility[k] !== null), "px-2 text-center")}
                      />
                    ))}
                  </div>
                </Field>
                <Field label="托福总分 (TOEFL)">
                  <div className="flex gap-2">
                    <select
                      value={draft.eligibility.toeflScale ?? "legacy"}
                      onChange={(e) =>
                        updateElig({
                          toeflScale: e.target.value as "legacy" | "new",
                          toeflOverall: null,
                        })
                      }
                      className={cn(
                        inputCls(true),
                        "w-32 shrink-0"
                      )}
                    >
                      <option value="legacy">旧制 0–120</option>
                      <option value="new">新制 1–6</option>
                    </select>
                    <input
                      type="number"
                      min={draft.eligibility.toeflScale === "new" ? 1 : 0}
                      max={draft.eligibility.toeflScale === "new" ? 6 : 120}
                      step={draft.eligibility.toeflScale === "new" ? 0.5 : 1}
                      value={draft.eligibility.toeflOverall ?? ""}
                      onChange={(e) =>
                        updateElig({
                          englishTest: e.target.value ? "TOEFL" : draft.eligibility.englishTest,
                          toeflOverall: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      placeholder={
                        draft.eligibility.toeflScale === "new"
                          ? "未知（如 5.0）"
                          : "未知（如 105）"
                      }
                      className={inputCls(draft.eligibility.toeflOverall !== null)}
                    />
                  </div>
                </Field>
                <Field label="托福单项 (读/听/写/说)">
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        ["toeflReading", "读"],
                        ["toeflListening", "听"],
                        ["toeflWriting", "写"],
                        ["toeflSpeaking", "说"],
                      ] as const
                    ).map(([k, lbl]) => (
                      <input
                        key={k}
                        type="number"
                        step={1}
                        min={0}
                        max={30}
                        value={draft.eligibility[k] ?? ""}
                        onChange={(e) =>
                          updateElig({
                            [k]: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        placeholder={lbl}
                        className={cn(inputCls(draft.eligibility[k] !== null), "px-2 text-center")}
                      />
                    ))}
                  </div>
                </Field>
                <Field label="GMAT 成绩">
                  <input
                    type="number"
                    min={200}
                    max={805}
                    value={draft.eligibility.gmatScore ?? ""}
                    onChange={(e) =>
                      updateElig({
                        gmatScore: e.target.value ? Number(e.target.value) : null,
                        standardizedTest: e.target.value ? "GMAT" : draft.eligibility.standardizedTest,
                      })
                    }
                    placeholder="未知"
                    className={inputCls(draft.eligibility.gmatScore !== null)}
                  />
                </Field>
                <Field label="GRE 总分 / Q / V">
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={260}
                      max={340}
                      value={draft.eligibility.greScore ?? ""}
                      onChange={(e) =>
                        updateElig({
                          greScore: e.target.value ? Number(e.target.value) : null,
                          standardizedTest: e.target.value ? "GRE" : draft.eligibility.standardizedTest,
                        })
                      }
                      placeholder="总分"
                      className={inputCls(draft.eligibility.greScore !== null)}
                    />
                    <input
                      type="number"
                      min={130}
                      max={170}
                      value={draft.eligibility.greQuant ?? ""}
                      onChange={(e) =>
                        updateElig({
                          greQuant: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      placeholder="Q"
                      className={cn(inputCls(draft.eligibility.greQuant !== null), "w-20 shrink-0")}
                    />
                    <input
                      type="number"
                      min={130}
                      max={170}
                      value={draft.eligibility.greVerbal ?? ""}
                      onChange={(e) =>
                        updateElig({
                          greVerbal: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      placeholder="V"
                      className={cn(inputCls(draft.eligibility.greVerbal !== null), "w-20 shrink-0")}
                    />
                  </div>
                </Field>
              </div>

              <div className="mt-5 pt-4 border-t border-rule/70">
                <div className="text-[12px] text-ink-secondary mb-2">
                  已修核心先修课程（点选或添加）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Array.from(
                    new Set([...PRESET_PREREQS, ...draft.eligibility.prerequisites])
                  ).map((item) => {
                    const active = draft.eligibility.prerequisites.includes(item);
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => togglePrereq(item)}
                        className={cn(
                          "px-2.5 py-1 text-[12px] rounded-full border transition-colors",
                          active
                            ? "bg-oxford text-paper-light border-oxford"
                            : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                        )}
                      >
                        {item}
                      </button>
                    );
                  })}
                  <div className="inline-flex items-center gap-1 ml-1">
                    <input
                      value={newPrereq}
                      onChange={(e) => setNewPrereq(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && newPrereq.trim()) {
                          e.preventDefault();
                          togglePrereq(newPrereq.trim());
                          setNewPrereq("");
                        }
                      }}
                      placeholder="+ 自定义课程"
                      className="h-7 px-2.5 w-28 text-[12px] bg-paper-card border border-dashed border-rule-strong rounded-full focus:outline-none focus:border-oxford"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* L2: 竞争力 */}
            <section className="vellum-card p-6 rounded-[4px]">
              <div className="flex items-baseline justify-between pb-3 mb-5 border-b border-rule">
                <div>
                  <span className="font-mono text-[10.5px] uppercase tracking-[0.15em] text-brass">
                    Layer 02 · Competitiveness
                  </span>
                  <h2 className="font-serif text-[23px] text-ink mt-0.5">
                    竞争力（分析优势与短板）
                  </h2>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
                <Field label="GPA 数值">
                  <input
                    type="number"
                    step="0.01"
                    value={draft.competitiveness.gpa ?? ""}
                    onChange={(e) =>
                      updateComp({
                        gpa: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder="如 3.72 或 87.5"
                    className={inputCls(draft.competitiveness.gpa !== null)}
                  />
                </Field>
                <Field label="满分制">
                  <select
                    value={draft.competitiveness.gpaScale ?? ""}
                    onChange={(e) =>
                      updateComp({ gpaScale: e.target.value ? Number(e.target.value) : null })
                    }
                    className={inputCls(true)}
                  >
                    <option value="">满分制待补填</option>
                    <option value={4}>4.0 制</option>
                    <option value={4.3}>4.3 制</option>
                    <option value={5}>5.0 制</option>
                    <option value={100}>百分制（100）</option>
                  </select>
                </Field>
                <Field label="海外交换 / 暑校经历">
                  <input
                    value={draft.competitiveness.overseasExperience ?? ""}
                    onChange={(e) =>
                      updateComp({ overseasExperience: e.target.value || null })
                    }
                    placeholder="未知（如：大三欧洲交换一学期）"
                    className={inputCls(Boolean(draft.competitiveness.overseasExperience))}
                  />
                </Field>
              </div>

              {/* Internships */}
              <div className="mb-5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[12.5px] font-medium text-ink">
                    实习经历（{draft.competitiveness.internships.length}）
                  </span>
                  <button
                    type="button"
                      onClick={() =>
                        updateComp({
                          internships: [
                            ...draft.competitiveness.internships,
                            {
                              org: "",
                              role: "",
                              durationMonths: null,
                              highlight: "",
                              quality: "待评估",
                            },
                          ],
                        })
                      }
                    className="text-[12px] text-oxford flex items-center gap-1 hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>添加实习</span>
                  </button>
                </div>
                <div className="space-y-2.5">
                  {draft.competitiveness.internships.map((it, idx) => (
                    <div
                      key={idx}
                      className="p-3 bg-paper border border-rule rounded-[3px] grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                    >
                      <input
                        value={it.org}
                        onChange={(e) => {
                          const next = [...draft.competitiveness.internships];
                          next[idx] = { ...it, org: e.target.value };
                          updateComp({ internships: next });
                        }}
                        placeholder="机构（如：头部券商研究所）"
                        className="sm:col-span-3 h-8 px-2.5 text-[12.5px] bg-paper-card border border-rule rounded-[3px]"
                      />
                      <input
                        value={it.role}
                        onChange={(e) => {
                          const next = [...draft.competitiveness.internships];
                          next[idx] = { ...it, role: e.target.value };
                          updateComp({ internships: next });
                        }}
                        placeholder="岗位（如：行研实习生）"
                        className="sm:col-span-3 h-8 px-2.5 text-[12.5px] bg-paper-card border border-rule rounded-[3px]"
                      />
                      <input
                        value={it.highlight}
                        onChange={(e) => {
                          const next = [...draft.competitiveness.internships];
                          next[idx] = { ...it, highlight: e.target.value };
                          updateComp({ internships: next });
                        }}
                        placeholder="核心工作与量化产出"
                        className="sm:col-span-3 h-8 px-2.5 text-[12.5px] bg-paper-card border border-rule rounded-[3px]"
                      />
                      <select
                        value={it.quality ?? "待评估"}
                        onChange={(e) => {
                          const next = [...draft.competitiveness.internships];
                          next[idx] = {
                            ...it,
                            quality: e.target.value as
                              | "头部机构"
                              | "知名企业"
                              | "常规实习"
                              | "待评估",
                          };
                          updateComp({ internships: next });
                        }}
                        title="实习质量层级"
                        className="sm:col-span-1 h-8 px-2 text-[12px] bg-paper-card border border-rule rounded-[3px] flex items-center"
                      >
                        <option value="待评估">质量</option>
                        <option value="头部机构">头部</option>
                        <option value="知名企业">知名</option>
                        <option value="常规实习">常规</option>
                      </select>
                      <input
                        type="number"
                        value={it.durationMonths ?? ""}
                        onChange={(e) => {
                          const next = [...draft.competitiveness.internships];
                          next[idx] = {
                            ...it,
                            durationMonths: e.target.value
                              ? Number(e.target.value)
                              : null,
                          };
                          updateComp({ internships: next });
                        }}
                        placeholder="月数"
                        className="sm:col-span-1 h-8 px-2 text-[12.5px] bg-paper-card border border-rule rounded-[3px] text-center"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateComp({
                            internships: draft.competitiveness.internships.filter(
                              (_, i) => i !== idx
                            ),
                          })
                        }
                        className="sm:col-span-1 flex justify-center text-ink-faint hover:text-status-fail"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  {draft.competitiveness.internships.length === 0 && (
                    <div className="p-3 border border-dashed border-rule-strong rounded-[3px] text-[12px] text-ink-faint">
                      暂未填写实习经历（未知）。
                    </div>
                  )}
                </div>
              </div>

              {/* Research */}
              <div className="mb-5">
                <div className="text-[12.5px] font-medium text-ink mb-2">
                  科研经历 / 论文（{draft.competitiveness.research.length}）
                </div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {draft.competitiveness.research.map((r, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-oxford-soft border border-oxford-border text-oxford rounded-full text-[12px]"
                    >
                      <span>{r}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateComp({
                            research: draft.competitiveness.research.filter(
                              (_, i) => i !== idx
                            ),
                          })
                        }
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    value={newResearch}
                    onChange={(e) => setNewResearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newResearch.trim()) {
                        e.preventDefault();
                        updateComp({
                          research: [
                            ...draft.competitiveness.research,
                            newResearch.trim(),
                          ],
                        });
                        setNewResearch("");
                      }
                    }}
                    placeholder="添加一段科研课题、助研或论文成果，按回车确认"
                    className="flex-1 h-9 px-3 bg-paper-card border border-rule rounded-full text-[12.5px] focus:outline-none focus:border-oxford"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newResearch.trim()) return;
                      updateComp({
                        research: [
                          ...draft.competitiveness.research,
                          newResearch.trim(),
                        ],
                      });
                      setNewResearch("");
                    }}
                    className="px-4 h-9 border border-rule bg-paper-light rounded-full text-[12.5px] hover:border-oxford"
                  >
                    添加
                  </button>
                </div>
              </div>

              {/* Competitions (dedicated field!) */}
              <div>
                <div className="text-[12.5px] font-medium text-ink mb-2">
                  竞赛获奖（{draft.competitiveness.competitions.length}）
                </div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {draft.competitiveness.competitions.map((c, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-brass-soft border border-brass-border text-brass rounded-full text-[12px]"
                    >
                      <span>{c}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateComp({
                            competitions: draft.competitiveness.competitions.filter(
                              (_, i) => i !== idx
                            ),
                          })
                        }
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    value={newComp}
                    onChange={(e) => setNewComp(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newComp.trim()) {
                        e.preventDefault();
                        updateComp({
                          competitions: [
                            ...draft.competitiveness.competitions,
                            newComp.trim(),
                          ],
                        });
                        setNewComp("");
                      }
                    }}
                    placeholder="如：美赛 H 奖、CFA 商赛、全国数模省一、挑战杯"
                    className="flex-1 h-9 px-3 bg-paper-card border border-rule rounded-full text-[12.5px] focus:outline-none focus:border-oxford"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newComp.trim()) return;
                      updateComp({
                        competitions: [
                          ...draft.competitiveness.competitions,
                          newComp.trim(),
                        ],
                      });
                      setNewComp("");
                    }}
                    className="px-4 h-9 border border-rule bg-paper-light rounded-full text-[12.5px] hover:border-oxford"
                  >
                    添加
                  </button>
                </div>
              </div>
            </section>

            {/* L3: 个人偏好 */}
            <section className="vellum-card p-6 rounded-[4px]">
              <div className="flex items-baseline justify-between pb-3 mb-5 border-b border-rule">
                <div>
                  <span className="font-mono text-[10.5px] uppercase tracking-[0.15em] text-status-pass">
                    Layer 03 · Preferences
                  </span>
                  <h2 className="font-serif text-[23px] text-ink mt-0.5">
                    个人偏好（决定推荐顺序）
                  </h2>
                </div>
                <span className="text-[11.5px] text-ink-faint">未填偏好时不代为推断</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field label="目标地区（可多选）">
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {REGION_OPTIONS.map((r) => {
                      const active = regions.includes(r);
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => toggleRegion(r)}
                          className={cn(
                            "px-3 py-1 text-[12.5px] rounded-full border transition-colors",
                            active
                              ? "bg-oxford text-paper-light border-oxford"
                              : "bg-paper border-rule text-ink-secondary hover:border-oxford"
                          )}
                        >
                          {r}
                        </button>
                      );
                    })}
                  </div>
                </Field>
                <Field label="学费预算上限（万元 CNY）">
                  <input
                    type="number"
                    min={0}
                    max={200}
                    value={draft.preferences.budgetMaxWan ?? ""}
                    onChange={(e) =>
                      updatePref({
                        budgetMaxWan: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder="不限 / 未填写"
                    className={inputCls(draft.preferences.budgetMaxWan !== null)}
                  />
                </Field>
                <Field label="偏好最长学制（个月）">
                  <input
                    type="number"
                    min={6}
                    max={72}
                    value={draft.preferences.preferredDurationMaxMonths ?? ""}
                    onChange={(e) =>
                      updatePref({
                        preferredDurationMaxMonths: e.target.value
                          ? Number(e.target.value)
                          : null,
                      })
                    }
                    placeholder="如 12 或 24"
                    className={inputCls(
                      draft.preferences.preferredDurationMaxMonths !== null
                    )}
                  />
                </Field>
              </div>

              <div className="mt-4">
                <div className="text-[12px] text-ink-secondary mb-2">
                  期望就业 / 发展方向
                </div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {draft.preferences.careerDirections.map((c, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-status-passBg border border-status-pass/25 text-status-pass rounded-full text-[12px]"
                    >
                      <span>{c}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updatePref({
                            careerDirections: draft.preferences.careerDirections.filter(
                              (_, i) => i !== idx
                            ),
                          })
                        }
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    value={newCareer}
                    onChange={(e) => setNewCareer(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newCareer.trim()) {
                        e.preventDefault();
                        updatePref({
                          careerDirections: [
                            ...draft.preferences.careerDirections,
                            newCareer.trim(),
                          ],
                        });
                        setNewCareer("");
                      }
                    }}
                    placeholder="如：券商行研 / 资产管理 / 咨询 / 读博"
                    className="flex-1 h-9 px-3 bg-paper-card border border-rule rounded-[3px] text-[12.5px] focus:outline-none focus:border-oxford"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newCareer.trim()) return;
                      updatePref({
                        careerDirections: [
                          ...draft.preferences.careerDirections,
                          newCareer.trim(),
                        ],
                      });
                      setNewCareer("");
                    }}
                    className="px-3.5 h-9 border border-rule bg-paper-light rounded-[3px] text-[12.5px] hover:border-oxford"
                  >
                    添加
                  </button>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Sticky Confirmation Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-30 bg-paper/90 backdrop-blur-xl border-t border-rule">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex flex-col sm:flex-row items-center justify-between gap-2 sm:gap-4">
          <div className="text-[12.5px] text-ink-secondary flex items-center gap-2">
            {savedToast ? (
              <span className="text-status-pass font-medium flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" />
                {account ? "档案已暂存，请到账号页同步" : "档案已保存到本地浏览器"}
              </span>
            ) : (
              <span>
                已填写{" "}
                <strong className="font-mono text-oxford tabular-nums">
                  {filled}/{total}
                </strong>{" "}
                项关键字段 · {account ? "账号页可手动同步" : "数据仅保存在本机浏览器"}
              </span>
            )}
          </div>
          <div className="flex items-center justify-center gap-2.5 whitespace-nowrap">
            <button
              onClick={() => saveAndGo(false)}
              className="h-9 px-4 border border-rule-strong bg-paper-card text-ink rounded-[4px] text-[13px] hover:border-oxford transition-colors"
            >
              仅保存档案
            </button>
            <button
              onClick={() => saveAndGo(true)}
              className="min-h-10 px-3 sm:px-5 bg-oxford text-paper-light rounded-[4px] text-[13px] font-medium hover:bg-oxford-hover flex items-center gap-1.5 transition-colors"
            >
              <span>保存并继续匹配</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <div className="text-[12px] text-ink-secondary mb-1.5">{label}</div>
      {children}
    </label>
  );
}

function inputCls(hasValue: boolean) {
  return cn(
    "w-full h-9 px-3 rounded-[3px] text-[13px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-oxford transition-colors",
    hasValue
      ? "bg-paper-card border border-rule-strong"
      : "bg-paper border border-dashed border-rule-strong"
  );
}

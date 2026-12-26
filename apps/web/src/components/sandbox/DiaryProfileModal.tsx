"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Check, Sparkles, X } from "lucide-react";
import {
  DEFAULT_DIARY_FORM,
  DIARY_UNSURE,
  type DiaryProfileForm,
} from "@/lib/agent/diary-profile";
import { cn } from "@/lib/utils";

interface DiaryProfileModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (form: DiaryProfileForm, options?: { deferUnfilled?: boolean }) => void;
}

const UNSURE_LABEL = "还没想好";

function DiarySection({
  n,
  title,
  hint,
  children,
}: {
  n: string;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2.5">
        <span className="w-6 h-6 rounded-full border border-vermilion/45 bg-vermilion-soft/40 text-vermilion font-display text-[11px] font-bold flex items-center justify-center shrink-0">
          {n}
        </span>
        <h3 className="font-display text-[17px] font-bold text-oxford leading-none">
          {title}
        </h3>
        {hint && <span className="text-[11.5px] text-ink-faint">{hint}</span>}
      </div>
      <div className="pl-0.5">{children}</div>
    </section>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "px-3 py-1.5 rounded-full border text-[12.5px] leading-none transition-all inline-flex items-center gap-1",
        active
          ? "bg-oxford text-paper-light border-oxford shadow-paper"
          : "bg-paper-card/85 border-rule text-ink-secondary hover:border-oxford hover:text-oxford"
      )}
    >
      {active && <Check className="w-3 h-3" />}
      <span>{children}</span>
    </button>
  );
}

const FIELD_LABEL = "block text-[12px] text-ink-secondary mb-1.5";
const FIELD_INPUT =
  "w-full h-10 px-3 rounded-xl border border-rule bg-paper-card/90 text-[13.5px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-oxford";

const GRADE_OPTIONS = ["大一 / 大二", "大三", "大四", "已毕业 / 工作"];
const SCHOOL_QUICK = ["中山大学", "985", "211", "双非", "海本"];
const MAJOR_QUICK = ["金融 / 经济 / 会计", "管理 / 商科交叉", "数学 / 统计 / CS", "人文 / 理工 / 其他"];
const LANGUAGE_OPTIONS = ["雅思已出分", "托福已出分", "还没考", "看中文项目"];
const REGION_OPTIONS = ["英国", "欧陆", "北美", "香港", "新加坡", "澳洲", "大陆", "都看看"];
const TARGET_MAJOR_OPTIONS = [
  "金融 / 量化 / 风险",
  "经济学",
  "管理 / MiM / 商业",
  "商业分析 / 数据",
  "会计 / 税务",
];
const BUDGET_OPTIONS = ["30 万以内", "30–50 万", "50–80 万", "80 万以上 / 灵活"];
const BUDGET_SCOPE_OPTIONS = ["只算学费", "含生活费总计"];
const INTAKE_OPTIONS = ["2027 秋", "2028 秋", "2029 及以后", "还没定"];
const INTERNSHIP_OPTIONS = ["有头部券商 / 投行 / 咨询", "有 1–2 段普通实习", "暂时没有"];

export function DiaryProfileModal({
  open,
  onClose,
  onSubmit,
}: DiaryProfileModalProps) {
  const [form, setForm] = useState<DiaryProfileForm>(DEFAULT_DIARY_FORM);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (open) setForm(DEFAULT_DIARY_FORM);
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    if (!dialog.open) dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => {
      dialog.querySelector<HTMLElement>("[data-diary-autofocus]")?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
    };
  }, [open]);

  const update = <K extends keyof DiaryProfileForm>(
    key: K,
    value: DiaryProfileForm[K]
  ) => setForm((prev) => ({ ...prev, [key]: value }));

  const toggleRegion = (value: string) => {
    setForm((prev) => {
      const current = prev.regions;
      if (value === DIARY_UNSURE || value === "都看看") {
        return {
          ...prev,
          regions: current.includes(value) ? [] : [value],
        };
      }
      const withoutExclusive = current.filter(
        (r) => r !== DIARY_UNSURE && r !== "都看看"
      );
      return {
        ...prev,
        regions: withoutExclusive.includes(value)
          ? withoutExclusive.filter((r) => r !== value)
          : [...withoutExclusive, value],
      };
    });
  };

  const schoolUnsure = form.school === DIARY_UNSURE;
  const majorUnsure = form.major === DIARY_UNSURE;
  const gpaUnsure = form.gpa === DIARY_UNSURE;
  const showScore = /已出分/.test(form.language);

  return (
    <dialog
      ref={dialogRef}
      aria-label="留学手账基础信息表"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 m-auto w-[calc(100vw_-_24px)] sm:w-[calc(100vw_-_48px)] max-w-[760px] max-h-[90vh] p-0 border-0 bg-transparent text-ink overflow-visible backdrop:bg-ink/35 backdrop:backdrop-blur-[3px]"
    >
      <motion.div
        initial={false}
        animate={open ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 16, scale: 0.98 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full max-h-[90vh] flex flex-col paper-cover rounded-[12px] border border-rule-strong shadow-float overflow-hidden"
      >
            <div className="absolute -top-2.5 left-10 w-24 h-5 rounded-[2px] bg-brass-soft/80 border border-brass-border/60 rotate-[-2deg] pointer-events-none" />
            <div className="absolute top-0 right-0 w-36 h-36 rounded-full bg-vermilion-soft/20 blur-2xl pointer-events-none" />

            <div className="relative px-6 sm:px-8 pt-7 pb-5 border-b border-dashed border-rule-strong shrink-0">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-brass mb-2">
                    Study Abroad Journal · 留学手账
                  </div>
                  <h2 className="font-display text-[27px] sm:text-[32px] font-bold text-oxford leading-tight">
                    先写下你的基础信息
                  </h2>
                  <p className="text-[13px] sm:text-[13.5px] text-ink-secondary mt-1.5 leading-relaxed">
                    像填一页手账一样告诉我现在的情况；不确定的都可以点「还没想好」，填写后直接进入顾问对话，不再逐项重复询问。
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="hidden sm:block w-14 h-14 rounded-full overflow-hidden border-2 border-vermilion/45 bg-paper-light rotate-3 shadow-paper">
                    <img
                      src="/images/lingnan-lion.jpg"
                      alt="岭南红灰小狮子"
                      className="w-full h-full object-cover object-center mix-blend-multiply"
                      style={{ filter: "brightness(1.06) contrast(1.05)" }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="关闭手账表单"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-ink-muted hover:bg-paper-well hover:text-ink transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSubmit(form);
              }}
              className="flex flex-col min-h-0 flex-1"
            >
              <div className="flex-1 overflow-y-auto px-6 sm:px-8 py-6 space-y-7">
                <DiarySection n="01" title="你现在在哪里" hint="直接填写或点选">
                  <div className="space-y-4">
                    <div>
                      <span className={FIELD_LABEL}>现在的年级</span>
                      <div className="flex flex-wrap gap-1.5">
                        {GRADE_OPTIONS.map((opt) => (
                          <Chip
                            key={opt}
                            active={form.grade === opt}
                            onClick={() => update("grade", opt)}
                          >
                            {opt}
                          </Chip>
                        ))}
                        <Chip
                          active={form.grade === DIARY_UNSURE}
                          onClick={() => update("grade", DIARY_UNSURE)}
                        >
                          {UNSURE_LABEL}
                        </Chip>
                      </div>
                    </div>

                    <div>
                      <label className={FIELD_LABEL} htmlFor="diary-school">
                        本科院校
                      </label>
                      <input
                        id="diary-school"
                        data-diary-autofocus
                        value={schoolUnsure ? "" : form.school}
                        onChange={(e) => update("school", e.target.value)}
                        placeholder={schoolUnsure ? "还没想好，先跳过这一项" : "如：中山大学"}
                        className={FIELD_INPUT}
                      />
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {SCHOOL_QUICK.map((opt) => (
                          <Chip
                            key={opt}
                            active={form.school === opt}
                            onClick={() => update("school", opt)}
                          >
                            {opt}
                          </Chip>
                        ))}
                        <Chip
                          active={schoolUnsure}
                          onClick={() =>
                            update("school", schoolUnsure ? "" : DIARY_UNSURE)
                          }
                        >
                          {UNSURE_LABEL}
                        </Chip>
                      </div>
                    </div>

                    <div>
                      <label className={FIELD_LABEL} htmlFor="diary-major">
                        本科专业
                      </label>
                      <input
                        id="diary-major"
                        value={majorUnsure ? "" : form.major}
                        onChange={(e) => update("major", e.target.value)}
                        placeholder={majorUnsure ? "还没想好，先跳过这一项" : "如：金融学 / 经济学"}
                        className={FIELD_INPUT}
                      />
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {MAJOR_QUICK.map((opt) => (
                          <Chip
                            key={opt}
                            active={form.major === opt}
                            onClick={() => update("major", opt)}
                          >
                            {opt}
                          </Chip>
                        ))}
                        <Chip
                          active={majorUnsure}
                          onClick={() =>
                            update("major", majorUnsure ? "" : DIARY_UNSURE)
                          }
                        >
                          {UNSURE_LABEL}
                        </Chip>
                      </div>
                    </div>
                  </div>
                </DiarySection>

                <DiarySection n="02" title="学业底子" hint="GPA 与语言成绩">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={FIELD_LABEL} htmlFor="diary-gpa">
                        GPA / 均分
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="diary-gpa"
                          type="number"
                          step="0.01"
                          min={0}
                          value={gpaUnsure ? "" : form.gpa}
                          disabled={gpaUnsure}
                          onChange={(e) => update("gpa", e.target.value)}
                          placeholder={gpaUnsure ? "还没想好" : "如 3.7 或 88"}
                          className={cn(FIELD_INPUT, "flex-1", gpaUnsure && "disabled:opacity-60")}
                        />
                        <select
                          value={form.gpaScale}
                          disabled={gpaUnsure}
                          onChange={(e) => update("gpaScale", e.target.value)}
                          className={cn(FIELD_INPUT, "w-24 shrink-0", gpaUnsure && "disabled:opacity-60")}
                          aria-label="GPA 满分制"
                        >
                          <option value="4.0 制">4.0 制</option>
                          <option value="5.0 制">5.0 制</option>
                          <option value="100 制">100 制</option>
                        </select>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Chip
                          active={gpaUnsure}
                          onClick={() =>
                            update("gpa", gpaUnsure ? "" : DIARY_UNSURE)
                          }
                        >
                          {UNSURE_LABEL}
                        </Chip>
                      </div>
                    </div>

                    <div>
                      <span className={FIELD_LABEL}>语言成绩</span>
                      <div className="flex flex-wrap gap-1.5">
                        {LANGUAGE_OPTIONS.map((opt) => (
                          <Chip
                            key={opt}
                            active={form.language === opt}
                            onClick={() => update("language", opt)}
                          >
                            {opt}
                          </Chip>
                        ))}
                        <Chip
                          active={form.language === DIARY_UNSURE}
                          onClick={() =>
                            update(
                              "language",
                              form.language === DIARY_UNSURE ? "" : DIARY_UNSURE
                            )
                          }
                        >
                          {UNSURE_LABEL}
                        </Chip>
                      </div>
                      {showScore && (
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          value={form.languageScore}
                          onChange={(e) => update("languageScore", e.target.value)}
                          placeholder={
                            form.language === "雅思已出分"
                              ? "雅思总分，如 7.0（小分可在对话里补充）"
                              : "托福总分，如 100（小分可在对话里补充）"
                          }
                          className={cn(FIELD_INPUT, "mt-2")}
                          aria-label="语言总分"
                        />
                      )}
                    </div>
                  </div>
                </DiarySection>

                <DiarySection n="03" title="想去哪儿、读什么" hint="地区可多选">
                  <div className="space-y-4">
                    <div>
                      <span className={FIELD_LABEL}>意向地区（可多选）</span>
                      <div className="flex flex-wrap gap-1.5">
                        {REGION_OPTIONS.map((opt) => (
                          <Chip
                            key={opt}
                            active={form.regions.includes(opt)}
                            onClick={() => toggleRegion(opt)}
                          >
                            {opt}
                          </Chip>
                        ))}
                        <Chip
                          active={form.regions.includes(DIARY_UNSURE)}
                          onClick={() => toggleRegion(DIARY_UNSURE)}
                        >
                          {UNSURE_LABEL}
                        </Chip>
                      </div>
                    </div>

                    <div>
                      <span className={FIELD_LABEL}>目标专业方向</span>
                      <div className="flex flex-wrap gap-1.5">
                        {TARGET_MAJOR_OPTIONS.map((opt) => (
                          <Chip
                            key={opt}
                            active={form.targetMajor === opt}
                            onClick={() => update("targetMajor", opt)}
                          >
                            {opt}
                          </Chip>
                        ))}
                        <Chip
                          active={form.targetMajor === DIARY_UNSURE}
                          onClick={() =>
                            update(
                              "targetMajor",
                              form.targetMajor === DIARY_UNSURE ? "" : DIARY_UNSURE
                            )
                          }
                        >
                          {UNSURE_LABEL}
                        </Chip>
                      </div>
                    </div>
                  </div>
                </DiarySection>

                <DiarySection n="04" title="预算与计划" hint="都可以稍后再调整">
                  <div className="space-y-4">
                    <div>
                      <span className={FIELD_LABEL}>总预算</span>
                      <div className="flex flex-wrap gap-1.5">
                        {BUDGET_OPTIONS.map((opt) => (
                          <Chip
                            key={opt}
                            active={form.budget === opt}
                            onClick={() => update("budget", opt)}
                          >
                            {opt}
                          </Chip>
                        ))}
                        <Chip
                          active={form.budget === DIARY_UNSURE}
                          onClick={() =>
                            update("budget", form.budget === DIARY_UNSURE ? "" : DIARY_UNSURE)
                          }
                        >
                          {UNSURE_LABEL}
                        </Chip>
                      </div>
                    </div>

                    {form.budget && form.budget !== DIARY_UNSURE && (
                      <div>
                        <span className={FIELD_LABEL}>预算口径</span>
                        <div className="flex flex-wrap gap-1.5">
                          {BUDGET_SCOPE_OPTIONS.map((opt) => (
                            <Chip
                              key={opt}
                              active={form.budgetScope === opt}
                              onClick={() => update("budgetScope", opt)}
                            >
                              {opt}
                            </Chip>
                          ))}
                          <Chip
                            active={form.budgetScope === DIARY_UNSURE}
                            onClick={() =>
                              update(
                                "budgetScope",
                                form.budgetScope === DIARY_UNSURE ? "" : DIARY_UNSURE
                              )
                            }
                          >
                            {UNSURE_LABEL}
                          </Chip>
                        </div>
                      </div>
                    )}

                    <div>
                      <span className={FIELD_LABEL}>计划入学时间</span>
                      <div className="flex flex-wrap gap-1.5">
                        {INTAKE_OPTIONS.map((opt) => (
                          <Chip
                            key={opt}
                            active={form.intake === opt}
                            onClick={() => update("intake", opt)}
                          >
                            {opt}
                          </Chip>
                        ))}
                        <Chip
                          active={form.intake === DIARY_UNSURE}
                          onClick={() =>
                            update("intake", form.intake === DIARY_UNSURE ? "" : DIARY_UNSURE)
                          }
                        >
                          {UNSURE_LABEL}
                        </Chip>
                      </div>
                    </div>

                    <div>
                      <span className={FIELD_LABEL}>实习经历</span>
                      <div className="flex flex-wrap gap-1.5">
                        {INTERNSHIP_OPTIONS.map((opt) => (
                          <Chip
                            key={opt}
                            active={form.internships === opt}
                            onClick={() => update("internships", opt)}
                          >
                            {opt}
                          </Chip>
                        ))}
                        <Chip
                          active={form.internships === DIARY_UNSURE}
                          onClick={() =>
                            update(
                              "internships",
                              form.internships === DIARY_UNSURE ? "" : DIARY_UNSURE
                            )
                          }
                        >
                          {UNSURE_LABEL}
                        </Chip>
                      </div>
                    </div>
                  </div>
                </DiarySection>
              </div>

              <div className="border-t border-dashed border-rule-strong bg-paper-light/75 px-6 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-1.5 text-[11.5px] text-ink-faint">
                  <Sparkles className="w-3.5 h-3.5 text-brass" />
                  <span>只用于匹配与咨询，不用来预测录取率；之后可随时修改。</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSubmit({ ...DEFAULT_DIARY_FORM }, { deferUnfilled: true })}
                    className="h-10 px-4 rounded-full border border-rule-strong text-[12.5px] text-ink-secondary hover:border-oxford hover:text-oxford"
                  >
                    跳过填写，先聊两句
                  </button>
                  <button
                    type="submit"
                    className="h-10 px-5 rounded-full bg-oxford text-paper-light text-[13.5px] font-medium hover:bg-oxford-hover inline-flex items-center gap-1.5 shadow-paper"
                  >
                    <span>收好档案，开始咨询</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </form>
      </motion.div>
    </dialog>
  );
}

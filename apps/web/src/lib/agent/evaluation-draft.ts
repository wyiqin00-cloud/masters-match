import type { SandboxState } from "./sandbox-shared";

/** Controls build on pending edits. Only the latest successful request can publish a snapshot. */
export class EvaluationDraft {
  private revision = 0;
  pending: SandboxState;
  constructor(public committed: SandboxState) {
    this.pending = committed;
  }

  begin(next: SandboxState) {
    this.pending = next;
    const revision = ++this.revision;
    const current = () => revision === this.revision;
    return {
      current,
      commit: () => {
        if (!current()) return false;
        this.committed = next;
        return true;
      },
      rollback: () => {
        if (!current()) return false;
        this.pending = this.committed;
        return true;
      },
    };
  }
}

export function changedFiltersFor(previous: SandboxState, next: SandboxState) {
  const labels: Partial<Record<keyof SandboxState, string>> = {
    school: "院校", customSchool: "院校", gpaBand: "成绩", hasInternship: "实习",
    regionFilter: "地区", discipline: "方向", rankingFloor: "排名", budgetWan: "预算",
    includeLiving: "费用口径", careerGoal: "学位路径", language: "语言",
    rejectedIds: "排除项目", rejectedSchoolIds: "排除院校", dislikedTags: "偏好",
  };
  return [...new Set(Object.entries(labels).flatMap(([key, label]) =>
    JSON.stringify(previous[key as keyof SandboxState]) === JSON.stringify(next[key as keyof SandboxState]) ? [] : [label]))];
}

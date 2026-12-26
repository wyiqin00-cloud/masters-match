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

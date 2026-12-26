/** "full" lists records with collected details; "shell" the entries upstream has not filled in yet. */
export type Pool = "full" | "shell";

export interface ShellFallbackCheck {
  /** Pool the response was fetched for. */
  pool: Pool;
  /** School the list is narrowed to, "" when it is not narrowed to one school. */
  schoolId: string;
  /**
   * School the list was last entered through (URL, dropdown, region tab), or null once this entry's
   * fallback has been spent.
   */
  entrySchoolId: string | null;
  fullTotal: number;
  shellTotal: number;
}

/**
 * A school opened from the world map whose records all sit in the shell pool would land on an empty
 * screen, so the list falls back to the shell pool instead. The fallback is one-shot per school
 * entry: the caller arms it when the school changes and spends it on the first response, so it never
 * fires under a filter the user applied afterwards and "收起" is not undone right away.
 */
export function shouldFallbackToShell(check: ShellFallbackCheck): boolean {
  return (
    check.pool === "full" &&
    check.schoolId !== "" &&
    check.entrySchoolId === check.schoolId &&
    check.fullTotal === 0 &&
    check.shellTotal > 0
  );
}

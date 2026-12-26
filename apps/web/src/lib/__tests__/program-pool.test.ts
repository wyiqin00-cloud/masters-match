import { describe, expect, it } from "vitest";
import { shouldFallbackToShell, type ShellFallbackCheck } from "../program-pool";

/** Opening KU Leuven from the world map on the current dataset: no full records, two shell entries. */
const entry: ShellFallbackCheck = {
  pool: "full",
  schoolId: "ku-leuven",
  entrySchoolId: "ku-leuven",
  fullTotal: 0,
  shellTotal: 2,
};

describe("shouldFallbackToShell", () => {
  it("falls back to the shell pool for a school entry that has no full records", () => {
    expect(shouldFallbackToShell(entry)).toBe(true);
  });

  it("stays on the full pool once the entry's fallback is spent, so 收起 is not undone", () => {
    expect(shouldFallbackToShell({ ...entry, entrySchoolId: null })).toBe(false);
  });

  it("ignores a response that no longer belongs to the school that was entered", () => {
    expect(shouldFallbackToShell({ ...entry, entrySchoolId: "s01" })).toBe(false);
  });

  it("never switches a list that is not narrowed to one school", () => {
    expect(shouldFallbackToShell({ ...entry, schoolId: "", entrySchoolId: "" })).toBe(false);
  });

  it("keeps the full pool when the school has full records or nothing to show instead", () => {
    expect(shouldFallbackToShell({ ...entry, fullTotal: 6 })).toBe(false);
    expect(shouldFallbackToShell({ ...entry, shellTotal: 0 })).toBe(false);
  });

  it("only applies to a response fetched for the full pool", () => {
    expect(shouldFallbackToShell({ ...entry, pool: "shell" })).toBe(false);
  });
});

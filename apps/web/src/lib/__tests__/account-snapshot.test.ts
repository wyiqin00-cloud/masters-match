import { it, expect } from "vitest";
import { initialSnapshot, snapshotSchema } from "../account-snapshot";
import { createDemoLingnanProfile } from "../client-profile";

const guest = { profile: createDemoLingnanProfile(), compareIds: ["first", "second"] };
const cloud = { profile: null, compareIds: ["saved"] };

it("never merges guest data into an existing account or an unconfirmed import", () => {
  expect(initialSnapshot(cloud, guest)).toEqual(cloud);
  expect(initialSnapshot(null)).toEqual({ profile: null, compareIds: [] });
  expect(initialSnapshot(null, guest)).toEqual(guest);
});

it("only backs up structured fields and the comparison order", () => {
  const saved = snapshotSchema.parse({
    ...guest, profile: { ...guest.profile, nickname: "local", extractionMeta: { snippets: { raw: "private" } } },
  });
  expect(saved.profile).not.toHaveProperty("nickname");
  expect(saved.profile).not.toHaveProperty("extractionMeta");
  expect(saved.profile?.competitiveness.gpa).toBe(guest.profile.competitiveness.gpa);
  expect(saved.compareIds).toEqual(["first", "second"]);
});

it("rejects corrupt snapshots before changing the active profile", () => {
  expect(snapshotSchema.safeParse({ profile: {}, compareIds: [] }).success).toBe(false);
  expect(snapshotSchema.safeParse({ ...guest, compareIds: [123] }).success).toBe(false);
});

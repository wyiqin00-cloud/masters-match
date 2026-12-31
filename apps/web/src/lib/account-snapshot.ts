import { z } from "zod";
import type { StudentProfile } from "./types";

const text = z.string().max(4000);
const number = z.number().finite().nullable();
const range = z.object({ min: z.number().finite(), max: z.number().finite() }).nullable().optional();
const list = z.array(text).max(200);

// Explicit allowlist: never back up nicknames, resume snippets or extraction metadata.
const profileSchema = z.object({
  confirmed: z.boolean(),
  updatedAt: text.optional(),
  eligibility: z.object({
    undergradSchool: text.nullable(), major: text.nullable(),
    rankScope: z.enum(["专业", "年级", "未知"]).nullable(), rankPercent: number,
    baoyanStatus: z.enum(["已获推免", "有望推免", "走统考/境外", "不确定"]).nullable(),
    englishTest: z.enum(["IELTS", "TOEFL", "未考"]).nullable(),
    ieltsOverall: number, ieltsOverallRange: range, ieltsListening: number, ieltsReading: number,
    ieltsWriting: number, ieltsSpeaking: number, toeflOverall: number,
    toeflReading: number.default(null), toeflListening: number.default(null),
    toeflWriting: number.default(null), toeflSpeaking: number.default(null),
    greVerbal: number.default(null), toeflScale: z.enum(["legacy", "new"]).optional(), cet6Score: number,
    standardizedTest: z.enum(["GMAT", "GRE", "未考"]).nullable(),
    gmatScore: number, greScore: number, greQuant: number, prerequisites: list,
  }),
  competitiveness: z.object({
    gpa: number, gpaRange: range, gpaScale: number,
    internships: z.array(z.object({
      org: text, role: text, durationMonths: number, highlight: text,
      quality: z.enum(["头部机构", "知名企业", "常规实习", "待评估"]).nullable().optional(),
    })).max(100),
    research: list, competitions: list, overseasExperience: text.nullable(),
  }),
  preferences: z.object({
    careerDirections: list, targetRegions: list, budgetMaxWan: number, budgetIncludeLiving: z.boolean().optional(),
    preferredDurationMaxMonths: number,
    degreePreference: z.array(z.enum(["授课型", "研究型", "直博"])).nullable(),
  }),
});

export const snapshotSchema = z.object({
  profile: profileSchema.nullable(),
  compareIds: z.array(z.string().min(1).max(180)).max(4),
});

export interface Snapshot {
  profile: StudentProfile | null;
  compareIds: string[];
}

export interface Account {
  id: string;
  saved: Snapshot | null;
  sync: (snapshot: Snapshot) => Promise<void>;
  signOut: () => Promise<void>;
}

export function initialSnapshot(saved: Snapshot | null, guest?: Snapshot): Snapshot {
  // An existing account always wins. The caller only supplies guest data after explicit consent.
  return saved ?? guest ?? { profile: null, compareIds: [] };
}

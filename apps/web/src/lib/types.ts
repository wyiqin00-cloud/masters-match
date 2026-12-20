export interface RankingInfo {
  qs2027: string;
  qs2027Num: number | null;
  usNews2027: string;
  ftMiM2026: string;
  ftMiF2026: string;
}

export interface School {
  id: string;
  nameEn: string;
  nameZh: string;
  shortName: string;
  region: string;
  country: string;
  departments: string;
  rankings: RankingInfo;
  branch: string;
  lingnanSummary: string;
  readingHint: string;
}

export interface TuitionInfo {
  minWan: number | null;
  maxWan: number | null;
  display: string;
  note: string;
}

export interface ProgramAdmissions {
  gpaHard: string;
  gpaCompetitive: string;
  majorRestriction: string;
  prerequisites: string;
  english: string;
  ieltsMin: number | null;
  ieltsSubMin: number | null;
  toeflMin: number | null;
  standardizedTests: string;
  testPolicy: string;
  research: string;
  internship: string;
  recommendations: string;
  materials: string;
  deadlines: string;
  internationalEligibility: string;
  lingnanPrep: string;
  evidenceExcerpt: string;
}

export interface ProgramEvent {
  label: string;
  date: string;
  time: string;
  zone: string;
}

export interface ProgramLingnan {
  relationship: string;
  caseSummary: string;
  fitAnalysis: string;
  evidenceStatus: string;
}

export interface CanonicalProgram {
  id: string;
  schoolId: string;
  schoolNameEn: string;
  schoolNameZh: string;
  region: string;
  country: string;
  branch: string;
  kind: "master" | "doctoral";
  name: string;
  nameZh: string;
  aliases: string[];
  discipline: string;
  disciplineRaw: string;
  careerTracks: string[];
  degreeType: string;
  cultivationType: string;
  route: string;
  unit: string;
  tracks: string[];
  verificationStatus: string;
  focusLevel: string;
  riskNotes: string;
  intake: string;
  deadlineStatus: string;
  durationText: string;
  durationMonths: number | null;
  campus: string;
  format: string;
  teachingLanguage: string;
  stem: string;
  tuition: TuitionInfo;
  tuitionRaw: string;
  admissions: ProgramAdmissions;
  curriculum: {
    overview: string;
    practicum: string;
    classProfile: string;
  };
  outcomes: {
    evidenceType: string;
    industries: string;
    roles: string;
    employers: string;
    regions: string;
    salary: string;
    summary: string;
  };
  provenance: {
    checkedAt: string;
    sourceUrl: string;
    sourceIds: string[];
    ruleCount: number;
    caseCount: number;
  };
  events: ProgramEvent[];
  lingnan: ProgramLingnan | null;
}

export interface AtomicRule {
  id: string;
  programId: string;
  category: string;
  requirementLevel: string;
  evidenceClass: string;
  title: string;
  detail: string;
  studentField: string;
  comparison: string;
  thresholdNumber: number | null;
  thresholdUnit: string | null;
  thresholdText: string | null;
  alternativeGroup: string | null;
  alternativeOption: string | null;
  applicability: string;
  isAdmissionGate: boolean;
  checkedOn: string;
  sourceSection: string;
  sourceIds: string[];
}

export interface AlumniCase {
  id: string;
  schoolId: string;
  programId: string;
  evidenceType: string;
  verificationStatus: string;
  relationshipType: string;
  resultStatus: string;
  summary: string;
  undergraduateBackground: string;
  academicScore: string;
  languages: string;
  standardizedTests: string;
  experience: string;
  verifiedAt: string;
  sourceIds: string[];
  anonymized: boolean;
}

export interface SourceRecord {
  id: string;
  url: string;
  host: string;
  title: string;
  checkedAt: string;
  evidenceClass: "official" | "case" | "third_party" | "insider";
}

export interface DatasetStats {
  generatedAt: string;
  schoolCount: number;
  programCount: number;
  masterCount: number;
  doctoralCount: number;
  verifiedCount: number;
  ruleCount: number;
  caseCount: number;
  sourceCount: number;
  byRegion: Record<string, number>;
  byCountry: Record<string, number>;
  byDiscipline: Record<string, number>;
  byBranch: Record<string, number>;
}

/** Lightweight projection sent to /map and search client */
export interface ProgramListItem {
  id: string;
  schoolId: string;
  schoolNameEn: string;
  schoolNameZh: string;
  region: string;
  country: string;
  branch: string;
  kind: "master" | "doctoral";
  name: string;
  nameZh: string;
  discipline: string;
  degreeType: string;
  route: string;
  unit: string;
  trackCount: number;
  verificationStatus: string;
  focusLevel: string;
  deadlineStatus: string;
  durationText: string;
  durationMonths: number | null;
  teachingLanguage: string;
  tuitionDisplay: string;
  tuitionWan: number | null;
  ieltsMin: number | null;
  toeflMin: number | null;
  testPolicy: string;
  ruleCount: number;
  caseCount: number;
  hasLingnan: boolean;
  checkedAt: string;
  sourceUrl: string;
  sourceIds: string[];
  englishSummary: string;
  gpaHardSummary: string;
  deadlinesSummary: string;
  qsRank: string;
  /** Share of the official record that is actually filled in (0–100). */
  completeness: number;
  /** Neither verified nor has any fee / language number — upstream has not collected it yet. */
  isShell: boolean;
}

// ──────────────────────────────────────────────────────────
// Three-layer Student Profile (Matches teammate memo + screenshot 2)
// Every unmentioned field MUST remain null (unknown) — never defaulted.
// ──────────────────────────────────────────────────────────
export interface InternshipItem {
  org: string;
  role: string;
  durationMonths: number | null;
  highlight: string;
  quality?: "头部机构" | "知名企业" | "常规实习" | "待评估" | null;
}

export type FieldConfirmStatus = "confirmed" | "inferred" | "unknown";

export type AcademicStage =
  | "大一"
  | "大二"
  | "大三"
  | "大四"
  | "已毕业/在职";

export type GpaBand = "<80" | "80-85" | "85-90" | "90+";

export type TargetDegree =
  | "master"
  | "master_then_phd"
  | "direct_phd"
  | "undecided";

export type PrimaryGoal =
  | "deepen_major"
  | "pivot_direction"
  | "career_boost"
  | "future_phd"
  | "explore";

export type BudgetScope = "total" | "tuition_only";
export type BudgetStrictness = "approx" | "hard_cap";
export type DurationLimit = "prefer_1yr" | "max_1yr" | "prefer_2yr" | "any";

export interface PreferenceSignal {
  id: string;
  dimension: string;
  preferredLabel: string;
  summary: string;
  sourceQuestion: string;
  status: "inferred" | "confirmed" | "rejected";
}

export interface PendingConfirmation {
  field: string;
  label: string;
  proposedValue: string;
  reason: string;
}

export interface StudentProfile {
  confirmed: boolean;
  updatedAt?: string;
  // L1: 申请资格 (Eligibility)
  eligibility: {
    undergradSchool: string | null;
    major: string | null;
    academicStage?: AcademicStage | null;
    rankScope: "专业" | "年级" | "未知" | null;
    rankPercent: number | null; // e.g., 15 means top 15%
    baoyanStatus: "已获推免" | "有望推免" | "走统考/境外" | "不确定" | null;
    englishTest: "IELTS" | "TOEFL" | "未考" | null;
    ieltsOverall: number | null;
    ieltsListening: number | null;
    ieltsReading: number | null;
    ieltsWriting: number | null;
    ieltsSpeaking: number | null;
    toeflOverall: number | null;
    cet6Score: number | null;
    standardizedTest: "GMAT" | "GRE" | "未考" | null;
    gmatScore: number | null;
    greScore: number | null;
    greQuant: number | null;
    prerequisites: string[]; // e.g., ["微积分", "线性代数", "概率统计", "计量经济学", "Python"]
  };
  // L2: 竞争力 (Competitiveness)
  competitiveness: {
    gpa: number | null;
    gpaScale: number | null; // 4.0, 5.0, or 100
    gpaBand?: GpaBand | null;
    internships: InternshipItem[];
    research: string[];
    competitions: string[];
    overseasExperience: string | null;
  };
  // L3: 个人偏好与目标 (Preferences & Goals)
  preferences: {
    careerDirections: string[];
    targetRegions: string[]; // e.g., ["北美", "欧洲", "大陆", "香港", "新加坡", "澳洲"]
    budgetMaxWan: number | null; // budget in 10k CNY
    preferredDurationMaxMonths: number | null;
    degreePreference: ("授课型" | "研究型" | "直博")[] | null;
  };
  // Extended unified fields for Home Flow (5-category model)
  goals?: {
    targetDegree: TargetDegree | null;
    primaryGoal: PrimaryGoal | null;
    targetDisciplines: string[];
    goalNote: string | null;
  };
  constraints?: {
    budgetWan: number | null;
    budgetScope: BudgetScope | null;
    budgetStrictness: BudgetStrictness | null;
    intake: string | null;
    excludedRegions: string[];
    durationLimit: DurationLimit | null;
  };
  negotiablePreferences?: {
    priorityFocus: "curriculum" | "prestige" | "career" | "research" | "balanced" | null;
    transitPreference?: "no_car" | "car_ok" | "any" | null;
    cityVibe?: "metropolis" | "college_town" | "any" | null;
    communityPref?: "chinese_rich" | "open" | null;
    preferenceSignals: PreferenceSignal[];
  };
  fieldStatus?: Record<string, FieldConfirmStatus>;
  pendingConfirmations?: PendingConfirmation[];
  // Optional provenance highlights from resume extraction
  extractionMeta?: {
    sourceType: "resume_pdf" | "resume_text" | "manual";
    provider: string;
    extractedAt: string;
    snippets: Record<string, string>;
    unknownFields: string[];
  };
}

// ──────────────────────────────────────────────────────────
// Structured Match & Decision Output (6 Fixed Sections)
// ──────────────────────────────────────────────────────────
export type GateStatus = "符合" | "不符合" | "待核" | "不适用";
export type EvidenceKind = "官网" | "规则" | "BG案例" | "访谈" | "推论" | "待核";

export interface GateCheckItem {
  id: string;
  label: string;
  studentFact: string;
  projectBasis: string;
  status: GateStatus;
  alternativeNote: string | null;
  evidenceKind: EvidenceKind;
  sourceIds: string[];
  changeable: boolean; // false for hard limits like undergrad major restriction
  nextStep: string | null;
}

export interface DiagnosticBullet {
  title: string;
  detail: string;
  studentFact: string;
  projectBasis: string;
  evidenceKind: EvidenceKind;
  sourceIds: string[];
}

export interface DecisionSignals {
  provider: "jev" | "deepseek-adapter" | "heuristic";
  eligibilityCertainty: number; // 0-1 calibrated probability
  experienceFit: number; // 0-1
  preferenceFit: number | null; // null if preferences empty
  evidenceCompleteness: number; // 0-1
  tier: "高度适配" | "值得争取" | "需补硬项" | "资料待核";
  rationale: string;
  notes: string[];
}

export interface DiagnosisReport {
  programId: string;
  programName: string;
  schoolName: string;
  intake: string;
  route: string;
  deadlineStatus: string;
  generatedAt: string;
  providerUsed: {
    rules: "deterministic";
    systemOne: DecisionSignals["provider"];
    explainer: "deepseek" | "template";
  };
  signals: DecisionSignals;
  // 6 Fixed Sections matching 产品讨论备忘.md
  hardRequirements: GateCheckItem[];
  strengths: DiagnosticBullet[];
  mustImprove: GateCheckItem[];
  immutableLimits: GateCheckItem[];
  optionalUpgrades: DiagnosticBullet[];
  goalFit: {
    hasPreferences: boolean;
    summary: string;
    dimensions: {
      label: string;
      status: "契合" | "权衡" | "冲突" | "未填偏好" | "项目待核";
      detail: string;
    }[];
  };
  pendingItems: {
    studentMissing: string[];
    programMissing: string[];
  };
  summaryReason: string;
}

export interface DiscoverResultItem {
  program: ProgramListItem;
  tier: DecisionSignals["tier"];
  signals: DecisionSignals;
  summaryReason: string;
  passedGates: number;
  failedGates: number;
  pendingGates: number;
  keyBlocker: string | null;
}

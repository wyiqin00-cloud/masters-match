import type { StudentProfile } from "@/lib/types";

export type FeasibilityCategory =
  | "已提供的信息满足已核对要求"
  | "有明确需要补足的条件"
  | "用户信息不足，暂时无法判断"
  | "项目资料不足，暂时无法判断"
  | "与明确约束冲突";

export interface ProgramFeeBreakdown {
  tuitionDisplay: string;
  tuitionWan: number | null;
  livingEstimateWan: number | null;
  totalEstimateWan: number | null;
  unverifiedPart: string | null;
}

export interface RouteProgramItem {
  id: string;
  schoolId: string;
  schoolName: string;
  programName: string;
  programNameZh: string;
  region: string;
  country: string;
  kind: "master" | "doctoral";
  discipline: string;
  durationText: string;
  durationMonths: number | null;
  feasibility: FeasibilityCategory;
  relationToUser: string;
  checkedRequirements: string[];
  missingFromUser: string[];
  missingFromProgram: string[];
  fee: ProgramFeeBreakdown;
  sourceIds: string[];
  sourceUrl: string;
  nextStep: string;
}

export interface RouteOption {
  id: string;
  title: string;
  whyForUser: string;
  keyTradeoffOrGap: string;
  fitBasis: string;
  programs: RouteProgramItem[];
  totalMatchedCount: number;
  unverifiedFeeCount: number;
  checkedRequirementsSummary: string[];
  missingStudentInfo: string[];
  missingProgramInfo: string[];
  feeSummary: {
    tuitionRange: string;
    livingEstimate: string;
    totalRange: string;
    unverifiedNote: string | null;
  };
  sourceIds: string[];
  cityNotes?: {
    city: string;
    country: string;
    transit: string;
    carNeeded: string;
    monthlyLivingCny: string;
    chineseCommunity: string;
  }[];
  nextStep: string;
}

export interface FollowUpOption {
  id: string;
  label: string;
  value: string;
  hint?: string;
}

export interface FollowUpQuestion {
  key: string;
  slotLabel: string;
  question: string;
  whyAsking: string;
  options: FollowUpOption[];
  allowFreeText: boolean;
}

export interface HomeEvaluation {
  profileSummary: string;
  knownFactsCount: number;
  unknownHighlights: string[];
  routes: RouteOption[];
  conflictNotice: string | null;
  unverifiedPoolCount: number;
  nextQuestion: FollowUpQuestion | null;
  generatedAt: string;
}

export interface HomeTurnRequest {
  profile: StudentProfile;
  previousEvaluation?: HomeEvaluation | null;
  askedKeys?: string[];
  currentQuestion?: FollowUpQuestion | null;
  selectedOption?: FollowUpOption | null;
  freeText?: string;
  action?: "answer" | "confirm_signal" | "reject_signal";
  signalId?: string;
}

export interface HomeTurnResponse {
  profile: StudentProfile;
  evaluation: HomeEvaluation;
  changeSummary: string;
  agentReply?: string;
  routesChanged: boolean;
  preferenceConfirmationPrompt: {
    signalId: string;
    summary: string;
    sourceQuestion: string;
  } | null;
  aiStatus: "ok" | "offline" | "error";
  aiError?: string;
}

import type {
  CompetitivenessLevel,
  DecisionSignals,
  EligibilityAssessment,
  GateCheckItem,
} from "./types";

export function assessEligibility(gates: GateCheckItem[]): EligibilityAssessment {
  const real = gates.filter((g) => g.id !== "budget-note" && g.status !== "不适用");
  const unmet = real.filter((g) => g.status === "不符合").map((g) => g.label);
  const pending = real.filter((g) => g.status === "待核").map((g) => g.label);
  if (unmet.length > 0) return { status: "不符合", unmet, pending };
  if (pending.length > 0 || real.length === 0) {
    return { status: "待核验", unmet, pending };
  }
  return { status: "符合", unmet, pending };
}

export function deriveCompetitiveness(
  signals: Pick<DecisionSignals, "eligibilityCertainty" | "experienceFit" | "preferenceFit">,
  eligibilityStatus: EligibilityAssessment["status"]
): CompetitivenessLevel {
  const composite =
    signals.preferenceFit !== null
      ? signals.eligibilityCertainty * 0.45 +
        signals.experienceFit * 0.35 +
        signals.preferenceFit * 0.2
      : signals.eligibilityCertainty * 0.55 + signals.experienceFit * 0.45;
  let level: CompetitivenessLevel =
    composite >= 0.7 ? "相对稳妥" : composite >= 0.5 ? "匹配" : "冲刺";
  if (eligibilityStatus !== "符合" && level === "相对稳妥") level = "匹配";
  return level;
}

export function competitivenessFromTier(
  tier: "冲刺" | "匹配" | "保底",
  eligibilityStatus: EligibilityAssessment["status"]
): CompetitivenessLevel {
  let level: CompetitivenessLevel =
    tier === "保底" ? "相对稳妥" : tier === "匹配" ? "匹配" : "冲刺";
  if (eligibilityStatus !== "符合" && level === "相对稳妥") level = "匹配";
  return level;
}

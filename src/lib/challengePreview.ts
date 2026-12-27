import { paymentsPaused } from "../../functions/src/stripe/paymentAvailability";
import { challengeConfigs, type ChallengeConfig } from "./challengeConfig";

// Public copy follows the same pure release hold as both checkout handlers.
// No checkout authority or credentials are shipped to the browser.
export const preview = {
  label: paymentsPaused() ? "Preview a challenge" : "Configure a challenge",
  status: paymentsPaused() ? "New purchases are paused." : "Check purchase eligibility before applying.",
};

export function previewLink(balance: number, phase: string, style = "normal") {
  return "/challenge-builder?" + new URLSearchParams({ balance: String(balance), phase, style });
}

export function readPreview(params: URLSearchParams) {
  const balance = params.get("balance");
  // Legacy checkout URLs use a zero-based size index. Preview URLs use actual USD.
  const index = balance !== null
    ? challengeConfigs.findIndex(c => String(c.accountSize) === balance)
    : challengeConfigs.findIndex((_, i) => String(i) === params.get("size"));
  const accountIdx = index < 0 ? 1 : index;
  const requested = params.get("phase");
  const phase: keyof ChallengeConfig["phases"] =
    requested === "1-phase" || requested === "3-phase" ? requested : "2-phase";
  const style: "normal" | "swing" = params.get("style") === "swing" ? "swing" : "normal";
  return { accountIdx, phase, style };
}

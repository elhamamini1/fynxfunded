import { onCall } from "firebase-functions/v2/https";
import { requireFundedMfa } from "./fundedMfa";

/** How long the website may show private pages before it asks again (the site accepts at most five minutes). */
export const ACCESS_WINDOW_MS = 4 * 60 * 1000;

/**
 * "May this signed-in user open private Funded pages?" (called by ProtectedRoute).
 * Says yes only to the owner accounts in privateFundedPolicy.ts that hold the
 * operator-set claim and a pinned UID, with their two-factor step done when it
 * is on. Everyone else gets permission-denied and stays on /account.
 */
export const fundedPrivateAccess = onCall({ region: "us-central1", maxInstances: 5 }, async request => {
  await requireFundedMfa(request);
  return { authorized: true as const, ownerUID: request.auth!.uid, expiresAt: Date.now() + ACCESS_WINDOW_MS };
});

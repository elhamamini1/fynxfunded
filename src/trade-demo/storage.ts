import { doc, getDocFromServer, onSnapshot, runTransaction, updateDoc } from "firebase/firestore";
import { archiveHistory } from "@/engine/core";
import type { AccountState } from "@/engine/types";
import { db } from "@/lib/firebase";
import { cleanLearning, type Learning } from "./learning";
import { DEMO_SIZES, validPlan, type DemoMarket, type DemoPlan } from "./specs";

/**
 * Where a demo account is kept: on this device, and in the trader's own FYNX
 * profile (users/{uid}.fynxDemo) so it follows them to another device. The
 * profile rules already let a user write their own document. A demo balance is
 * worth nothing and is never read by challenges, payouts or funded accounts.
 */
export interface PriceAlert { id: string; marketId: string; price: number; /** Tell when the price is at or above (true), or at or below (false). */ above: boolean }
export interface DemoSave {
  /** Revisions are per simulation only. "pendingFrom" is a device-only outbox marker. */
  revision?: string;
  pendingFrom?: string;
  openedAt?: number;
  /** Lessons, practice rounds and trade notes. They stay when a new demo starts. */
  learn?: Learning;
  v: 1; plan: DemoPlan; state: AccountState; /** Contracts of traded and watched markets, by engine symbol. */ markets: Record<string, DemoMarket>; watch: string[]; /** Prices the trader wants to hear about. */ alerts?: PriceAlert[]; updatedAt: number; /** Until when stops and limits were checked. */ checkedAt: number }

const KEEP_DEALS = 200, MAX_CHARS = 600_000;
const key = (uid: string) => `fynx-demo:${uid}`;

export function parseSave(raw: unknown): DemoSave | null {
  try {
    const s = (typeof raw === "string" ? JSON.parse(raw) : raw) as DemoSave | null;
    const a = s?.state;
    if (!s || s.v !== 1 || !validPlan(s.plan) || !a || !Number.isFinite(a.balance) || !Array.isArray(a.positions) || !Array.isArray(a.orders) || !Array.isArray(a.history) || typeof s.markets !== "object" || !s.markets) return null;
    // A trade whose contract is missing could not be valued: treat the save as damaged.
    if ([...a.positions, ...a.orders].some(p => !s.markets[p.symbol])) return null;
    return { ...s, ...(s.learn ? { learn: cleanLearning(s.learn) } : {}), alerts: Array.isArray(s.alerts) ? s.alerts.filter(x => x && typeof x.id === "string" && typeof x.marketId === "string" && x.price > 0 && typeof x.above === "boolean").slice(0, 20) : [], watch: Array.isArray(s.watch) ? s.watch.filter(w => typeof w === "string").slice(0, 60) : [], updatedAt: Number(s.updatedAt) || 0, checkedAt: Number(s.checkedAt) || 0 };
  } catch { return null; }
}
export const readDevice = (uid: string): DemoSave | null => { try { return parseSave(localStorage.getItem(key(uid))); } catch { return null; } };
export function writeDevice(uid: string, save: DemoSave | null) { try { if (save) localStorage.setItem(key(uid), JSON.stringify(save)); else localStorage.removeItem(key(uid)); return true; } catch { return false; } }
export const isDeviceKey = (uid: string, k: string | null) => k === key(uid);

/** Old closed trades are dropped from the save; their results stay in the totals. */
export const trimmed = (s: DemoSave): DemoSave => (s.state.history.length > KEEP_DEALS + 50 ? { ...s, state: archiveHistory(s.state, { keep: KEEP_DEALS, resetHourUtc: 22 }).state } : s);

export interface CloudCopy {
  read: (uid: string) => Promise<DemoSave | null>;
  write: (uid: string, save: DemoSave, expected: string) => Promise<void>;
  listen?: (uid: string, receive: (save: DemoSave) => void, failed: () => void) => () => void;
}
export class DemoConflict extends Error {}
export const revisionOf = (s: DemoSave | null) =>
  s ? s.revision || [s.state.accountId, s.state.sequence, s.updatedAt].join("/") : "empty";

// A failed read, an unsupported version or a damaged copy must never look like a new account.
function readProfile(data: { fynxDemo?: unknown } | undefined): DemoSave | null {
  if (!data) throw Error("Account setup is incomplete. Sign in again to continue.");
  if (data.fynxDemo == null) return null;
  const save = parseSave(data.fynxDemo);
  if (!save) throw Error("This version cannot read the saved demo.");
  delete save.pendingFrom;
  return save;
}

export const profileCopy: CloudCopy = {
  async read(uid) {
    if (!db) throw Error("Offline");
    const snap = await getDocFromServer(doc(db, "users", uid));
    return readProfile(snap.data());
  },
  async write(uid, save, expected) {
    const text = JSON.stringify(save);
    if (!db || new TextEncoder().encode(text).length > MAX_CHARS) throw Error("Could not save this demo");
    const ref = doc(db, "users", uid);
    await runTransaction(db, async tx => {
      const latest = readProfile((await tx.get(ref)).data());
      if (revisionOf(latest) === revisionOf(save)) return; // Retry after a lost acknowledgement.
      if (revisionOf(latest) !== expected) throw new DemoConflict();
      tx.update(ref, { fynxDemo: text });
    });
  },
  listen(uid, receive, failed) {
    if (!db) throw Error("Offline");
    return onSnapshot(doc(db, "users", uid), snap => {
      if (snap.metadata.hasPendingWrites || snap.metadata.fromCache) return;
      try {
        const next = readProfile(snap.data());
        if (next) receive(next);
      } catch { failed(); }
    }, failed);
  },
};
/** The trader asked for an email when challenges open: kept in their own profile, where the owner can find it (users with `fundedInterest`). */
export async function saveInterest(uid: string, size: number, at: number) { if (!db) throw Error("offline"); await updateDoc(doc(db, "users", uid), { fundedInterest: { at: new Date(at).toISOString(), size } }); }
export { DEMO_SIZES };

// ═══════════════════════════════════════════════════════════
// AUTH SERVICE — Firebase Auth + Firestore adapter
// ═══════════════════════════════════════════════════════════

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  sendPasswordResetEmail,
  onIdTokenChanged,
  updatePassword as firebaseUpdatePassword,
  sendEmailVerification as firebaseSendEmailVerification,
  reauthenticateWithCredential,
  EmailAuthProvider,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithRedirect,
  signInWithPopup,
  getRedirectResult,
  updateProfile,
} from "firebase/auth";
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";
import { auth as firebaseAuth, db as firebaseDb, isFirebaseConfigured } from "@/lib/firebase";
import { authDestinationFromSearch, loginPath } from "@/lib/auth-destination";
import { recordLoginSession } from "@/services/session-tracker";
import { mfaCall, mfaStatus, verifySignInTwoFactor } from "@/services/security";
import type { User } from "./types";

export type SignupResult = User & { verificationEmailSent?: boolean; verificationEmailError?: string };

export interface AuthService {
  signUp(email: string, password: string, fullName: string): Promise<SignupResult>;
  signIn(email: string, password: string, twoFactorCode?: string): Promise<User>;
  signInWithGoogle(): Promise<User>;
  signInWithApple(): Promise<User>;
  signOut(): Promise<void>;
  resetPassword(email: string): Promise<void>;
  getCurrentUser(): User | null;
  onAuthStateChange(callback: (user: User | null) => void): () => void;
  updatePassword(currentPassword: string, newPassword: string): Promise<void>;
  sendEmailVerification(): Promise<void>;
  handleRedirectResult(): Promise<User | null>;
  refreshCurrentUser(): Promise<User | null>;
}

// ── Firestore user doc helpers ────────────────────────────

async function createOrUpdateFirestoreUser(
  uid: string,
  data: { email: string; displayName: string; provider: string },
) {
  if (!firebaseDb) return;
  const userRef = doc(firebaseDb, "users", uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) {
    await setDoc(userRef, {
      uid,
      email: data.email,
      displayName: data.displayName || "Trader",
      provider: data.provider,
      nickname: "",
      country: "",
      createdAt: serverTimestamp(),
      kycStatus: "not_started",
      kycProvider: "",
      kycSessionId: "",
      kycSubmittedAt: null,
      kycVerifiedAt: null,
      kycRejectionReason: "",
      twoFactorEnabled: false,
      loginAlertsEnabled: false,
      backupCodesGeneratedAt: null,
      activeSessions: 0,
      lastSecurityUpdate: serverTimestamp(),
    });
    // Security preferences are initialized when settings are opened. Creating
    // them here coupled signup to the separately staged MFA rules rollout.
  } else {
    // The MFA status transaction may have created a metadata-only root first.
    // Fill missing public profile fields without resetting preferences or factors.
    const current = snap.data();
    const missing = Object.fromEntries(Object.entries({ email: data.email, displayName: data.displayName || "Trader", provider: data.provider })
      .filter(([key]) => !current[key]));
    if (Object.keys(missing).length) await setDoc(userRef, missing, { merge: true });
  }
}

/** Read Firestore user doc to hydrate fields not in Firebase Auth */
async function getFirestoreUserData(uid: string): Promise<Partial<User> & { displayName?: string } | null> {
  if (!firebaseDb) return null;
  try {
    const snap = await getDoc(doc(firebaseDb, "users", uid));
    if (snap.exists()) return snap.data() as any;
  } catch (e) {
    console.error("[AuthService] Failed to read Firestore user doc:", e);
  }
  return null;
}


function firestoreDateToString(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null && "toDate" in value && typeof (value as { toDate: () => Date }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return "";
}

// ── Map Firebase user → app User ─────────────────────────

function getProviderType(fbUser: import("firebase/auth").User): User["provider"] {
  const providers = fbUser.providerData.map((p) => p.providerId);
  if (providers.includes("google.com")) return "google";
  if (providers.includes("apple.com")) return "apple";
  if (providers.includes("password")) return "email";
  return "oauth";
}

function firebaseUserToUser(fbUser: import("firebase/auth").User): User {
  return {
    userId: fbUser.uid,
    email: fbUser.email || "",
    fullName: fbUser.displayName || "",
    nickname: "",
    country: "",
    createdAt: fbUser.metadata.creationTime || new Date().toISOString(),
    emailVerified: fbUser.emailVerified,
    kycStatus: "not_started",
    provider: getProviderType(fbUser),
  };
}

async function requireVerifiedSession() {
  const status = await mfaStatus();
  if (status.required && !status.verified) {
    const error = new Error("Enter your authenticator or recovery code to continue.") as Error & { code: string };
    error.code = "auth/two-factor-required";
    throw error;
  }
  return status;
}

function assertSameUser(uid: string) {
  if (firebaseAuth?.currentUser?.uid !== uid) {
    throw Object.assign(new Error("Your account changed. Please sign in again."), { code: "auth/session-changed" });
  }
}

const REDIRECT_FALLBACK_ERRORS = new Set([
  "auth/popup-blocked",
  "auth/operation-not-supported-in-this-environment",
]);

export function shouldUseRedirectFallback(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("code" in error)) return false;
  const code = String((error as { code?: unknown }).code);
  if (REDIRECT_FALLBACK_ERRORS.has(code)) return true;

  // Safari can surface blocked popup-helper communication as internal-error
  // instead of popup-blocked. Redirect is the safe recovery for that browser.
  const isSafari = typeof navigator !== "undefined"
    && /^((?!chrome|chromium|android).)*safari/i.test(navigator.userAgent);
  return isSafari && code === "auth/internal-error";
}

/** The link in the email brings people back to where they were going, such as their demo account. */
async function sendVerification(user: import("firebase/auth").User) {
  const next = authDestinationFromSearch(window.location.search);
  if (!next) return firebaseSendEmailVerification(user);
  try { await firebaseSendEmailVerification(user, { url: window.location.origin + loginPath(next) }); }
  catch (error) {
    // The way back is a convenience: an address Firebase does not know must not stop the email.
    if (!/continue-uri/.test(String((error as { code?: unknown })?.code))) throw error;
    await firebaseSendEmailVerification(user);
  }
}

// ── Firebase adapter ──────────────────────────────────────

class FirebaseAuthService implements AuthService {
  private currentUser: User | null = null;

  private getAuth() {
    if (!firebaseAuth) throw new Error("Firebase not configured");
    return firebaseAuth;
  }

  /** Hydrate user fields from Firestore (fullName, nickname, country) */
  private async hydrateFromFirestore(user: User): Promise<User> {
    const fsData = await getFirestoreUserData(user.userId);
    if (fsData) {
      if (!user.fullName && fsData.displayName) user.fullName = fsData.displayName;
      if (fsData.nickname) user.nickname = fsData.nickname;
      if (fsData.country) user.country = fsData.country;
      user.kycStatus = fsData.kycStatus || "not_started";
      user.kycProvider = fsData.kycProvider || "";
      user.kycSessionId = fsData.kycSessionId || "";
      user.kycSubmittedAt = firestoreDateToString(fsData.kycSubmittedAt);
      user.kycVerifiedAt = firestoreDateToString(fsData.kycVerifiedAt);
      user.kycRejectionReason = fsData.kycRejectionReason || "";
      user.twoFactorEnabled = !!fsData.twoFactorEnabled;
      user.loginAlertsEnabled = !!fsData.loginAlertsEnabled;
      user.backupCodesGeneratedAt = firestoreDateToString(fsData.backupCodesGeneratedAt);
      user.activeSessions = Number(fsData.activeSessions || 0);
      user.lastSecurityUpdate = firestoreDateToString(fsData.lastSecurityUpdate);
    }
    return user;
  }

  private async finishOAuthSignIn(
    fbUser: import("firebase/auth").User,
    provider: string,
  ): Promise<User> {
    if (!fbUser.emailVerified) throw Object.assign(new Error("Please verify your email before logging in."), { code: "auth/email-not-verified" });
    await requireVerifiedSession();
    assertSameUser(fbUser.uid);
    await createOrUpdateFirestoreUser(fbUser.uid, {
      email: fbUser.email || "",
      displayName: fbUser.displayName || "Trader",
      provider,
    });

    const user = await this.hydrateFromFirestore(firebaseUserToUser(fbUser));
    assertSameUser(fbUser.uid);
    this.currentUser = user;
    recordLoginSession(user.userId).catch(console.error);
    return user;
  }

  private async signInWithOAuthProvider(
    provider: GoogleAuthProvider | OAuthProvider,
    providerName: "google" | "apple",
  ): Promise<User> {
    try {
      // Popup is reliable on the production custom domain and keeps the OAuth
      // helper state in the same page. Redirect remains a fallback for browsers
      // that explicitly block or do not support popups.
      const credential = await signInWithPopup(this.getAuth(), provider);
      return await this.finishOAuthSignIn(credential.user, providerName);
    } catch (error) {
      if (!shouldUseRedirectFallback(error)) throw error;
      sessionStorage.setItem("fynx_oauth_pending", providerName);
      await signInWithRedirect(this.getAuth(), provider);
      return {} as User;
    }
  }

  async signUp(email: string, password: string, fullName: string): Promise<SignupResult> {
    const auth = this.getAuth();
    const normalizedEmail = email.trim().toLowerCase();
    const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
    this.currentUser = null;
    // Creating the identity has succeeded. Optional profile/mail failures must
    // never send this person back through account creation or mask a retry.
    try { await updateProfile(cred.user, { displayName: fullName.trim() }); } catch { /* Repair profile at the next verified sign-in. */ }
    assertSameUser(cred.user.uid);
    let verificationEmailSent = true;
    try {
      await sendVerification(cred.user);
    } catch {
      verificationEmailSent = false;
    }
    assertSameUser(cred.user.uid);
    try {
      await createOrUpdateFirestoreUser(cred.user.uid, {
        email: cred.user.email || normalizedEmail, displayName: fullName.trim(), provider: "email",
      });
    } catch { /* Repaired by verified sign-in. */ }
    assertSameUser(cred.user.uid);
    // Retain only the unverified Firebase identity for explicit resend. The
    // app's auth listener and protected routes never accept it as signed in.
    return { ...firebaseUserToUser(cred.user), verificationEmailSent,
      ...(!verificationEmailSent ? { verificationEmailError: "Your account was created, but the verification email could not be sent. Please try sending it again." } : {}) };
  }

  async signIn(email: string, password: string, twoFactorCode?: string): Promise<User> {
    let fbUser = this.getAuth().currentUser;
    const normalizedEmail = email.trim().toLowerCase();
    if (twoFactorCode && (!fbUser || fbUser.email?.toLowerCase() !== normalizedEmail)) {
      throw Object.assign(new Error("Your sign-in session changed. Restart sign-in to continue."), { code: "auth/session-changed" });
    }
    if (!twoFactorCode) fbUser = (await signInWithEmailAndPassword(this.getAuth(), normalizedEmail, password)).user;
    if (!fbUser) throw new Error("Sign in again to continue.");
    if (!fbUser.emailVerified) {
      // Keep only the first-factor Firebase session so the user can explicitly
      // resend verification. onAuthStateChange never publishes unverified users.
      throw Object.assign(new Error("Please verify your email before logging in."), { code: "auth/email-not-verified" });
    }
    if (twoFactorCode) await verifySignInTwoFactor(fbUser.uid, twoFactorCode);
    await requireVerifiedSession();
    assertSameUser(fbUser.uid);
    await createOrUpdateFirestoreUser(fbUser.uid, {
      email: fbUser.email || email.trim(), displayName: fbUser.displayName || "Trader", provider: getProviderType(fbUser),
    });
    assertSameUser(fbUser.uid);
    const user = await this.hydrateFromFirestore(firebaseUserToUser(this.getAuth().currentUser!));
    assertSameUser(fbUser.uid);
    this.currentUser = user;
    recordLoginSession(user.userId).catch(console.error);
    return user;
  }

  async signInWithGoogle(): Promise<User> {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    return this.signInWithOAuthProvider(provider, "google");
  }

  async signInWithApple(): Promise<User> {
    const provider = new OAuthProvider("apple.com");
    provider.addScope("email");
    provider.addScope("name");
    try {
      return await this.signInWithOAuthProvider(provider, "apple");
    } catch (err: any) {
      if (err?.code === "auth/operation-not-allowed") {
        throw new Error("Apple Sign-In is not configured yet. Enable it in Firebase Console.");
      }
      throw err;
    }
  }

  async handleRedirectResult(): Promise<User | null> {
      const result = await getRedirectResult(this.getAuth());
      if (result?.user) {
        const providerId = result.providerId || "oauth";
        const providerName = providerId.includes("apple") ? "apple" : providerId.includes("google") ? "google" : providerId;

        sessionStorage.removeItem("fynx_oauth_pending");
        return await this.finishOAuthSignIn(result.user, providerName);
      }
    return null;
  }

  async signOut(): Promise<void> {
    const uid = this.getAuth().currentUser?.uid;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { await Promise.race([mfaCall("logout"), new Promise(resolve => { timer = setTimeout(resolve, 5000); })]); } catch { /* Local sign-out must still work offline. */ }
    finally { clearTimeout(timer); }
    if (this.getAuth().currentUser?.uid !== uid) return;
    await firebaseSignOut(this.getAuth());
    this.currentUser = null;
  }

  async resetPassword(email: string): Promise<void> {
    await sendPasswordResetEmail(this.getAuth(), email.trim().toLowerCase(), {
      url: window.location.origin + (import.meta.env.BASE_URL || "/") + "login",
    });
  }

  getCurrentUser(): User | null {
    return this.currentUser;
  }

  onAuthStateChange(callback: (user: User | null) => void): () => void {
    let generation = 0;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = onIdTokenChanged(this.getAuth(), async (fbUser) => {
      const turn = ++generation;
      clearTimeout(expiry);
      if (!fbUser || !fbUser.emailVerified) { this.currentUser = null; callback(null); return; }
      if (this.currentUser && this.currentUser.userId !== fbUser.uid) { this.currentUser = null; callback(null); }
      if (fbUser) {
        try {
          const status = await requireVerifiedSession();
          if (turn !== generation || this.getAuth().currentUser?.uid !== fbUser.uid) return;
          const user = await this.hydrateFromFirestore(firebaseUserToUser(fbUser));
          if (turn !== generation || this.getAuth().currentUser?.uid !== fbUser.uid) return;
          if (status.required && (!status.expiresAt || status.expiresAt <= Date.now())) throw new Error("Session expired");
          this.currentUser = user;
          callback(user);
          if (status.required && status.expiresAt) expiry = setTimeout(() => {
            if (turn === generation) { this.currentUser = null; callback(null); }
          }, Math.max(0, status.expiresAt - Date.now()));
        } catch {
          if (turn === generation) { this.currentUser = null; callback(null); }
        }
      } else { this.currentUser = null; callback(null); }
    });
    return () => { ++generation; clearTimeout(expiry); unsubscribe(); };
  }

  async updatePassword(currentPassword: string, newPassword: string): Promise<void> {
    const fbUser = this.getAuth().currentUser;
    if (!fbUser || !fbUser.email) throw new Error("Not authenticated");
    const credential = EmailAuthProvider.credential(fbUser.email, currentPassword);
    await reauthenticateWithCredential(fbUser, credential);
    await firebaseUpdatePassword(fbUser, newPassword);
  }

  async sendEmailVerification(): Promise<void> {
    const fbUser = this.getAuth().currentUser;
    if (!fbUser) throw new Error("Not authenticated");
    await sendVerification(fbUser);
  }

  async refreshCurrentUser(): Promise<User | null> {
    const fbUser = this.getAuth().currentUser;
    if (!fbUser) return null;
    await fbUser.reload();
    assertSameUser(fbUser.uid);
    if (!fbUser.emailVerified) throw Object.assign(new Error("Please verify your email before logging in."), { code: "auth/email-not-verified" });
    await fbUser.getIdToken(true);
    await requireVerifiedSession();
    const user = await this.hydrateFromFirestore(firebaseUserToUser(fbUser));
    assertSameUser(fbUser.uid);
    this.currentUser = user;
    return user;
  }
}

// ── Local fallback (no Firebase keys) ─────────────────────

class LocalAuthService implements AuthService {
  private listeners: Array<(user: User | null) => void> = [];
  private currentUser: User | null = null;

  constructor() {
    const stored = localStorage.getItem("fynx_session");
    if (stored) {
      try { this.currentUser = JSON.parse(stored); } catch { this.currentUser = null; }
    }
  }

  private persist(user: User | null) {
    this.currentUser = user;
    if (user) {
      localStorage.setItem("fynx_session", JSON.stringify(user));
      localStorage.setItem("fynx_user_name", user.fullName);
      localStorage.setItem("fynx_user_email", user.email);
    } else {
      localStorage.removeItem("fynx_session");
    }
    this.listeners.forEach((cb) => cb(user));
  }

  async signUp(email: string, _password: string, fullName: string): Promise<User> {
    const user: User = {
      userId: `usr_${Date.now().toString(36)}`, email, fullName, nickname: "", country: "",
      createdAt: new Date().toISOString(), emailVerified: false, kycStatus: "not_started", provider: "email",
    };
    this.persist(user);
    return user;
  }

  async signIn(email: string, _password: string, _twoFactorCode?: string): Promise<User> {
    const user: User = {
      userId: `usr_${Date.now().toString(36)}`, email,
      fullName: localStorage.getItem("fynx_user_name") || "Trader",
      nickname: "", country: "",
      createdAt: new Date().toISOString(), emailVerified: false, kycStatus: "not_started", provider: "email",
    };
    this.persist(user);
    return user;
  }

  async signInWithGoogle(): Promise<User> {
    throw new Error("Google sign-in requires Firebase configuration");
  }
  async signInWithApple(): Promise<User> {
    throw new Error("Apple sign-in requires Firebase configuration");
  }
  async handleRedirectResult(): Promise<User | null> { return null; }
  async signOut(): Promise<void> { this.persist(null); }
  async resetPassword(_email: string): Promise<void> { console.log("[AuthService] Password reset (local mode)"); }
  getCurrentUser(): User | null { return this.currentUser; }

  onAuthStateChange(callback: (user: User | null) => void): () => void {
    this.listeners.push(callback);
    callback(this.currentUser);
    return () => { this.listeners = this.listeners.filter((cb) => cb !== callback); };
  }

  async updatePassword(): Promise<void> { console.log("[AuthService] Password updated (local mode)"); }
  async sendEmailVerification(): Promise<void> { console.log("[AuthService] Verification email (local mode)"); }
  async refreshCurrentUser(): Promise<User | null> { return this.currentUser; }
}

/** Keeps public pages available without silently enabling insecure local auth. */
class UnconfiguredAuthService implements AuthService {
  private unavailable(): never {
    throw new Error("Account services are temporarily unavailable because Firebase is not configured.");
  }
  async signUp(): Promise<User> { return this.unavailable(); }
  async signIn(): Promise<User> { return this.unavailable(); }
  async signInWithGoogle(): Promise<User> { return this.unavailable(); }
  async signInWithApple(): Promise<User> { return this.unavailable(); }
  async signOut(): Promise<void> { return; }
  async resetPassword(): Promise<void> { return this.unavailable(); }
  getCurrentUser(): User | null { return null; }
  onAuthStateChange(callback: (user: User | null) => void): () => void {
    callback(null);
    return () => undefined;
  }
  async updatePassword(): Promise<void> { return this.unavailable(); }
  async sendEmailVerification(): Promise<void> { return this.unavailable(); }
  async handleRedirectResult(): Promise<User | null> { return null; }
  async refreshCurrentUser(): Promise<User | null> { return null; }
}

// In production, LocalAuth is NEVER allowed — Firebase must be configured.
// In dev, LocalAuth is only allowed if VITE_ALLOW_LOCAL_AUTH=true.
const allowLocalFallback =
  import.meta.env.DEV && import.meta.env.VITE_ALLOW_LOCAL_AUTH === "true";

export const authService: AuthService = isFirebaseConfigured
  ? new FirebaseAuthService()
  : allowLocalFallback
    ? new LocalAuthService()
    : new UnconfiguredAuthService();

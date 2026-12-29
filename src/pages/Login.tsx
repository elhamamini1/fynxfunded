import TradeMark from "@/components/TradeMark";
import DemoIntro from "@/components/DemoIntro";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { mapFirebaseError } from "@/lib/auth-error-map";
import { onIdTokenChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { mfaStatus } from "@/services/security";
import { authDestinationFromSearch, isDemoDestination } from "@/lib/auth-destination";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [verificationPending, setVerificationPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [redirectDismissed, setRedirectDismissed] = useState(false);
  const location = useLocation();
  const { signIn, signInWithGoogle, signInWithApple, signOut, sendEmailVerification, refreshUser } = useAuth();
  const destination = authDestinationFromSearch(location.search);
  const demo = isDemoDestination(destination);
  const refresh = useRef(refreshUser); refresh.current = refreshUser;

  // Show message from redirect (e.g. email verification required)
  const redirectMessage = (location.state as any)?.message || "";

  useEffect(() => {
    if (!auth) return;
    let active = true;
    let generation = 0, rechecked = false;
    const unsubscribe = onIdTokenChanged(auth, async (user) => {
      const turn = ++generation;
      if (!user) {
        setTwoFactorRequired(false); setTwoFactorCode(""); setVerificationPending(false);
        return;
      }
      if (!user.emailVerified) {
        setEmail(user.email || ""); setVerificationPending(true);
        setTwoFactorRequired(false);
        // Coming back from the link in the email: ask once whether the address is confirmed now.
        if (!rechecked) { rechecked = true; try { await refresh.current(); } catch { /* Not confirmed yet: the resend button stays. */ } }
        return;
      }
      try {
        const status = await mfaStatus();
        if (active && turn === generation && auth?.currentUser?.uid === user.uid && status.required && !status.verified) {
          setEmail(user.email || ""); setPassword(""); setTwoFactorRequired(true); setVerificationPending(false);
        }
      } catch { /* Sign-in actions display service errors. */ }
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  const showSignInError = (err: any) => {
    if (err?.code === "auth/two-factor-required") {
      setTwoFactorRequired(true); setPassword(""); setVerificationPending(false);
      setError(err.message);
    } else {
      setVerificationPending(err?.code === "auth/email-not-verified");
      setError(mapFirebaseError(err));
    }
  };
  const handleProvider = async (provider: () => Promise<unknown>) => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError(""); setNotice(""); setRedirectDismissed(true);
    try { await provider(); } catch (err) { showSignInError(err); }
    finally { submitting.current = false; setBusy(false); }
  };
  const resendVerification = async () => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError(""); setNotice(""); setRedirectDismissed(true);
    try { await sendEmailVerification(); setNotice("Verification email sent. Open the link, then log in again."); }
    catch (err) { setError(mapFirebaseError(err)); }
    finally { submitting.current = false; setBusy(false); }
  };
  const handleGoogle = () => handleProvider(signInWithGoogle);
  const handleApple = () => handleProvider(signInWithApple);
  const restartSignIn = async () => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setRedirectDismissed(true);
    try {
      await signOut(); setTwoFactorRequired(false); setTwoFactorCode(""); setPassword(""); setError(""); setNotice(""); setVerificationPending(false);
    } catch (err) { showSignInError(err); }
    finally { submitting.current = false; setBusy(false); }
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError(""); setNotice(""); setRedirectDismissed(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      setEmail(normalizedEmail);
      await signIn(normalizedEmail, password, twoFactorRequired ? twoFactorCode.trim() : undefined);
      // AuthContext navigates after the verified session has been published.
    } catch (err) { showSignInError(err); }
    finally { submitting.current = false; setTwoFactorCode(""); setBusy(false); }
  };

  const displayError = error || (!redirectDismissed ? redirectMessage : "");

  return (
    <main className={demo ? "trade-auth mx-auto grid min-h-[100svh] w-full max-w-md grid-cols-1 items-center gap-4 px-5 py-5 md:max-w-5xl md:grid-cols-2 md:gap-16 md:px-10" : "min-h-screen flex items-center justify-center dot-grid relative px-6"}>
      {demo && <DemoIntro destination={destination!} returning />}
      <div className={demo ? "w-full md:rounded-2xl md:border md:bg-card md:p-8" : "w-full max-w-sm animate-fade-up"}>
        <div className={demo ? "mb-5 text-center" : "text-center mb-10"}>
          {demo ? <TradeMark /> : <Link to="/" className="text-2xl font-bold tracking-tight">
            FYNX<span className="text-muted-foreground font-light ml-1">Funded</span>
          </Link>}
          <h1 className="mt-2 text-sm font-normal text-muted-foreground">{demo ? "Log in to open your free demo account." : "Welcome back. Log in to your dashboard."}</h1>
        </div>

        {displayError && <p role="alert" className="text-sm text-destructive mb-4 text-center">{displayError}</p>}

        {notice && <p role="status" className="text-sm mb-4 text-center">{notice}</p>}
        {verificationPending && <button type="button" disabled={busy} onClick={resendVerification} className="w-full mb-4 text-sm underline">Resend verification email</button>}

        <form aria-busy={busy} onSubmit={handleSubmit} className="space-y-4">
          <div hidden={twoFactorRequired}>
            <label htmlFor="login-email" className="text-xs font-medium text-muted-foreground block mb-1.5">Email</label>
            <input
              id="login-email"
              name="email"
              disabled={busy}
              autoCapitalize="none"
              spellCheck={false}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setVerificationPending(false); setNotice(""); }}
              className="w-full bg-card border border-border rounded-md px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-foreground/30 transition-shadow max-sm:text-base"
              placeholder="trader@example.com"
              required={!twoFactorRequired}
            />
          </div>
          <div hidden={twoFactorRequired}>
            <label htmlFor="login-password" className="text-xs font-medium text-muted-foreground block mb-1.5">Password</label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                disabled={busy}
                type={showPw ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-card border border-border rounded-md px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-foreground/30 transition-shadow pr-11 max-sm:text-base"
                placeholder="••••••••"
                required={!twoFactorRequired}
              />
              <button
                type="button"
                aria-label={showPw ? "Hide password" : "Show password"}
                onClick={() => setShowPw(!showPw)}
                className="absolute right-0 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center text-muted-foreground hover:text-foreground transition-colors"
              >
                {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {twoFactorRequired && (
            <div>
              <label htmlFor="login-code" className="text-xs font-medium text-muted-foreground block mb-1.5">Authenticator or recovery code</label>
              <input
                id="login-code"
                name="one-time-code"
                disabled={busy}
                autoCapitalize="characters"
                spellCheck={false}
                autoFocus
                autoComplete="one-time-code"
                maxLength={19}
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value.toUpperCase().slice(0, 19))}
                className="w-full bg-card border border-border rounded-md px-3 py-2.5 text-sm tracking-[0.35em] text-center focus:outline-none focus:ring-1 focus:ring-foreground/30 transition-shadow max-sm:text-base"
                placeholder="000000"
                required
              />
              <p className="text-[10px] text-muted-foreground mt-1">Enter your current authenticator code or an unused recovery code.</p>
            </div>
          )}
          <div className="flex justify-end">
            <Link to="/forgot-password" className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              Forgot password?
            </Link>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full bg-primary text-primary-foreground py-2.5 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors"
          >
            {busy ? "Please wait…" : twoFactorRequired ? "Verify & Log In" : "Log In"}
          </button>
        </form>
        {twoFactorRequired && <button type="button" disabled={busy} onClick={restartSignIn} className="w-full mt-4 text-sm underline">Restart sign-in or use another account</button>}

        <div className="relative my-6">
          <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border" /></div>
          <div className="relative flex justify-center text-xs"><span className="bg-background px-2 text-muted-foreground">or</span></div>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            disabled={busy || twoFactorRequired}
            onClick={handleGoogle}
            className="w-full flex items-center justify-center gap-2 border border-border bg-card rounded-md py-2.5 text-sm font-medium hover:bg-accent transition-colors"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
            Continue with Google
          </button>
          <button
            type="button"
            disabled={busy || twoFactorRequired}
            onClick={handleApple}
            className="w-full flex items-center justify-center gap-2 border border-border bg-card rounded-md py-2.5 text-sm font-medium hover:bg-accent transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-foreground"><path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/></svg>
            Continue with Apple
          </button>
        </div>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          Don't have an account?{" "}
          <Link to={`/signup${authDestinationFromSearch(location.search) ? location.search : ""}`} className="text-foreground hover:underline">Sign up</Link>
        </p>
        <p className="mt-2 text-center">
          <Link to={demo ? "/trade" : "/"} className="text-xs text-muted-foreground hover:text-foreground transition-colors">← Back to {demo ? "FYNXnews Trade" : "home"}</Link>
        </p>
      </div>
    </main>
  );
}

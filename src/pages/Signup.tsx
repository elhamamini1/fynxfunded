import TradeMark from "@/components/TradeMark";
import DemoIntro from "@/components/DemoIntro";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { authDestinationFromSearch, isDemoDestination } from "@/lib/auth-destination";
import { mapFirebaseError } from "@/lib/auth-error-map";

export default function Signup() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [signupSuccess, setSignupSuccess] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const { signUp, signInWithGoogle, signInWithApple, sendEmailVerification, refreshUser } = useAuth();
  const destination = authDestinationFromSearch(location.search);
  const demo = isDemoDestination(destination);
  const refresh = useRef(refreshUser); refresh.current = refreshUser;

  // Back from the email app: go on by itself once the address is confirmed.
  useEffect(() => {
    if (!signupSuccess) return;
    const back = () => { if (document.visibilityState === "visible" && !submitting.current) void (async () => { try { await refresh.current(); } catch { /* Not confirmed yet. */ } })(); };
    document.addEventListener("visibilitychange", back); window.addEventListener("focus", back);
    return () => { document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); };
  }, [signupSuccess]);

  const handleProvider = async (provider: () => Promise<void>) => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError("");
    try { await provider(); }
    catch (err: any) {
      if (err?.code === "auth/two-factor-required" || err?.code === "auth/email-not-verified") navigate(`/login${location.search}`, { state: { message: err.message, code: err.code } });
      else setError(mapFirebaseError(err));
    } finally { submitting.current = false; setBusy(false); }
  };
  const handleGoogle = () => handleProvider(signInWithGoogle);
  const handleApple = () => handleProvider(signInWithApple);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting.current) return;
    setError("");

    // Client-side password validation
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
      setError("Password must contain at least 1 special character.");
      return;
    }

    submitting.current = true; setBusy(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const result = await signUp(normalizedEmail, password, name.trim());
      setEmail(normalizedEmail);
      setVerificationSent(result.verificationEmailSent === true);
      if (result.verificationEmailSent !== true) setError(result.verificationEmailError || "Your account was created, but the verification email could not be sent. Please try again.");
      setSignupSuccess(true);
    } catch (err: any) {
      setError(mapFirebaseError(err));
    } finally { submitting.current = false; setBusy(false); }
  };

  const resendVerification = async () => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError("");
    try { await sendEmailVerification(); setVerificationSent(true); }
    catch (err) { setError(mapFirebaseError(err)); }
    finally { submitting.current = false; setBusy(false); }
  };

  const confirmed = async () => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError("");
    try { await refreshUser(); }
    catch (err: any) { setError(err?.code === "auth/email-not-verified" ? "Your email is not confirmed yet. Open the link in the email first, then try again." : mapFirebaseError(err)); }
    finally { submitting.current = false; setBusy(false); }
  };

  const nameField = <div>
    <label htmlFor="signup-name" className="text-xs font-medium text-muted-foreground block mb-1.5">{demo ? "Name (optional)" : "Full Name"}</label>
    <input
      id="signup-name"
      name="name"
      disabled={busy}
      type="text"
      autoComplete="name"
      value={name}
      onChange={(e) => setName(e.target.value)}
      className="w-full bg-card border border-border rounded-md px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-foreground/30 transition-shadow max-sm:text-base"
      placeholder={demo ? "" : "John Doe"}
      required={!demo}
    />
  </div>;

  if (signupSuccess) {
    return (
      <main className={demo ? "trade-auth grid min-h-[100svh] grid-cols-1 place-items-center px-5 py-5" : "min-h-screen flex items-center justify-center dot-grid relative px-6"}>
        <div className="w-full max-w-sm animate-fade-up text-center">
          <div className="mb-6">
            {demo ? <TradeMark /> : <Link to="/" className="text-2xl font-bold tracking-tight">
              FYNX<span className="text-muted-foreground font-light ml-1">Funded</span>
            </Link>}
          </div>
          <h1 className="text-lg font-semibold mb-2">{verificationSent ? "Check your email" : "Your account is created"}</h1>
          {verificationSent ? <p role="status" className="text-sm text-muted-foreground mb-6">
            We've sent a verification link to <strong>{email}</strong>. Open the link, then come back here. If you do not see it, look in your spam folder.
          </p> : <p className="text-sm text-muted-foreground mb-6">Verify <strong>{email}</strong> to finish setting up your account. You do not need to sign up again.</p>}
          {error && <p role="alert" className="text-sm text-destructive mb-4">{error}</p>}
          {verificationSent && <button type="button" disabled={busy} onClick={confirmed} className="mb-4 w-full rounded-md bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">{busy ? "Please wait…" : demo ? "I confirmed it, open my demo" : "I confirmed it, continue"}</button>}
          <button type="button" disabled={busy} onClick={resendVerification} className="block w-full mb-4 text-sm underline">{busy ? "Sending…" : verificationSent ? "Resend verification email" : "Send verification email"}</button>
          <Link to={`/login${location.search}`} className="text-sm text-foreground hover:underline">Go to Login</Link>
        </div>
      </main>
    );
  }

  return (
    <main className={demo ? "trade-auth mx-auto grid min-h-[100svh] w-full max-w-md grid-cols-1 items-center gap-4 px-5 py-5 md:max-w-5xl md:grid-cols-2 md:gap-16 md:px-10" : "min-h-screen flex items-center justify-center dot-grid relative px-6"}>
      {demo && <DemoIntro destination={destination!} />}
      <div className={demo ? "w-full md:rounded-2xl md:border md:bg-card md:p-8" : "w-full max-w-sm animate-fade-up"}>
        <div className={demo ? "mb-5 text-center" : "text-center mb-10"}>
          {demo ? <TradeMark /> : <Link to="/" className="text-2xl font-bold tracking-tight">
            FYNX<span className="text-muted-foreground font-light ml-1">Funded</span>
          </Link>}
          {demo ? <>
            <h1 className="mt-2 text-xl font-semibold tracking-tight">Get your free demo account</h1>
            <p className="mt-2 text-sm text-muted-foreground">Verify your email to start. Use the same login on each device.</p>
            <p className="mt-3 text-sm text-muted-foreground">Already have an account? <Link to={`/login${location.search}`} className="text-foreground underline underline-offset-4">Log in</Link></p>
          </> : <h1 className="mt-2 text-sm font-normal text-muted-foreground">Create your FYNX account. It is free and opens demo trading. Funded accounts are not on sale yet.</h1>}
        </div>

        {error && <p role="alert" className="text-sm text-destructive mb-4 text-center">{error}</p>}

        <form aria-busy={busy} onSubmit={handleSubmit} className="space-y-4">
          {!demo && nameField}
          <div>
            <label htmlFor="signup-email" className="text-xs font-medium text-muted-foreground block mb-1.5">Email</label>
            <input
              id="signup-email"
              name="email"
              disabled={busy}
              autoCapitalize="none"
              spellCheck={false}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-card border border-border rounded-md px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-foreground/30 transition-shadow max-sm:text-base"
              placeholder="trader@example.com"
              required
            />
          </div>
          <div>
            <label htmlFor="signup-password" className="text-xs font-medium text-muted-foreground block mb-1.5">Password</label>
            <div className="relative">
              <input
                id="signup-password"
                name="password"
                disabled={busy}
                aria-describedby="signup-password-hint"
                type={showPw ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-card border border-border rounded-md px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-foreground/30 transition-shadow pr-11 max-sm:text-base"
                placeholder="8+ characters, including a symbol"
                autoComplete="new-password"
                required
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
            <p id="signup-password-hint" className="mt-1 text-xs text-muted-foreground">Use at least 8 characters, including a symbol.</p>
          </div>
          {demo && <details><summary className="cursor-pointer text-xs text-muted-foreground">Add your name (optional)</summary><div className="mt-2">{nameField}</div></details>}
          <button
            type="submit"
            disabled={busy}
            className="w-full bg-primary text-primary-foreground py-2.5 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors"
          >
            {busy ? "Please wait…" : demo ? "Get my demo account" : "Create Account"}
          </button>
        </form>

        <div className="relative my-6">
          <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border" /></div>
          <div className="relative flex justify-center text-xs"><span className="bg-background px-2 text-muted-foreground">or</span></div>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            disabled={busy}
            onClick={handleGoogle}
            className="w-full flex items-center justify-center gap-2 border border-border bg-card rounded-md py-2.5 text-sm font-medium hover:bg-accent transition-colors"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
            Continue with Google
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleApple}
            className="w-full flex items-center justify-center gap-2 border border-border bg-card rounded-md py-2.5 text-sm font-medium hover:bg-accent transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-foreground"><path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/></svg>
            Continue with Apple
          </button>
        </div>

        <p hidden={demo} className="mt-6 text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link to={`/login${location.search}`} className="text-foreground hover:underline">Log in</Link>
        </p>
        <p className="mt-2 text-center">
          <Link to={demo ? "/trade" : "/"} className="text-xs text-muted-foreground hover:text-foreground transition-colors">← Back to {demo ? "FYNXnews Trade" : "home"}</Link>
        </p>
      </div>
    </main>
  );
}

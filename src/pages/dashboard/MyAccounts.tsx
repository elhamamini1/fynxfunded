import { preview } from "@/lib/challengePreview";
import { Link } from "react-router-dom";
import { Wallet, ArrowRight, Search } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { dataService } from "@/services/database";
import { useState, useEffect, useMemo } from "react";
import type { Challenge, TradingAccount } from "@/services/types";
import { publicAccountReference } from "@/lib/publicReferences";
import { STAGE_FILTERS, STAGE_LABEL, filterAccounts, stageCounts, stageOf, type StageFilter } from "@/lib/accountList";
import type { TradingGateway } from "@/engine/gateway";
import { useLiveAccounts } from "@/hooks/use-live-accounts";
import { LiveAccountLine, LiveAccountsSummary } from "@/components/LiveAccountsSummary";
import { MAX_LIVE_ACCOUNTS } from "@/lib/liveAccountList";

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

export default function MyAccounts({ gateway }: { gateway?: TradingGateway } = {}) {
  const { user } = useAuth();
  const userId = user?.userId;
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [accounts, setAccounts] = useState<TradingAccount[]>([]);
  const [loadedUser, setLoadedUser] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StageFilter>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let active = true; setChallenges([]); setAccounts([]); setLoadedUser(""); setError(""); setLoading(true);
    if (!userId) { setLoading(false); return; }
    dataService.getChallenges(userId).then(ch => { if (active) { setChallenges(ch); setLoadedUser(userId); } })
      .catch(() => { if (active) setError("Accounts could not be loaded. Please retry or contact support."); })
      .finally(() => { if (active) setLoading(false); });
    // Platform only (FYNX Trade link); the list still shows without it.
    Promise.resolve().then(() => dataService.getAccounts(userId)).then(rows => { if (active) setAccounts(rows ?? []); }).catch(() => { if (active) setAccounts([]); });
    return () => { active = false; };
  }, [userId]);
  const visible = useMemo(() => (loadedUser === user?.userId ? challenges : []), [loadedUser, user?.userId, challenges]);
  const counts = useMemo(() => stageCounts(visible), [visible]);
  const shown = useMemo(() => filterAccounts(visible, filter, search, c => publicAccountReference(c as Challenge)) as Challenge[], [visible, filter, search]);
  const fundedCapital = useMemo(() => visible.filter(c => c.status === "funded").reduce((sum, c) => sum + (Number(c.accountSize) || 0), 0), [visible]);
  const platformOf = (c: Challenge) => {
    const matches = accounts.filter(a => a.challengeId === c.challengeId && (!c.brokerAccountId || [a.accountId, a.login].includes(String(c.brokerAccountId))));
    return matches.length === 1 ? matches[0] : null;
  };
  // Live (evaluation, review, funded) FYNX Trade accounts in list order, read from the engine.
  const live = useMemo(() => filterAccounts(visible, "all").flatMap(c => { const a = platformOf(c as Challenge); return a?.platform === "FYNX Trade" && stageOf(c.status) !== "ended" ? [{ challenge: c as Challenge, accountId: a.accountId }] : []; }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, accounts]);
  const liveData = useLiveAccounts(live.map(x => x.accountId), gateway);
  const liveIds = new Set(live.slice(0, MAX_LIVE_ACCOUNTS).map(x => x.accountId));
  if (error) return <div className="premium-card"><p role="alert">{error}</p><Link to="/dashboard/support">Contact support</Link></div>;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-6 h-6 border-2 border-muted-foreground/30 border-t-foreground rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Accounts</h1>
          <p className="text-sm text-muted-foreground mt-1">View and manage your trading accounts.</p>
        </div>
        {visible.length > 0 && <Link to="/challenge-builder" className="inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:bg-secondary">{preview.label} <ArrowRight size={14} aria-hidden="true" /></Link>}
      </div>

      {visible.length > 0 ? (<>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="accounts-summary">
          {([["Accounts", String(counts.all)], ["Funded", String(counts.funded)], ["In evaluation", String(counts.evaluation)], ["Funded capital", fundedCapital ? usd(fundedCapital) : "—"]] as const).map(([k, v]) => <div key={k} className="premium-card !p-4"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-1 text-xl font-bold">{v}</dd></div>)}
        </dl>
        {live.length > 0 && <LiveAccountsSummary live={live} data={liveData} />}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show accounts">
            {STAGE_FILTERS.map(f => <button key={f.id} type="button" onClick={() => setFilter(f.id)} aria-pressed={filter === f.id} disabled={f.id !== "all" && counts[f.id] === 0}
              className={`rounded-full border px-3 py-1.5 text-xs transition disabled:opacity-40 ${filter === f.id ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}>
              {f.label} <span className="ml-1 opacity-60">{counts[f.id]}</span>
            </button>)}
          </div>
          <label className="relative block lg:w-72">
            <span className="sr-only">Search accounts</span>
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by reference, size or plan" className="w-full rounded-md border bg-background py-2 pl-8 pr-3 text-sm" />
          </label>
        </div>
        <p className="text-xs text-muted-foreground" role="status" data-testid="accounts-shown">{shown.length === visible.length ? `${visible.length} account${visible.length === 1 ? "" : "s"}` : `Showing ${shown.length} of ${visible.length} accounts`}</p>
        {shown.length === 0 ? <div className="premium-card py-10 text-center text-sm text-muted-foreground">No account matches this filter. <button type="button" className="underline" onClick={() => { setFilter("all"); setSearch(""); }}>Show all accounts</button></div> :
        <div className="grid gap-4">
          {shown.map((ch) => { const acc = platformOf(ch); const stage = stageOf(ch.status); const onFynxTrade = acc?.platform === "FYNX Trade"; return (
            <article key={ch.challengeId} data-testid="account-card" data-stage={stage} className="premium-card hover:border-foreground/25 transition-colors">
              <div className="flex items-start justify-between gap-3 mb-3">
                <div>
                  <h3 className="font-semibold"><Link to={`/dashboard/accounts/${ch.challengeId}`} className="hover:underline underline-offset-4">{ch.name}</Link></h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Account {publicAccountReference(ch)}</p>
                </div>
                <span className={`shrink-0 text-xs font-medium px-3 py-1 rounded-full ${stage === "ended" ? "bg-secondary/60 text-muted-foreground" : "bg-secondary text-foreground"}`}>
                  {!ch.brokerAccountId && ch.status === "active" ? "Account setup pending" : ch.status === "passed" ? STAGE_LABEL.review : ch.status.charAt(0).toUpperCase() + ch.status.slice(1)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                <div>
                  <p className="text-xs text-muted-foreground">Account Size</p>
                  <p className="font-medium">{usd(ch.accountSize)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Phase</p>
                  <p className="font-medium capitalize">{ch.phase.replace("-", " ")}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Broker Account</p>
                  <p className="font-medium text-muted-foreground">{ch.accountReference || ch.brokerAccountId || "Pending"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Platform</p>
                  <p className="font-medium text-muted-foreground">{acc?.platform || "—"}</p>
                </div>
              </div>
              {onFynxTrade && liveIds.has(acc!.accountId) && liveData.status?.connected && <LiveAccountLine entry={liveData.entries[acc!.accountId]} startingBalance={ch.accountSize} />}
              <div className="mt-4 flex flex-wrap items-center justify-end gap-x-4 gap-y-2 text-xs font-semibold">
                {stage === "evaluation" && <Link to="/dashboard/objectives" className="text-muted-foreground hover:text-foreground">Objectives</Link>}
                {stage === "funded" && <Link to="/dashboard/payouts" className="text-muted-foreground hover:text-foreground">Payouts</Link>}
                {onFynxTrade && stage !== "ended" && <Link to={`/trade/access?account=${encodeURIComponent(acc!.accountId)}`} className="text-muted-foreground hover:text-foreground">Open FYNX Trade</Link>}
                <Link to={`/dashboard/accounts/${ch.challengeId}`} className="group inline-flex items-center gap-2">Open account workspace <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" aria-hidden="true" /></Link>
              </div>
            </article>
          ); })}
        </div>}
      </>) : (
        <div className="premium-card text-center py-16">
          <Wallet size={40} className="mx-auto text-muted-foreground mb-4" />
          <h3 className="text-lg font-semibold mb-2">No accounts yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
            {preview.status} Preview a challenge or practice with demo money on <Link to="/trade" className="underline">FYNX Trade</Link>. Activated accounts appear here.
          </p>
          <Link
            to="/challenge-builder"
            className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            {preview.label} <ArrowRight size={14} />
          </Link>
        </div>
      )}
    </div>
  );
}

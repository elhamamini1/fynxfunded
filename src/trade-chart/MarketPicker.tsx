import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatPrice, priceDigits } from "./bars";
import { FeedError, loadCoinbase, loadHyperliquid, loadRates, rateOf, searchTokens } from "./feeds";
import { FOREX_MARKETS, marketFromId, searchMarkets, STARTER_MARKETS } from "./markets";
import { MARKET_GROUPS, type Market, type MarketGroup } from "./types";

/** The live lists are shared by every chart on the page and refreshed after a minute. */
let cache: { at: number; list: Market[] } | null = null;
async function liveMarkets(): Promise<Market[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.list;
  const [contracts, coins, rates] = await Promise.all([loadHyperliquid().catch(() => []), loadCoinbase().catch(() => []), loadRates().catch(() => null)]);
  const pairs = FOREX_MARKETS.map(m => { const p = rates?.pairs[m.code], price = p ? (p[0] + p[1]) / 2 : rates ? rateOf(m.code, rates) : null; return price ? { ...m, price } : m; });
  const list = [...contracts, ...coins.map(m => { const price = rates?.usd[m.code.split("-")[0]]; return price ? { ...m, price } : m; }), ...(rates ? pairs : [])];
  if (contracts.length || coins.length) cache = { at: Date.now(), list };
  return list;
}

const CLOSED = 60;

/** Search across every market the chart can show. */
export default function MarketPicker({ open, onOpenChange, onPick, recent, current }: { open: boolean; onOpenChange: (open: boolean) => void; onPick: (m: Market) => void; recent: string[]; current: string }) {
  const [query, setQuery] = useState(""), [group, setGroup] = useState<MarketGroup | "All">("All");
  const [live, setLive] = useState<Market[]>([]), [loading, setLoading] = useState(false), [failed, setFailed] = useState(false);
  const [tokens, setTokens] = useState<Market[]>([]), [tokenState, setTokenState] = useState<"idle" | "loading" | "done" | string>("idle");
  const [limit, setLimit] = useState(CLOSED), list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    let active = true; setLoading(true); setFailed(false);
    liveMarkets().then(l => { if (active) { setLive(l); setFailed(!l.length); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open]);
  useEffect(() => { setLimit(CLOSED); list.current?.scrollTo?.({ top: 0 }); }, [query, group]);

  // Tokens are searched at the source, a moment after typing stops.
  const wantTokens = open && (group === "Tokens" || (group === "All" && query.trim().length >= 3));
  useEffect(() => {
    if (!wantTokens) { setTokens([]); setTokenState("idle"); return; }
    let active = true; setTokenState("loading");
    const t = setTimeout(() => {
      searchTokens(query).then(r => { if (active) { setTokens(r); setTokenState("done"); } }).catch(e => { if (active) { setTokens([]); setTokenState(e instanceof FeedError ? e.message : "Token search did not answer."); } });
    }, 450);
    return () => { active = false; clearTimeout(t); };
  }, [wantTokens, query]);

  const all = useMemo(() => {
    const seen = new Set<string>(), out: Market[] = [];
    for (const m of [...live.filter(l => l.id.startsWith("FX:")), ...FOREX_MARKETS, ...live, ...(live.length ? [] : STARTER_MARKETS)]) if (!seen.has(m.id)) { seen.add(m.id); out.push(m); }
    return out;
  }, [live]);
  const rows = useMemo(() => {
    if (group === "Tokens") return tokens;
    const found = searchMarkets(all, query, group);
    if (group === "All" && !query.trim()) {
      // Opening list: what the trader looked at last, then the busiest markets of every kind.
      const byId = new Map(all.map(m => [m.id, m])), last = recent.map(id => byId.get(id) ?? marketFromId(id)).filter((m): m is Market => !!m);
      const top = (["Crypto", "Stocks", "Indices", "Commodities", "Forex"] as const).flatMap(g => searchMarkets(all, "", g).slice(0, 5)), ids = new Set(last.map(m => m.id));
      return [...last, ...top.filter(m => !ids.has(m.id))];
    }
    return group === "All" ? [...found, ...tokens] : found;
  }, [all, tokens, group, query, recent]);

  const pick = (m: Market) => { onPick(m); onOpenChange(false); setQuery(""); };
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="fynx-terminal flex h-[86dvh] max-w-2xl flex-col gap-0 overflow-hidden p-0 sm:h-[640px]">
      <DialogTitle className="px-4 pt-4 text-base">Find a market</DialogTitle>
      <DialogDescription className="px-4 pt-0.5 text-xs">Forex, stocks, indices, commodities, crypto and on-chain tokens</DialogDescription>
      <div className="relative m-4 mb-3">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input autoFocus value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && rows[0]) pick(rows[0]); }} aria-label="Search markets" placeholder="Apple, gold, BTC, yen, or a token address" autoComplete="off" autoCapitalize="none" spellCheck={false} className="w-full rounded-lg border bg-background py-3 pl-9 pr-3 text-base outline-none focus:ring-2 focus:ring-ring sm:text-sm" />
      </div>
      <div className="flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none]" role="group" aria-label="Market type">
        {(["All", ...MARKET_GROUPS] as const).map(g => <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)} className={`shrink-0 rounded-md px-3 py-2 text-xs font-medium ${group === g ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground"}`}>{g}</button>)}
      </div>
      <ul ref={list} className="min-h-0 flex-1 overflow-y-auto border-t" aria-label="Markets">
        {rows.slice(0, limit).map(m => <li key={m.id}>
          <button type="button" onClick={() => pick(m)} aria-current={m.id === current ? "true" : undefined} className={`flex w-full items-center gap-3 border-b px-4 py-3 text-left hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none ${m.id === current ? "bg-secondary" : ""}`}>
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{m.symbol}</span><span className="block truncate text-xs text-muted-foreground">{m.name}</span></span>
            <span className="shrink-0 text-right">{m.price ? <><span className="block text-sm tabular-nums">{formatPrice(m.price, m.digits ?? priceDigits(m.price))}</span>{m.change !== undefined && <span className={`block text-xs tabular-nums ${m.change >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{m.change >= 0 ? "+" : ""}{m.change.toFixed(2)}%</span>}</> : <span className="text-xs text-muted-foreground">{m.closeOnly ? "Daily" : m.provider === "coinbase" ? "Spot" : m.group}</span>}</span>
          </button>
        </li>)}
        {rows.length > limit && <li><button type="button" className="w-full px-4 py-4 text-sm font-medium underline" onClick={() => setLimit(n => n + 120)}>Show more ({rows.length - limit})</button></li>}
        {(loading || tokenState === "loading") && <li role="status" className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground"><Loader2 size={15} className="animate-spin" aria-hidden="true" />Loading markets</li>}
        {!loading && tokenState !== "loading" && !rows.length && <li className="px-4 py-8 text-center text-sm text-muted-foreground">{group === "Tokens" && !["idle", "done"].includes(tokenState) ? tokenState : `No market matches “${query}”. Try a company name, a ticker or a coin.`}</li>}
        {failed && !loading && <li className="px-4 py-4 text-xs text-muted-foreground">The live stock and crypto lists did not load, so only common markets are shown. Close and open this list to try again.</li>}
      </ul>
    </DialogContent>
  </Dialog>;
}

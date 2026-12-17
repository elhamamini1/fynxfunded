import { useMemo, useState, type ReactNode } from "react";
import { useTradingData } from "@/hooks/use-trading-data";
import { Search, Download, ListX, Radio, ShieldCheck, ArrowUpDown, ArrowUp, ArrowDown, X, ChevronRight } from "lucide-react";
import TradeDetailSheet from "@/components/TradeDetailSheet";
import { signedCommission } from "@/lib/tradeDetail";
import { formatTradeTime, readTimeZoneMode, saveTimeZoneMode, timeZoneLabel, type TimeZoneMode } from "@/lib/tradeTiming";
import TimeZoneToggle from "@/components/analytics/TimeZoneToggle";
import GlossaryTip from "@/components/GlossaryTip";
import { DEFAULT_SORT, EMPTY_FILTERS, PHONE_SORTS, filterTrades, hasActiveFilters, nextSort, phoneSortId, sortTrades, summarizeTrades, type JournalFilters, type JournalSort, type SortKey } from "@/lib/tradeJournal";
import { useIsMobile } from "@/hooks/use-mobile";
import type { Trade } from "@/lib/tradingData";
import AccountPicker, { useChosenAccount } from "@/components/AccountPicker";
import { publicAccountReference } from "@/lib/publicReferences";

const formatR = (r: number) => `${r > 0 ? "+" : r < 0 ? "-" : ""}${Math.abs(r).toFixed(2)}R`;
const signedUsd = (n: number) => `${n >= 0 ? "+" : "-"}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Glossary entry behind column headers and summary labels ("?" button beside them). */
const COLUMN_TERMS: Record<string, string> = { Lots: "lot", Pips: "pip", "Risk %": "risk-per-trade", "R:R": "risk-reward", Session: "sessions", "Win rate": "win-rate", Volume: "lot" };
/** One closed trade as a card: used on phones instead of the 13-column table. */
function TradeCard({ t, zone, onOpen }: { t: Trade; zone: TimeZoneMode; onOpen: () => void }) {
  const detail = (label: string, value: ReactNode, term?: string) => (
    <div className="min-w-0"><dt className="flex items-center gap-0.5 text-[11px] text-muted-foreground">{label}{term && <GlossaryTip term={term} />}</dt><dd className="mt-0.5 truncate text-sm tabular-nums">{value}</dd></div>
  );
  return (
    <li className="premium-card !p-4" data-testid="trade-card" aria-label={`${t.type} ${t.symbol}, ${t.result}, ${signedUsd(t.pnl)}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-semibold"><span>{t.symbol}</span><span className={`rounded px-2 py-0.5 text-xs font-medium bg-secondary ${t.type === "Sell" ? "text-muted-foreground" : ""}`}>{t.type}</span></p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{t.id}{t.platform ? ` · ${t.platform}` : ""}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className={`text-lg font-bold tabular-nums ${t.pnl >= 0 ? "" : "text-muted-foreground"}`}>{signedUsd(t.pnl)}</p>
          <p className="text-xs text-muted-foreground tabular-nums">{t.pips >= 0 ? "+" : ""}{t.pips} pips{t.rMultiple != null ? ` · ${formatR(t.rMultiple)}` : ""}</p>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-border pt-3">
        {detail("Opened", <time dateTime={t.openTime || undefined}>{formatTradeTime(t.openTime, zone)}</time>)}
        {detail("Closed", <time dateTime={t.closeTime || undefined}>{formatTradeTime(t.closeTime, zone)}</time>)}
        {detail("Volume", `${t.lots} lots`, "lot")}
        {detail("Duration", t.duration || "—")}
        {detail("Risk", t.riskPercent === null ? "Not recorded" : `${t.riskPercent.toFixed(1)}%`, "risk-per-trade")}
        {detail("R:R", t.rr === null ? "Not recorded" : t.rr.toFixed(1), "risk-reward")}
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className={`rounded px-2 py-0.5 font-medium bg-secondary ${t.result === "Win" ? "" : "text-muted-foreground"}`}>{t.result}</span>
        {t.closedBy && <span className="text-muted-foreground">{t.closedBy}</span>}
        <span className="ml-auto text-muted-foreground">{t.session} session</span>
      </div>
      <button type="button" onClick={onOpen} className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-md border border-border py-2 text-sm font-medium hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Trade details<ChevronRight size={14} aria-hidden="true" /></button>
    </li>
  );
}

/** Cards shown at a time on phones; "Show more" adds the next batch. */
const PHONE_PAGE = 20;
const selectClass = "bg-card border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-foreground/30";

export default function Trades() {
  // Which account's journal to show: `?account=<challenge id>` (shortcuts link here with it), else the main account.
  const account = useChosenAccount();
  const data = useTradingData(account.chosen); const { hasTrades, trades } = data;
  const phone = useIsMobile();
  const [phoneLimit, setPhoneLimit] = useState(PHONE_PAGE);
  const [filters, setFilters] = useState<JournalFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<JournalSort>(DEFAULT_SORT);
  const [zone, setZoneState] = useState<TimeZoneMode>(readTimeZoneMode);
  const [openId, setOpenId] = useState<string | null>(null);
  const openTrade = openId ? trades.find(t => t.id === openId) ?? null : null;
  const setZone = (m: TimeZoneMode) => { setZoneState(m); saveTimeZoneMode(m); };
  // Switching account starts a clean view: filters, the open trade and the phone page belong to the previous journal.
  const chooseAccount = (id: string) => { account.choose(id); setFilters(EMPTY_FILTERS); setOpenId(null); setPhoneLimit(PHONE_PAGE); };
  const chosenChallenge = data.challengeId ? account.challenges.find(c => c.challengeId === data.challengeId) : undefined;
  const fileTag = (chosenChallenge ? publicAccountReference(chosenChallenge) : "").replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  const setFilter = <K extends keyof JournalFilters>(key: K, value: JournalFilters[K]) => { setFilters(f => ({ ...f, [key]: value })); setPhoneLimit(PHONE_PAGE); };

  const filtering = hasActiveFilters(filters);
  const filtered = useMemo(() => sortTrades(filterTrades(trades, filters), sort), [trades, filters, sort]);
  const summary = useMemo(() => summarizeTrades(filtered), [filtered]);
  const exportCsv=()=>{if(!filtered.length)return;const rows=[["Trade ID","Symbol","Side","Open (UTC)","Close (UTC)","Lots","Entry price","Exit price","Stop loss at entry","Take profit at entry","Stop loss at close","Take profit at close","Gross P/L","Commission","Swap","P/L","Pips","Risk %","R:R","Result (R)","Session","Result","Closed by","Platform"],...filtered.map(t=>[t.id,t.symbol,t.type,t.openTime,t.closeTime,t.lots,t.details?.entryPrice??"",t.details?.exitPrice??"",t.details?.stopLossAtEntry??"",t.details?.takeProfitAtEntry??"",t.details?.stopLossAtClose??"",t.details?.takeProfitAtClose??"",t.details?.grossProfit??"",signedCommission(t)??"",t.details?.swap??"",t.pnl,t.pips,t.riskPercent??"",t.rr??"",t.rMultiple??"",t.session,t.result,t.closedBy??"",t.platform??""])];const blob=new Blob([rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n")],{type:"text/csv"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`fynx-trades${fileTag?`-${fileTag}`:""}${filtering?"-filtered":""}.csv`;a.click();URL.revokeObjectURL(a.href)};

  const sortHeader = (k: SortKey, label: string, align: "left" | "right" = "left") => {
    const active = sort.key === k;
    const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <th key={k} scope="col" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={`py-3 px-2 font-medium text-muted-foreground text-xs ${align === "right" ? "text-right" : "text-left"}`}>
        <button type="button" onClick={() => setSort(s => nextSort(s, k))} className={`inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "text-foreground" : ""}`}>
          {label}<Icon size={12} aria-hidden="true" />
        </button>
        {COLUMN_TERMS[label] && <GlossaryTip term={COLUMN_TERMS[label]} className="ml-0.5" />}
      </th>
    );
  };
  const th = (label: string, align: "left" | "right" | "center" = "left") => <th scope="col" className={`py-3 px-2 font-medium text-muted-foreground text-xs text-${align}`}>{label}{COLUMN_TERMS[label] && <GlossaryTip term={COLUMN_TERMS[label]} className="ml-0.5" />}</th>;

  if (data.loading || data.error) return <div className="space-y-4"><h1 className="text-2xl font-bold">Trades</h1><p role={data.error ? "alert" : "status"}>{data.error || "Loading account records…"}</p></div>;
  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Trades</h1>
          <p className="text-sm text-muted-foreground mt-1">Recorded closed trades · {data.accountName}</p>
          <p className="mt-1 text-xs text-muted-foreground">Open and close times shown in {timeZoneLabel(zone)}{zone === "local" ? " (your device's time zone)" : ""}. The daily loss limit resets at 22:00 UTC.</p>
        </div>
        <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
          <AccountPicker value={data.challengeId} choices={account.choices} onChoose={chooseAccount} testId="trades-account" />
          <TimeZoneToggle mode={zone} onChange={setZone} />
        </div>
      </div>

      {data.loading && <p role="status">Loading trading records…</p>}{data.error && <p role="alert">{data.error}</p>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[["Trades",filtering?`${summary.count} of ${trades.length}`:summary.count],["Net P/L",signedUsd(summary.netPnl)],["Win rate",`${summary.winRate.toFixed(1)}%`],["Volume",`${summary.volume.toFixed(2)} lots`]].map(([k,v])=><div className="premium-card" key={k}><p className="flex items-center gap-1 text-xs text-muted-foreground">{k}{COLUMN_TERMS[String(k)]&&<GlossaryTip term={COLUMN_TERMS[String(k)]}/>}{filtering&&<span>· filtered</span>}</p><p className="mt-2 text-xl font-bold tabular-nums sm:text-2xl">{v}</p></div>)}</div>
      {summary.count>0&&<div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="journal-breakdown">{[["Wins / losses / breakeven",`${summary.wins} / ${summary.losses} / ${summary.breakeven}`],["Average win",summary.wins?signedUsd(summary.averageWin):"—"],["Average loss",summary.losses?signedUsd(summary.averageLoss):"—"],["Largest win / loss",`${summary.wins?signedUsd(summary.largestWin):"—"} / ${summary.losses?signedUsd(summary.largestLoss):"—"}`]].map(([k,v])=><div className="rounded-lg bg-secondary/50 px-4 py-3" key={k}><p className="text-xs text-muted-foreground">{k}</p><p className="mt-1 text-sm font-semibold tabular-nums">{v}</p></div>)}</div>}
      <div className="premium-card flex flex-wrap items-center gap-3"><Radio size={17}/><div className="mr-auto"><p className="text-sm font-semibold">{data.brokerConnected?"Broker feed connected":"Live broker feed unverified"}</p><p className="text-xs text-muted-foreground">Closed trades appear here automatically after the broker writes verified records.</p></div><span className="rounded-full bg-secondary px-3 py-1 text-xs">{data.brokerConnected?"Listening live":"Recorded data"}</span></div>
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative max-w-xs">
              <Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                aria-label="Filter by symbol"
                placeholder="Filter by symbol..."
                value={filters.symbol}
                onChange={(e) => setFilter("symbol", e.target.value)}
                className="w-full bg-card border border-border rounded-md pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-foreground/30 transition-shadow"
              />
            </div>
            <select aria-label="Filter by result" value={filters.result} onChange={(e) => setFilter("result", e.target.value as JournalFilters["result"])} className={selectClass}>
              <option value="">All results</option>
              <option value="Win">Wins</option>
              <option value="Loss">Losses</option>
              <option value="Breakeven">Breakeven</option>
            </select>
            <select aria-label="Filter by side" value={filters.side} onChange={(e) => setFilter("side", e.target.value as JournalFilters["side"])} className={selectClass}>
              <option value="">Buys and sells</option>
              <option value="Buy">Buys</option>
              <option value="Sell">Sells</option>
            </select>
            <select aria-label="Filter by session" value={filters.session} onChange={(e) => setFilter("session", e.target.value as JournalFilters["session"])} className={selectClass}>
              <option value="">All sessions</option>
              <option value="Asia">Asia</option>
              <option value="London">London</option>
              <option value="New York">New York</option>
            </select>
            <select aria-label="Filter by period" value={filters.period} onChange={(e) => setFilter("period", e.target.value as JournalFilters["period"])} className={selectClass}>
              <option value="">All time</option>
              <option value="7D">Last 7 days</option>
              <option value="30D">Last 30 days</option>
            </select>
            {phone && <select aria-label="Sort trades" value={phoneSortId(sort)} onChange={(e) => { const o = PHONE_SORTS.find(x => x.id === e.target.value); if (o) setSort(o.sort); }} className={selectClass}>
              {!phoneSortId(sort) && <option value="">Custom order</option>}
              {PHONE_SORTS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>}
            {filtering && <button type="button" onClick={() => setFilters(EMPTY_FILTERS)} className="inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground"><X size={14} aria-hidden="true" />Clear filters</button>}
            <button disabled={!filtered.length} onClick={exportCsv} className="ml-auto inline-flex items-center gap-2 bg-secondary text-foreground px-4 py-2 rounded-md text-sm font-medium hover:bg-secondary/80 transition-colors disabled:opacity-40">
              <Download size={14} />
              {filtering ? "Export filtered CSV" : "Export CSV"}
            </button>
          </div>

          {/* Phones: one card per trade. Larger screens: the sortable table. */}
          {phone && filtered.length > 0 && <div className="space-y-3">
            <ul className="space-y-3" aria-label="Closed trades">{filtered.slice(0, phoneLimit).map(t => <TradeCard key={t.id} t={t} zone={zone} onOpen={() => setOpenId(t.id)} />)}</ul>
            <p className="text-center text-xs text-muted-foreground" role="status">Showing {Math.min(phoneLimit, filtered.length)} of {filtered.length} trades</p>
            {filtered.length > phoneLimit && <button type="button" onClick={() => setPhoneLimit(n => n + PHONE_PAGE)} className="w-full rounded-md border border-border py-2.5 text-sm font-medium hover:bg-secondary">Show {Math.min(PHONE_PAGE, filtered.length - phoneLimit)} more</button>}
          </div>}
          {(!phone || filtered.length === 0) && <div className="premium-card overflow-x-auto">
            {!phone && <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  {th("Trade ID")}
                  {sortHeader("symbol", "Symbol")}
                  {th("Type")}
                  {th(`Open (${timeZoneLabel(zone)})`)}
                  {sortHeader("closeTime", `Close (${timeZoneLabel(zone)})`)}
                  {sortHeader("lots", "Lots", "right")}
                  {sortHeader("pips", "Pips", "right")}
                  {sortHeader("pnl", "P/L", "right")}
                  {th("Duration", "center")}
                  {sortHeader("riskPercent", "Risk %", "right")}
                  {sortHeader("rr", "R:R", "right")}
                  {th("Session", "center")}
                  {th("Result", "center")}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((t) => (
                  <tr key={t.id} onClick={() => setOpenId(t.id)} className="cursor-pointer hover:bg-secondary/50 transition-colors" data-testid="trade-row">
                    <td className="py-3 px-2 text-xs text-muted-foreground font-mono"><button type="button" onClick={e => { e.stopPropagation(); setOpenId(t.id); }} aria-label={`Trade details: ${t.type} ${t.symbol}, ${signedUsd(t.pnl)}`} className="rounded text-left underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t.id}</button>{t.platform && <span className="mt-0.5 block font-sans text-[10px] uppercase tracking-wide">{t.platform}</span>}</td>
                    <td className="py-3 px-2 font-medium">{t.symbol}</td>
                    <td className="py-3 px-2">
                      <span className={`text-xs px-2 py-0.5 rounded font-medium ${t.type === "Buy" ? "bg-secondary" : "bg-secondary text-muted-foreground"}`}>
                        {t.type}
                      </span>
                    </td>
                    <td className="py-3 px-2 text-muted-foreground text-xs whitespace-nowrap"><time dateTime={t.openTime || undefined}>{formatTradeTime(t.openTime, zone)}</time></td>
                    <td className="py-3 px-2 text-muted-foreground text-xs whitespace-nowrap"><time dateTime={t.closeTime || undefined}>{formatTradeTime(t.closeTime, zone)}</time></td>
                    <td className="py-3 px-2 text-right">{t.lots}</td>
                    <td className={`py-3 px-2 text-right ${t.pips >= 0 ? "" : "text-muted-foreground"}`}>{t.pips >= 0 ? "+" : ""}{t.pips}</td>
                    <td className={`py-3 px-2 text-right font-medium ${t.pnl >= 0 ? "" : "text-muted-foreground"}`}>
                      {signedUsd(t.pnl)}
                    </td>
                    <td className="py-3 px-2 text-center text-xs text-muted-foreground">{t.duration}</td>
                    <td className="py-3 px-2 text-right text-xs">{t.riskPercent === null ? <span className="text-muted-foreground" title="Not recorded for this trade">—</span> : `${t.riskPercent.toFixed(1)}%`}</td>
                    <td className="py-3 px-2 text-right text-xs">{t.rr === null ? <span className="text-muted-foreground" title="Not recorded for this trade">—</span> : t.rr.toFixed(1)}{t.rMultiple != null && <span className="mt-0.5 block whitespace-nowrap text-[10px] text-muted-foreground">result {formatR(t.rMultiple)}</span>}</td>
                    <td className="py-3 px-2 text-center text-xs text-muted-foreground">{t.session}</td>
                    <td className="py-3 px-2 text-center">
                      <span className={`text-xs px-2 py-0.5 rounded font-medium ${t.result === "Win" ? "bg-secondary" : "bg-secondary text-muted-foreground"}`}>
                        {t.result}
                      </span>
                      {t.closedBy && <span className="mt-1 block whitespace-nowrap text-[10px] text-muted-foreground">{t.closedBy}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>}
            {filtered.length === 0 && (
              <div className="py-14 text-center"><ListX className="mx-auto text-muted-foreground"/><p className="mt-3 text-sm font-semibold">{hasTrades?"No trades match these filters":"No closed trades yet"}</p>{hasTrades&&filtering&&<button type="button" onClick={()=>setFilters(EMPTY_FILTERS)} className="mt-3 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-secondary">Clear filters</button>}<p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">The journal is ready. It will show ticket, instrument, side, timestamps, volume, P/L, pips, risk, R:R and market session from the connected broker.</p></div>
            )}
          </div>}
      {filtered.length > 0 && <p className="text-xs text-muted-foreground">{phone ? "Tap \"Trade details\"" : "Click a trade"} to see its entry and exit prices, stop loss and take profit, commission and swap.</p>}
      <TradeDetailSheet trade={openTrade} zone={zone} phone={phone} onClose={() => setOpenId(null)} />
      {!hasTrades&&<div className="grid gap-4 md:grid-cols-3">{[[ShieldCheck,"Verified records","Only server-side broker imports can create official trade records."],[Radio,"Automatic sync","New closed trades update this page and analytics in real time."],[Download,"Portable journal","Export the filtered journal to CSV whenever records are available."]].map(([Icon,t,d]:any)=><div className="premium-card" key={t}><Icon size={19}/><p className="mt-3 font-semibold">{t}</p><p className="mt-1 text-xs text-muted-foreground">{d}</p></div>)}</div>}
    </div>
  );
}

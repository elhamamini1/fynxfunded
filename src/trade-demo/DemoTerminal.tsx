import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTheme } from "next-themes";
import { BarChart3, BookOpen, Columns2, Grid2x2, Layers, LineChart, ListOrdered, Newspaper, PanelBottomClose, ShieldAlert, SlidersHorizontal, Square, User } from "lucide-react";
import EcosystemSwitch from "@/components/EcosystemSwitch";
import ThemeToggle from "@/components/ThemeToggle";
import TradeMark from "@/components/TradeMark";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import type { EngineEvent, PendingOrder, Position, Side } from "@/engine/types";
import { cn } from "@/lib/utils";
import { formatPrice, priceDigits } from "@/trade-chart/bars";
import FynxChart from "@/trade-chart/FynxChart";
import LiveGate, { readChartConsent, saveChartConsent } from "@/trade-chart/LiveGate";
import MarketPicker from "@/trade-chart/MarketPicker";
import { marketFromId, rememberToken } from "@/trade-chart/markets";
import { readPrefs, savePrefs } from "@/trade-chart/prefs";
import type { Market } from "@/trade-chart/types";
import { useTradeColors } from "@/trade-chart/useTradeColors";
import AccountPanel from "./AccountPanel";
import { DemoDesk, MAX_PRICE_AGE_MS, type DeskView } from "./desk";
import DemoTicket from "./DemoTicket";
import DepthPanel from "./DepthPanel";
import { needsBreak } from "./insights";
import { emptyLearning } from "./learning";
import LearnPanel from "./LearnPanel";
import SetupWizard from "./SetupWizard";
import SideChart, { accountLines, readSplit, saveSplit, tradeMarks, type Split } from "./SideChart";
import { FYNX_NEWS } from "@/lib/ecosystem";
import PortfolioDialog from "./PortfolioDialog";
import { profileCopy, writeDevice } from "./storage";
import { errorText, money, reasonText, signed, tone } from "./format";
import HistoryPanel from "./HistoryPanel";
import MarketsPanel from "./MarketsPanel";
import NewsPanel from "./NewsPanel";
import { roundTo, startLots, STYLES, symbolOf, type DemoPlan } from "./specs";
import { parseAmount, resultAt } from "./ticket";
import { toast } from "./notify";

type Tab = "markets" | "chart" | "trade" | "history" | "news" | "account";
/** A new account opens its first chart on the bars that fit the chosen style. */
const openOn = (p: DemoPlan) => { const s = STYLES.find(x => x.id === p.style); if (s) savePrefs({ ...readPrefs(), timeframe: s.timeframe }); };
/** Phone menu. History lives inside Trades. */
const TABS = [["markets", "Markets", ListOrdered], ["chart", "Chart", LineChart], ["trade", "Trades", BarChart3], ["learn", "Learn", BookOpen], ["news", "News", Newspaper], ["account", "Account", User]] as const;
const FIRST_MARKET = "HL:BTC";

/** /trade/demo: practice trading on every market with demo money. Needs a FYNX login, nothing else. */
export default function DemoTerminal() {
  const { user } = useAuth(), uid = user?.userId, [live, setLive] = useState(readChartConsent);
  if (!live) return <div className="fynx-terminal flex min-h-[100dvh] flex-col bg-background text-foreground"><TopBar /><main className="relative min-h-[26rem] flex-1"><h1 className="sr-only">FYNXnews Trade</h1><LiveGate onAllow={() => { saveChartConsent(true); setLive(true); }} /></main></div>;
  return uid ? <Terminal key={uid} uid={uid} /> : null;
}

function useDesk(uid: string): { desk: DemoDesk | null; view: DeskView | null } {
  const [desk, setDesk] = useState<DemoDesk | null>(null), [view, setView] = useState<DeskView | null>(null);
  useEffect(() => { const d = new DemoDesk(uid); setDesk(d); setView(d.view); const off = d.subscribe(() => setView(d.view)); void d.start(); return () => { off(); d.stop(); }; }, [uid]);
  return { desk, view };
}

function Terminal({ uid }: { uid: string }) {
  const { desk, view } = useDesk(uid), { resolvedTheme } = useTheme(), dark = resolvedTheme !== "light";
  useTradeColors(dark);
  const [learning, setLearning] = useState(false), [low, setLow] = useState(false), [depth, setDepth] = useState(false), [panel, setPanel] = useState<"order" | "depth">("order"), [preset, setPreset] = useState<{ price: number; n: number } | null>(null), [split, setSplitState] = useState<Split>(readSplit);
  const setSplit = (v: Split) => { setSplitState(v); saveSplit(v); };
  const [params, setParams] = useSearchParams(), [tab, setTab] = useState<Tab>("chart"), [picked, setPicked] = useState<Market | null>(null);
  const [portfolio, setPortfolio] = useState(() => params.get("panel") === "portfolio");
  const dismissPortfolio = () => {
    setPortfolio(false);
    if (params.has("panel")) setParams({ m: market.id }, { replace: true });
  };
  const [lots, setLots] = useState(""), [ticket, setTicket] = useState(false), [editing, setEditing] = useState<string | null>(null), [restart, setRestart] = useState(false), [finding, setFinding] = useState(false);
  const id = params.get("m"), market = (picked?.id === id ? picked : marketFromId(id)) ?? marketFromId(FIRST_MARKET)!;
  const choose = useCallback((m: Market, to?: Tab) => { rememberToken(m); setPicked(m); setLots(""); setParams({ m: m.id }, { replace: true }); if (to) setTab(to); }, [setParams]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the id decides whether this is another market
  useEffect(() => { desk?.focus(market); }, [desk, market.id]);

  // Things the engine does by itself are said out loud.
  useEffect(() => {
    if (!desk) return;
    const offAlerts = desk.onAlert((a, m) => toast(`${m.symbol} reached ${formatPrice(a.price, m.digits ?? priceDigits(a.price))}`, { description: "Your price alert", duration: 15_000 }));
    const offEvents = desk.onEvents((events, away) => {
      const name = (s: string) => desk.marketOf(s)?.symbol ?? s, first = away ? "While you were away: " : "";
      for (const e of events as EngineEvent[]) {
        if (e.type === "position_closed" && e.deal.reason !== "manual") toast(`${first}${name(e.deal.symbol)} closed, ${reasonText(e.deal.reason).toLowerCase()}`, { description: signed(e.deal.netProfit) });
        else if (e.type === "order_triggered") toast(`${first}your waiting order was filled`);
        else if (e.type === "account_breached") toast.error(`${first}a loss limit was reached. Every trade is closed.`);
        else if (e.type === "target_reached") toast.success("Target reached. See Account for the rest of the rules.");
      }
      if (events.some(e => e.type === "position_closed") && needsBreak(desk.view.save?.state.history ?? [], Date.now())) toast("Three losses in a row", { description: "A good moment to step away for ten minutes, then look at them in your journal.", duration: 20_000 });
    });
    return () => { offAlerts(); offEvents(); };
  }, [desk]);

  const state = view?.snapshot?.state ?? view?.save?.state ?? null, metrics = view?.snapshot?.metrics ?? null, quotes = view?.snapshot?.quotes;
  const alerts = view?.save?.alerts, symbol = symbolOf(market), quote = desk?.quote(market) ?? null;
  const profitOf = useCallback((p: Position): number | null => { const q = quotes?.[p.symbol], d = desk?.view.save?.markets[p.symbol]; if (!q || !d || Date.now() - q.time >= MAX_PRICE_AGE_MS) return null; const usd = desk!.usd(p.symbol.slice(-3)); return usd === null ? null : roundTo((((p.side === "buy" ? q.bid : q.ask) - p.entryPrice) * (p.side === "buy" ? 1 : -1)) * d.contractSize * p.lots * usd, 2); }, [quotes, desk]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the id decides whether this is another market
  const lines = useMemo(() => accountLines(state, alerts, market, profitOf), [state, profitOf, alerts, market.id]), marks = useMemo(() => tradeMarks(state, market), [state?.positions, state?.history, market.id]);
  const moveLine = async (line: string, price: number) => {
    const [target, part] = line.split("|"); if (!desk) return false;
    try { if (part === "alert") { if (!desk.moveAlert(target, price)) return false; } else if (part === "order") await desk.modifyOrder(target, { price }); else await desk.modify(target, part === "sl" ? { stopLoss: price } : { takeProfit: price }); toast(`${part === "sl" ? "Stop" : part === "tp" ? "Target" : part === "alert" ? "Alert" : "Order"} moved to ${price.toLocaleString("en-US", { maximumFractionDigits: 10 })}`); return true; }
    catch (e) { toast.error(errorText(e)); return false; }
  };
  const [sending, setSending] = useState(false);
  const usd = quote && desk ? desk.usd(quote.spec.quote) : null, chartLots = lots || (quote && usd && metrics ? String(startLots(quote.spec, quote.quote.ask, usd, metrics.balance)) : "");
  const quick = async (side: Side) => {
    const n = parseAmount(chartLots); if (!desk || !n || sending) return;
    setSending(true);
    try { const s = await desk.place(market, { side, type: "market", lots: n }), p = s.state.positions[s.state.positions.length - 1]; toast.success(`${side === "buy" ? "Bought" : "Sold"} ${n} ${market.symbol} at ${formatPrice(p.entryPrice, quote?.demo.digits ?? 2)}`); }
    catch (e) { toast.error(errorText(e)); } finally { setSending(false); }
  };

  if (!desk || !view || view.phase === "loading") return <div className="fynx-terminal grid min-h-[100dvh] place-items-center bg-background text-sm text-muted-foreground" role="status">Opening your demo account</div>;
  if (view.phase === "unavailable" || view.phase === "conflict") return <SyncRecovery uid={uid} view={view} />;
  if (view.phase === "setup" || !view.save || !state) return <div className="fynx-terminal min-h-[100dvh] bg-background text-foreground"><TopBar /><main className="mx-auto max-w-2xl px-5 py-8 sm:py-14"><h1 className="sr-only">Open a demo account</h1><SetupWizard onStart={p => { openOn(p); void desk.begin(p); }} /></main></div>;

  const incomplete = !!(metrics?.unpriced?.length || metrics?.marginUnpriced?.length || state.positions.some(p => profitOf(p) === null));
  const open = state.positions.length, ended = state.status !== "active", show = (t: Tab) => cn(tab === t ? "flex" : "hidden", "min-h-0 min-w-0 flex-col bg-card lg:flex");
  const here = (t: Tab) => tab === t || (t === "trade" && tab === "history");
  const edit = state.positions.find(p => p.id === editing) ?? null;
  const ticketBox = <DemoTicket key={market.id} desk={desk} market={market} balance={state.balance} freeMargin={metrics?.freeMargin ?? state.balance} disabled={ended || incomplete} lots={lots} setLots={setLots} risk={view.save.plan.risk} preset={preset} onDone={() => { setTicket(false); setPreset(null); }} />;
  const pickPrice = (price: number) => { setPreset(p => ({ price, n: (p?.n ?? 0) + 1 })); setPanel("order"); if (!window.matchMedia?.("(min-width: 1024px)").matches) { setDepth(false); setTicket(true); } };
  const side: Tab = tab === "history" || tab === "account" || tab === "news" ? tab : "trade", wide = typeof window !== "undefined" && !!window.matchMedia?.("(min-width: 1024px)").matches;

  return <div className="fynx-terminal flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground antialiased">
    <TopBar demo onPortfolio={() => setPortfolio(true)} onLearn={() => setLearning(true)} />
    {portfolio && <PortfolioDialog desk={desk} view={view} market={market} profitOf={profitOf}
      onDismiss={dismissPortfolio}
      onMarket={m => { setPortfolio(false); choose(m, "chart"); }}
      onHistory={() => { dismissPortfolio(); setTab("history"); }} />}
    {(view.sync === "offline" || view.sync === "unsaved") && <div role="status" className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1 text-xs">
      <span>{view.sync === "offline" ? "Sync unavailable. Changes stay on this device." : "Could not save your changes."}</span>
      <button type="button" onClick={() => view.save?.pendingFrom ? desk.retrySync() : window.location.reload()} className="px-2 py-2 font-medium underline">Retry</button>
    </div>}
    {incomplete && <p role="status" className="border-b px-3 py-1 text-xs text-muted-foreground">Waiting for fresh position prices. New orders are paused.</p>}
    <dl className="grid shrink-0 grid-cols-3 gap-px border-b bg-border text-xs lg:grid-cols-6" aria-label="Account summary">
      {([["Equity", metrics && !incomplete ? money(metrics.equity) : "—"], ["Open P/L", metrics && !incomplete ? signed(metrics.floatingProfit) : "—", metrics ? tone(metrics.floatingProfit) : ""], ["Free margin", metrics && !incomplete ? money(metrics.freeMargin) : "—"], ["Balance", money(state.balance)], ["Used margin", metrics && !incomplete ? money(metrics.margin) : "—"], ["Margin level", metrics?.marginLevel && !incomplete ? `${metrics.marginLevel.toFixed(0)}%` : "—"]] as [string, string, string?][]).map(([l, v, t], i) => <div key={l} className={cn("min-w-0 bg-card px-3 py-1.5", i > 2 && "hidden lg:block")}><dt className="text-[11px] text-muted-foreground">{l}</dt><dd className={cn("truncate font-mono text-[13px] font-semibold tabular-nums sm:text-sm", t)}>{v}</dd></div>)}
    </dl>
    {ended && <div role="alert" className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-sm"><span className="flex items-center gap-2"><ShieldAlert size={16} aria-hidden="true" />{state.status === "breached" ? `This demo reached its ${state.breachReason === "daily_loss_limit" ? "daily" : "maximum"} loss limit, so trading stopped.` : "Trading has ended on this demo."}</span><button type="button" className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground" onClick={() => setRestart(true)}>Start a new demo</button></div>}
    {view.failing.length > 0 && <p role="status" className="shrink-0 border-b px-3 py-1.5 text-xs text-muted-foreground">Prices for {view.failing.map(f => (f === "contracts" ? "stocks, indices and contracts" : f === "currencies" ? "forex and coins" : "tokens")).join(" and ")} are not arriving. Trying again.</p>}

    <main className={cn("grid min-h-0 flex-1 gap-px bg-border lg:grid-cols-[270px_minmax(0,1fr)_330px]", low ? "lg:grid-rows-[minmax(0,1fr)_47px]" : "lg:grid-rows-[minmax(0,1fr)_minmax(200px,32%)]")}>
      <section className={cn(show("markets"), "lg:row-span-2")} aria-label="Markets"><MarketsPanel desk={desk} view={view} current={market.id} active={tab === "markets" || wide} onPick={m => choose(m, "chart")} onSearch={() => setFinding(true)} /></section>

      <section className={show("chart")} aria-label="Chart">
        <h1 className="sr-only">{market.symbol} demo trading</h1>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px] text-muted-foreground">
          <span className="truncate"><strong className="text-foreground">{market.symbol}</strong> · {market.kind}</span>
          <span className="flex shrink-0 items-center gap-1">{!market.closeOnly && <span className="tabular-nums">{quote ? new Date(quote.quote.time).toLocaleTimeString() : "No fresh quote"}</span>}
            {market.provider === "hyperliquid" && <button type="button" onClick={() => setDepth(true)} className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 font-medium text-foreground lg:hidden"><Layers size={14} aria-hidden="true" />Depth</button>}
            <span className="ml-2 hidden lg:flex" role="group" aria-label="Charts side by side">{([[1, Square, "One chart"], [2, Columns2, "Two charts"], [4, Grid2x2, "Four charts"]] as const).map(([n, Icon, text]) => <button key={n} type="button" aria-pressed={split.count === n} aria-label={text} title={text} onClick={() => setSplit({ ...split, count: n })} className={cn("grid h-8 w-8 place-items-center rounded-md hover:bg-secondary", split.count === n && "bg-secondary text-foreground")}><Icon size={15} /></button>)}</span>
            <button type="button" aria-pressed={low} aria-label={low ? "Show trades under the chart" : "Hide trades under the chart"} title={low ? "Show trades" : "Bigger chart"} onClick={() => setLow(v => !v)} className={cn("hidden h-8 w-8 place-items-center rounded-md hover:bg-secondary lg:grid", low && "bg-secondary text-foreground")}><PanelBottomClose size={15} /></button></span>
        </div>
        {market.closeOnly ? <p className="shrink-0 border-b px-3 py-3 text-sm" data-testid="chart-only">{market.symbol} has one official price a day, so you can look at it but not trade it. Pick a pair like EUR/USD or GBP/JPY to trade.</p> : <div className="flex shrink-0 items-stretch gap-2 border-b p-2" data-testid="chart-trade-bar">
          {(["sell", "buy"] as const).map(s => <button key={s} type="button" disabled={!quote || ended || incomplete || sending || !parseAmount(chartLots)} onClick={() => void quick(s)} className={cn("flex min-w-0 flex-1 flex-col items-center justify-center rounded-md px-2 py-1.5 font-semibold transition active:scale-[.98] disabled:opacity-40", s === "sell" ? "order-1 trade-sell" : "order-3 trade-buy")}><span className="text-xs">{s === "sell" ? "Sell" : "Buy"}</span><span className="font-mono text-sm tabular-nums">{quote ? formatPrice(s === "sell" ? quote.quote.bid : quote.quote.ask, quote.demo.digits) : "—"}</span></button>)}
          <label className="order-2 flex w-[84px] shrink-0 flex-col items-center justify-center rounded-md border text-[11px] text-muted-foreground">Lots<input inputMode="decimal" value={chartLots} onChange={e => setLots(e.target.value)} className="w-full bg-transparent text-center font-mono text-base font-semibold text-foreground outline-none sm:text-sm" /></label>
          <button type="button" onClick={() => setTicket(true)} className="order-4 grid w-11 shrink-0 place-items-center rounded-md border hover:bg-secondary lg:hidden" aria-label="Order with stop, target or price" title="Order with stop, target or price"><SlidersHorizontal size={17} /></button>
        </div>}
        <div className={cn("grid min-h-0 flex-1 gap-px bg-border", split.count === 2 && "lg:grid-cols-2", split.count === 4 && "lg:grid-cols-2 lg:grid-rows-2")}>
          <div className="relative min-h-0 bg-card"><FynxChart market={market} onMarket={m => choose(m)} dark={dark} compact={wide && split.count > 1} lines={lines} marks={marks} onLineMove={moveLine} onLineTap={l => { const p = state.positions.find(x => x.id === l.split("|")[0]); if (p) setEditing(p.id); }} /></div>
          {wide && split.markets.slice(0, split.count - 1).map((id, i) => <div key={i} className="relative min-h-0 bg-card"><SideChart id={id} slot={i + 1} dark={dark} state={state} alerts={alerts} profitOf={profitOf} onLineMove={moveLine} onTrade={m => choose(m, "chart")} onMarket={m => { rememberToken(m); setSplit({ ...split, markets: split.markets.map((x, k) => (k === i ? m.id : x)) as Split["markets"] }); }} /></div>)}
        </div>
      </section>

      <section className="hidden min-h-0 flex-col overflow-y-auto bg-card lg:row-span-2 lg:flex" aria-label="New order"><div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-card px-4 py-2.5"><div className="min-w-0"><h2 className="font-semibold">{market.symbol}</h2><p className="truncate text-xs text-muted-foreground">{market.name}</p></div><div className="flex shrink-0 gap-1 rounded-lg bg-secondary p-1" role="group" aria-label="Side panel">{([["order", "Order"], ["depth", "Depth"]] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={panel === v} onClick={() => setPanel(v)} className={cn("rounded-md px-3 py-1.5 text-xs font-medium", panel === v ? "bg-background shadow-sm" : "text-muted-foreground")}>{l}</button>)}</div></div><div className={panel === "order" ? "" : "hidden"}>{ticketBox}</div>{panel === "depth" && <DepthPanel market={market} onPrice={pickPrice} />}</section>

      <section className={cn(tab === "trade" || tab === "history" || tab === "news" || tab === "account" ? "flex" : "hidden", "min-h-0 min-w-0 flex-col bg-card lg:flex")} aria-label="Trades and account">
        <div className="hidden shrink-0 gap-1 border-b px-2 py-1.5 lg:flex" role="group" aria-label="Section">{([["trade", `Trades (${open + state.orders.length})`], ["history", "Journal"], ["news", "News"], ["account", "Account"]] as const).map(([t, l]) => <button key={t} type="button" aria-pressed={side === t} onClick={() => { setTab(t); setLow(false); }} className={cn("rounded-md px-3 py-1.5 text-xs font-medium", side === t ? "bg-secondary" : "text-muted-foreground hover:text-foreground")}>{l}</button>)}</div>
        {(side === "trade" || side === "history") && <div className="grid shrink-0 grid-cols-2 gap-1 border-b p-2 lg:hidden" role="group" aria-label="Trades to show">{([["trade", `Open (${open + state.orders.length})`], ["history", "Journal"]] as const).map(([t, l]) => <button key={t} type="button" aria-pressed={side === t} onClick={() => setTab(t)} className={cn("rounded-md py-2 text-sm font-medium", side === t ? "bg-secondary" : "text-muted-foreground")}>{l}</button>)}</div>}
        <div key={side} className="min-h-0 flex-1 overflow-y-auto">
          {side === "trade" && <Trades desk={desk} state={state} profitOf={profitOf} onOpen={m => choose(m, "chart")} onEdit={setEditing} onNew={() => setTicket(true)} />}
          {side === "history" && <HistoryPanel desk={desk} list={state.history} archived={state.archived?.deals ?? 0} startBalance={roundTo(state.balance - state.history.reduce((t, d) => t + d.netProfit, 0), 2)} />}
          {side === "news" && <NewsPanel market={market} active />}
          {side === "account" && <AccountPanel desk={desk} view={view} onRestart={() => setRestart(true)} onPhase={p => void desk.begin(p).then(() => toast.success(`Phase ${p.phase} has started.`))} />}
        </div>
      </section>
    </main>

    <nav className="grid shrink-0 grid-cols-6 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Terminal sections">{TABS.map(([t, label, Icon]) => t === "learn" ? <button key={t} type="button" aria-haspopup="dialog" onClick={() => setLearning(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] text-muted-foreground"><Icon size={19} aria-hidden="true" />{label}</button> : <button key={t} type="button" aria-current={here(t) ? "page" : undefined} onClick={() => setTab(t)} className={cn("relative flex flex-col items-center gap-0.5 py-2 text-[11px]", here(t) ? "font-semibold text-foreground" : "text-muted-foreground")}><span className="relative"><Icon size={19} aria-hidden="true" />{t === "trade" && open > 0 && <span className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground" aria-label={`${open} open`}>{open}</span>}</span>{label}</button>)}</nav>

    <Dialog open={ticket} onOpenChange={o => { setTicket(o); if (!o) setPreset(null); }}><DialogContent className="fynx-terminal max-h-[92dvh] max-w-md gap-0 overflow-y-auto p-0"><DialogTitle className="px-4 pt-4 text-base">{market.symbol}</DialogTitle><DialogDescription className="px-4 text-xs">{market.name}</DialogDescription>{ticketBox}</DialogContent></Dialog>
    <Dialog open={!!edit} onOpenChange={o => { if (!o) setEditing(null); }}><DialogContent className="fynx-terminal max-w-md">{edit && <EditTrade key={edit.id} desk={desk} trade={edit} profit={profitOf(edit)} onDone={() => setEditing(null)} />}</DialogContent></Dialog>
    <Dialog open={learning} onOpenChange={setLearning}><DialogContent aria-describedby={undefined} className="fynx-terminal flex h-[100dvh] max-h-none w-full max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:h-[88dvh] sm:max-h-[860px] sm:max-w-[470px] sm:rounded-2xl sm:border"><DialogTitle className="shrink-0 px-5 pb-1 pt-[max(1rem,env(safe-area-inset-top))] text-lg">Learn</DialogTitle><LearnPanel learn={view.save.learn ?? emptyLearning()} style={view.save.plan.style} dark={dark} onChange={f => desk.setLearning(f)} onNotes={() => { setLearning(false); setTab("history"); }} /></DialogContent></Dialog>
    <Dialog open={depth} onOpenChange={setDepth}><DialogContent aria-describedby={undefined} className="fynx-terminal max-h-[90dvh] max-w-md gap-0 overflow-y-auto p-0"><DialogTitle className="border-b px-4 py-4 text-base">{market.symbol} depth</DialogTitle>{depth && <DepthPanel market={market} onPrice={pickPrice} />}</DialogContent></Dialog>
    <Dialog open={restart} onOpenChange={setRestart}><DialogContent className="fynx-terminal max-h-[94dvh] max-w-xl overflow-y-auto p-5 sm:p-7"><DialogTitle>Start a new demo</DialogTitle><DialogDescription>Your current demo balance, open trades and history are replaced. This cannot be undone. Your lessons and notes stay.</DialogDescription><SetupWizard compact first={view.save.plan} onStart={p => { setRestart(false); openOn(p); void desk.begin(p).then(() => toast.success("Your new demo account is ready.")); }} /></DialogContent></Dialog>
    <MarketPicker open={finding} onOpenChange={setFinding} onPick={m => choose(m, "chart")} recent={view.save.watch} current={market.id} />
  </div>;
}

function TopBar({ demo = false, onPortfolio, onLearn }: { demo?: boolean; onPortfolio?: () => void; onLearn?: () => void }) {
  return <header className="flex shrink-0 items-center justify-between gap-1 border-b bg-card px-2 py-1.5 sm:px-4">
    <div className="flex items-center gap-1 sm:gap-2"><TradeMark />{demo && <span className="rounded border border-foreground/40 bg-secondary px-1 py-1 text-[10px] font-medium text-foreground tracking-wide sm:px-2 sm:text-xs">Demo</span>}</div>
    <nav aria-label="FYNXnews Trade" className="flex items-center gap-1 text-sm">
      {onPortfolio && <button type="button" aria-haspopup="dialog" className="rounded-md bg-primary px-2 py-2.5 text-xs font-semibold text-primary-foreground hover:bg-primary/85 sm:px-4 sm:text-sm" onClick={onPortfolio}>Portfolio</button>}
      {onLearn && <button type="button" aria-haspopup="dialog" onClick={onLearn} className="hidden rounded-md px-3 py-2 font-medium hover:bg-secondary lg:block">Learn</button>}
      {[["Research", "/research"], ["Games", "/trade#games"]].map(([text, path]) =>
        <a key={path} href={FYNX_NEWS + path} className="hidden rounded-md px-3 py-2 font-medium hover:bg-secondary md:block" target="_blank" rel="noopener noreferrer">{text}</a>)}
      <Link to="/challenges" className="hidden rounded-md px-3 py-2 hover:bg-secondary lg:block">Challenges</Link>
      <Link to="/account" className="hidden rounded-md px-3 py-2 hover:bg-secondary sm:block">My FYNX</Link>
      <span className="hidden min-[360px]:inline"><ThemeToggle /></span><EcosystemSwitch align="right" />
    </nav>
  </header>;
}

function SyncRecovery({ uid, view }: { uid: string; view: DeskView }) {
  const conflict = view.phase === "conflict";
  const [failed, setFailed] = useState(false);
  const resume = async () => {
    if (conflict) {
      try {
        const remote = await profileCopy.read(uid);
        if (!remote || !writeDevice(uid, remote)) throw Error();
      } catch { setFailed(true); return; }
    }
    window.location.reload();
  };
  return <><TopBar /><main className="mx-auto max-w-md space-y-4 px-5 py-12">
    <h1 className="text-2xl font-semibold">{conflict ? "Two devices changed this demo" : "We couldn’t check your portfolio"}</h1>
    <p className="text-sm leading-relaxed text-muted-foreground">{conflict
      ? "Trading paused to protect your account. Download this device’s version before loading the saved portfolio. Loading it replaces the unsynced changes here."
      : "Your existing balance is protected. Check your connection or sign in again to finish setting up your account."}</p>
    {conflict && view.save && <a href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(view.save))}`} download="fynx-demo-backup.json" className="block text-sm underline">Download this demo</a>}
    {failed && <p role="alert" className="text-sm">Unable to load your saved demo. This copy is unchanged.</p>}
    <button type="button" onClick={() => void resume()} className="w-full rounded-md bg-primary px-4 py-3 font-medium text-primary-foreground">{conflict ? "Replace with saved portfolio" : "Try again"}</button>
    <Link to="/account" className="block py-3 text-center text-sm underline">My FYNX account</Link>
  </main></>;
}

function Trades({ desk, state, profitOf, onOpen, onEdit, onNew }: { desk: DemoDesk; state: { positions: Position[]; orders: PendingOrder[] }; profitOf: (p: Position) => number | null; onOpen: (m: Market) => void; onEdit: (id: string) => void; onNew: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, job: () => Promise<unknown>, done: string) => { setBusy(key); try { await job(); toast.success(done); } catch (e) { toast.error(errorText(e)); } finally { setBusy(null); } };
  const closeAll = () => run("all", async () => { const failed: string[] = []; for (const p of state.positions) await desk.close(p.id).catch(e => failed.push(errorText(e))); if (failed.length) throw Error(failed[0]); }, "All trades closed.");
  const btn = "rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-secondary disabled:opacity-40", name = (s: string) => desk.marketOf(s)?.symbol ?? s, px = (s: string, p: number) => formatPrice(p, desk.digitsOf(s));
  const total = state.positions.some(p => profitOf(p) === null) ? null : state.positions.reduce((t, p) => t + (profitOf(p) ?? 0), 0);
  if (!state.positions.length && !state.orders.length) return <div className="grid h-full min-h-[180px] place-items-center p-6 text-center"><div><p className="font-medium">No open trades</p><p className="mt-1 text-sm text-muted-foreground">Tap Sell or Buy on the chart, or set up an order with a stop and target.</p><button type="button" className="mt-4 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground lg:hidden" onClick={onNew}>New order</button></div></div>;
  return <div>
    {state.positions.length > 0 && <div className="flex items-center justify-between border-b px-3 py-2 text-sm"><span>{state.positions.length} open <span className={cn("ml-1 font-mono font-semibold", tone(total ?? 0))}>{total === null ? "—" : signed(total)}</span></span><button type="button" className={btn} disabled={!!busy} onClick={() => void closeAll()}>Close all</button></div>}
    <ul aria-label="Open trades">{state.positions.map(p => { const pl = profitOf(p), q = desk.view.snapshot?.quotes[p.symbol], m = desk.marketOf(p.symbol); return <li key={p.id} className="border-b px-3 py-3">
      <div className="flex items-start justify-between gap-3"><button type="button" className="min-w-0 text-left" onClick={() => m && onOpen(m)}><span className="block text-sm font-semibold">{name(p.symbol)} <span className={p.side === "buy" ? "trade-buy rounded px-1 text-xs" : "trade-sell rounded px-1 text-xs"}>{p.side === "buy" ? "buy" : "sell"} {p.lots}</span></span><span className="block font-mono text-xs tabular-nums text-muted-foreground">{px(p.symbol, p.entryPrice)} → {q ? px(p.symbol, p.side === "buy" ? q.bid : q.ask) : "—"}</span></button><span className={cn("font-mono text-base font-semibold tabular-nums", pl === null ? "" : tone(pl))}>{pl === null ? "—" : signed(pl)}</span></div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted-foreground">Stop {p.stopLoss === undefined ? "off" : px(p.symbol, p.stopLoss)} · Target {p.takeProfit === undefined ? "off" : px(p.symbol, p.takeProfit)}</span><span className="flex gap-2"><button type="button" className={btn} onClick={() => onEdit(p.id)}>Edit</button><button type="button" className={btn} disabled={!!busy} aria-label={`Close ${name(p.symbol)}`} onClick={() => void run(p.id, () => desk.close(p.id), `${name(p.symbol)} closed.`)}>Close</button></span></div>
    </li>; })}</ul>
    {state.orders.length > 0 && <><h3 className="border-b bg-secondary/50 px-3 py-2 text-xs font-medium text-muted-foreground">Waiting orders</h3><ul aria-label="Waiting orders">{state.orders.map(o => <li key={o.id} className="flex items-center justify-between gap-3 border-b px-3 py-3"><span className="min-w-0"><span className="block text-sm font-semibold">{name(o.symbol)} <span className="font-normal">{o.side} {o.type} {o.lots}</span></span><span className="block font-mono text-xs text-muted-foreground">at {px(o.symbol, o.price)}</span></span><button type="button" className={btn} disabled={!!busy} onClick={() => void run(o.id, () => desk.cancel(o.id), "Order cancelled.")}>Cancel</button></li>)}</ul></>}
  </div>;
}

function EditTrade({ desk, trade, profit, onDone }: { desk: DemoDesk; trade: Position; profit: number | null; onDone: () => void }) {
  const digits = desk.digitsOf(trade.symbol), m = desk.marketOf(trade.symbol), spec = m ? desk.quote(m)?.spec : undefined, usd = desk.usd(trade.symbol.slice(-3));
  const [stop, setStop] = useState(trade.stopLoss?.toFixed(digits) ?? ""), [target, setTarget] = useState(trade.takeProfit?.toFixed(digits) ?? ""), [trail, setTrail] = useState(trade.trailingStop && spec ? String(roundTo(trade.trailingStop.pips * spec.pipSize, digits)) : ""), [part, setPart] = useState(100), [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<unknown>, done: string) => { setBusy(true); try { await job(); toast.success(done); onDone(); } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); } };
  const save = () => { const s = parseAmount(stop), t = parseAmount(target); if ((stop.trim() && s === null) || (target.trim() && t === null)) return toast.error("Type a price, or leave the box empty for none."); const d = parseAmount(trail), pips = d && spec ? Math.round(d / spec.pipSize * 10) / 10 : null; void run(() => desk.modify(trade.id, { stopLoss: s === null ? null : roundTo(s, digits), takeProfit: t === null ? null : roundTo(t, digits), ...(pips !== (trade.trailingStop?.pips ?? null) ? { trailingPips: pips } : {}) }), "Trade updated."); };
  const lots = part === 100 ? trade.lots : Math.max(0.01, Math.floor(trade.lots * part) / 100), hint = (text: string) => { const p = parseAmount(text); return p && spec && usd ? signed(resultAt(trade.side, trade.entryPrice, p, spec, trade.lots, usd)) : "none"; };
  const box = "mt-1 w-full rounded-md border bg-background px-3 py-2.5 font-mono text-base text-foreground outline-none focus:ring-2 focus:ring-ring sm:text-sm", second = "rounded-md border px-3 py-2.5 text-sm font-medium hover:bg-secondary disabled:opacity-40";
  return <><DialogTitle>{m?.symbol} {trade.side} {trade.lots}</DialogTitle><DialogDescription>Opened at {formatPrice(trade.entryPrice, digits)}. Now {profit === null ? "waiting for a price" : signed(profit)}.</DialogDescription>
    <div className="grid grid-cols-2 gap-3"><label className="text-xs text-muted-foreground">Stop loss: {hint(stop)}<input inputMode="decimal" value={stop} onChange={e => setStop(e.target.value)} placeholder="Off" className={box} /></label><label className="text-xs text-muted-foreground">Take profit: {hint(target)}<input inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} placeholder="Off" className={box} /></label><label className="col-span-2 text-xs text-muted-foreground">Trailing stop: follow the price at a distance of<input inputMode="decimal" value={trail} onChange={e => setTrail(e.target.value)} placeholder="Off" className={box} /></label></div>
    <div className="flex gap-2"><button type="button" disabled={busy} className="flex-1 rounded-md bg-primary py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-40" onClick={save}>Save</button><button type="button" disabled={busy} className={second} onClick={() => setStop(trade.entryPrice.toFixed(digits))}>Stop at entry</button></div>
    <div className="border-t pt-4"><p className="text-xs text-muted-foreground">Close how much?</p><div className="mt-2 grid grid-cols-4 gap-2" role="group" aria-label="Part to close">{[25, 50, 75, 100].map(n => <button key={n} type="button" aria-pressed={part === n} onClick={() => setPart(n)} className={cn("rounded-md border py-2 text-sm", part === n && "border-foreground bg-secondary font-semibold")}>{n === 100 ? "All" : `${n}%`}</button>)}</div>
      <div className="mt-3 flex gap-2"><button type="button" disabled={busy} className={cn(second, "flex-1")} onClick={() => void run(() => desk.close(trade.id, lots), `Closed ${lots} ${m?.symbol}.`)}>Close {lots} lots</button><button type="button" disabled={busy} className={second} onClick={() => void run(() => desk.reverse(trade.id), "Trade reversed.")}>Reverse</button></div></div></>;
}

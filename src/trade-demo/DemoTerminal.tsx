import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTheme } from "next-themes";
import { BarChart3, CheckCircle2, CloudOff, History, LineChart, ListOrdered, Plus, RotateCcw, ShieldAlert, SlidersHorizontal, User, X } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import TradeMark from "@/components/TradeMark";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import type { Deal, EngineEvent, PendingOrder, Position, Side } from "@/engine/types";
import { cn } from "@/lib/utils";
import { formatPrice } from "@/trade-chart/bars";
import FynxChart from "@/trade-chart/FynxChart";
import LiveGate, { PRICE_SOURCES, readChartConsent, saveChartConsent } from "@/trade-chart/LiveGate";
import MarketPicker from "@/trade-chart/MarketPicker";
import { marketFromId, rememberToken } from "@/trade-chart/markets";
import type { Market, PriceLine } from "@/trade-chart/types";
import { DemoDesk, type DeskView } from "./desk";
import DemoTicket from "./DemoTicket";
import { errorText, money, reasonText, signed, time, tone } from "./format";
import { DEMO_SIZES, demoRules, roundTo, startLots, symbolOf, type DemoMode, type DemoPlan } from "./specs";
import { historyFigures, parseAmount, resultAt } from "./ticket";
import { toast } from "./notify";

type Tab = "quotes" | "chart" | "trade" | "history" | "account";
const TABS = [["quotes", "Quotes", ListOrdered], ["chart", "Chart", LineChart], ["trade", "Trade", BarChart3], ["history", "History", History], ["account", "Account", User]] as const;
const FIRST_MARKET = "HL:BTC";

/** /trade/demo: practice trading on every market with demo money. Needs a FYNX login, nothing else. */
export default function DemoTerminal() {
  const { user } = useAuth(), uid = user?.userId, [live, setLive] = useState(readChartConsent);
  if (!live) return <div className="fynx-terminal relative min-h-[100dvh] bg-background text-foreground"><h1 className="sr-only">FYNX demo trading</h1><LiveGate onAllow={() => { saveChartConsent(true); setLive(true); }} /></div>;
  return uid ? <Terminal key={uid} uid={uid} /> : null;
}

function useDesk(uid: string): { desk: DemoDesk | null; view: DeskView | null } {
  const [desk, setDesk] = useState<DemoDesk | null>(null), [view, setView] = useState<DeskView | null>(null);
  useEffect(() => { const d = new DemoDesk(uid); setDesk(d); setView(d.view); const off = d.subscribe(() => setView(d.view)); void d.start(); return () => { off(); d.stop(); }; }, [uid]);
  return { desk, view };
}

function Terminal({ uid }: { uid: string }) {
  const { desk, view } = useDesk(uid), { resolvedTheme } = useTheme(), dark = resolvedTheme !== "light";
  const [params, setParams] = useSearchParams(), [tab, setTab] = useState<Tab>("chart"), [picked, setPicked] = useState<Market | null>(null);
  const [lots, setLots] = useState(""), [ticket, setTicket] = useState(false), [editing, setEditing] = useState<string | null>(null), [restart, setRestart] = useState(false), [adding, setAdding] = useState(false);
  const id = params.get("m"), market = (picked?.id === id ? picked : marketFromId(id)) ?? marketFromId(FIRST_MARKET)!;
  const choose = useCallback((m: Market, to?: Tab) => { rememberToken(m); setPicked(m); setLots(""); setParams({ m: m.id }, { replace: true }); if (to) setTab(to); }, [setParams]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the id decides whether this is another market
  useEffect(() => { desk?.focus(market); }, [desk, market.id]);

  // Things the engine does by itself are said out loud.
  useEffect(() => {
    if (!desk) return;
    return desk.onEvents((events, away) => {
      const name = (s: string) => desk.marketOf(s)?.symbol ?? s, first = away ? "While you were away: " : "";
      for (const e of events as EngineEvent[]) {
        if (e.type === "position_closed" && e.deal.reason !== "manual") toast(`${first}${name(e.deal.symbol)} closed, ${reasonText(e.deal.reason).toLowerCase()}`, { description: signed(e.deal.netProfit) });
        else if (e.type === "order_triggered") toast(`${first}your waiting order was filled`);
        else if (e.type === "account_breached") toast.error(`${first}a loss limit was reached. Every trade is closed.`);
        else if (e.type === "target_reached") toast.success("Target reached. You passed the practice challenge.");
      }
    });
  }, [desk]);

  const state = view?.snapshot?.state ?? view?.save?.state ?? null, metrics = view?.snapshot?.metrics ?? null, quotes = view?.snapshot?.quotes;
  const symbol = symbolOf(market), quote = desk?.quote(market) ?? null;
  const profitOf = useCallback((p: Position): number | null => { const q = quotes?.[p.symbol], d = desk?.view.save?.markets[p.symbol]; if (!q || !d) return null; const usd = desk!.usd(p.symbol.slice(-3)); return usd === null ? null : roundTo((((p.side === "buy" ? q.bid : q.ask) - p.entryPrice) * (p.side === "buy" ? 1 : -1)) * d.contractSize * p.lots * usd, 2); }, [quotes, desk]);
  const lines = useMemo<PriceLine[]>(() => {
    const out: PriceLine[] = [];
    for (const p of state?.positions ?? []) {
      if (p.symbol !== symbol) continue;
      const pl = profitOf(p);
      out.push({ id: p.id, price: p.entryPrice, label: `${p.side === "buy" ? "Buy" : "Sell"} ${p.lots}${pl === null ? "" : `  ${signed(pl)}`}`, tone: "entry" });
      if (p.stopLoss !== undefined) out.push({ id: `${p.id}|sl`, price: p.stopLoss, label: "Stop", tone: "stop", drag: true });
      if (p.takeProfit !== undefined) out.push({ id: `${p.id}|tp`, price: p.takeProfit, label: "Target", tone: "target", drag: true });
    }
    for (const o of state?.orders ?? []) if (o.symbol === symbol) out.push({ id: `${o.id}|order`, price: o.price, label: `${o.side === "buy" ? "Buy" : "Sell"} ${o.type} ${o.lots}`, tone: "order", drag: true });
    return out;
  }, [state, symbol, profitOf]);
  const moveLine = async (line: string, price: number) => {
    const [target, part] = line.split("|"); if (!desk) return false;
    try { if (part === "order") await desk.modifyOrder(target, { price }); else await desk.modify(target, part === "sl" ? { stopLoss: price } : { takeProfit: price }); toast(`${part === "sl" ? "Stop" : part === "tp" ? "Target" : "Order"} moved to ${formatPrice(price, quote?.demo.digits ?? 2)}`); return true; }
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
  if (view.phase === "setup" || !view.save || !state) return <div className="fynx-terminal min-h-[100dvh] bg-background text-foreground"><TopBar /><main className="mx-auto max-w-xl px-4 py-10 sm:py-16"><h1 className="text-3xl font-semibold tracking-tight">Open a demo account</h1><p className="mb-8 mt-3 text-muted-foreground">Trade forex, stocks, indices, commodities and crypto at live prices with demo money. Free, and nothing to install.</p><PlanForm onStart={p => void desk.begin(p)} /></main></div>;

  const open = state.positions.length, ended = state.status !== "active", show = (t: Tab) => cn(tab === t ? "flex" : "hidden", "min-h-0 min-w-0 flex-col bg-card lg:flex");
  const edit = state.positions.find(p => p.id === editing) ?? null;
  const ticketBox = <DemoTicket key={market.id} desk={desk} market={market} balance={state.balance} freeMargin={metrics?.freeMargin ?? state.balance} disabled={ended} lots={lots} setLots={setLots} onDone={() => setTicket(false)} />;
  const side: Tab = tab === "history" || tab === "account" ? tab : "trade";

  return <div className="fynx-terminal flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground antialiased">
    <TopBar demo />
    <dl className="flex shrink-0 gap-px overflow-x-auto border-b bg-border text-xs [scrollbar-width:none]" aria-label="Account summary">
      {([["Balance", money(state.balance)], ["Equity", metrics ? money(metrics.equity) : "—"], ["Open P/L", metrics ? signed(metrics.floatingProfit) : "—", metrics ? tone(metrics.floatingProfit) : ""], ["Margin", metrics ? money(metrics.margin) : "—"], ["Free margin", metrics ? money(metrics.freeMargin) : "—"], ["Margin level", metrics?.marginLevel ? `${metrics.marginLevel.toFixed(0)}%` : "—"]] as [string, string, string?][]).map(([l, v, t]) => <div key={l} className="min-w-[104px] flex-1 bg-card px-3 py-1.5"><dt className="text-[11px] text-muted-foreground">{l}</dt><dd className={cn("whitespace-nowrap font-mono text-sm font-semibold tabular-nums", t)}>{v}</dd></div>)}
    </dl>
    {ended && <div role="alert" className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-sm"><span className="flex items-center gap-2"><ShieldAlert size={16} aria-hidden="true" />{state.status === "breached" ? `This demo reached its ${state.breachReason === "daily_loss_limit" ? "daily" : "maximum"} loss limit, so trading stopped.` : "Trading has ended on this demo."}</span><button type="button" className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground" onClick={() => setRestart(true)}>Start a new demo</button></div>}
    {view.failing.length > 0 && <p role="status" className="shrink-0 border-b px-3 py-1.5 text-xs text-muted-foreground">Prices for {view.failing.map(f => (f === "contracts" ? "stocks, indices and contracts" : f === "currencies" ? "forex and coins" : "tokens")).join(" and ")} are not arriving. Trying again.</p>}

    <main className="grid min-h-0 flex-1 gap-px bg-border lg:grid-cols-[270px_minmax(0,1fr)_320px] lg:grid-rows-[minmax(0,1fr)_minmax(200px,34%)]">
      <section className={cn(show("quotes"), "lg:row-span-2")} aria-label="Quotes"><Quotes desk={desk} view={view} current={market.id} onPick={m => choose(m, "chart")} onAdd={() => setAdding(true)} /></section>

      <section className={show("chart")} aria-label="Chart">
        <h1 className="sr-only">{market.symbol} demo trading</h1>
        {market.closeOnly ? <p className="shrink-0 border-b px-3 py-3 text-sm" data-testid="chart-only">{market.symbol} has one official price a day, so you can look at it but not trade it. Pick a pair like EUR/USD or GBP/JPY to trade.</p> : <div className="flex shrink-0 items-stretch gap-2 border-b p-2" data-testid="chart-trade-bar">
          {(["sell", "buy"] as const).map(s => <button key={s} type="button" disabled={!quote || ended || sending || !parseAmount(chartLots)} onClick={() => void quick(s)} className={cn("flex min-w-0 flex-1 flex-col items-center justify-center rounded-md px-2 py-1.5 font-semibold text-white transition active:scale-[.98] disabled:opacity-40", s === "sell" ? "order-1 bg-red-600 hover:bg-red-700" : "order-3 bg-blue-600 hover:bg-blue-700")}><span className="text-xs">{s === "sell" ? "Sell" : "Buy"}</span><span className="font-mono text-sm tabular-nums">{quote ? formatPrice(s === "sell" ? quote.quote.bid : quote.quote.ask, quote.demo.digits) : "—"}</span></button>)}
          <label className="order-2 flex w-[84px] shrink-0 flex-col items-center justify-center rounded-md border text-[11px] text-muted-foreground">Lots<input inputMode="decimal" value={chartLots} onChange={e => setLots(e.target.value)} className="w-full bg-transparent text-center font-mono text-base font-semibold text-foreground outline-none sm:text-sm" /></label>
          <button type="button" onClick={() => setTicket(true)} className="order-4 grid w-11 shrink-0 place-items-center rounded-md border hover:bg-secondary lg:hidden" aria-label="Order with stop, target or price" title="Order with stop, target or price"><SlidersHorizontal size={17} /></button>
        </div>}
        <div className="relative min-h-0 flex-1"><FynxChart market={market} onMarket={m => choose(m)} dark={dark} lines={lines} onLineMove={moveLine} onLineTap={l => { const p = state.positions.find(x => x.id === l.split("|")[0]); if (p) setEditing(p.id); }} onPrice={(m, p) => desk.prices.fromChart(m, p)} /></div>
      </section>

      <section className="hidden min-h-0 flex-col overflow-y-auto bg-card lg:row-span-2 lg:flex" aria-label="New order"><div className="border-b px-4 py-3"><h2 className="font-semibold">{market.symbol}</h2><p className="truncate text-xs text-muted-foreground">{market.name}</p></div>{ticketBox}</section>

      <section className={cn(tab === "trade" || tab === "history" || tab === "account" ? "flex" : "hidden", "min-h-0 min-w-0 flex-col bg-card lg:flex")} aria-label="Trades and account">
        <div className="hidden shrink-0 gap-1 border-b px-2 py-1.5 lg:flex" role="group" aria-label="Section">{([["trade", `Trades (${open + state.orders.length})`], ["history", "History"], ["account", "Account"]] as const).map(([t, l]) => <button key={t} type="button" aria-pressed={side === t} onClick={() => setTab(t)} className={cn("rounded-md px-3 py-1.5 text-xs font-medium", side === t ? "bg-secondary" : "text-muted-foreground hover:text-foreground")}>{l}</button>)}</div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {side === "trade" && <Trades desk={desk} state={state} profitOf={profitOf} onOpen={m => choose(m, "chart")} onEdit={setEditing} onNew={() => setTicket(true)} />}
          {side === "history" && <Deals desk={desk} list={state.history} archived={state.archived?.deals ?? 0} />}
          {side === "account" && <AccountPanel view={view} onRestart={() => setRestart(true)} />}
        </div>
      </section>
    </main>

    <nav className="grid shrink-0 grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Terminal sections">{TABS.map(([t, label, Icon]) => <button key={t} type="button" aria-current={tab === t ? "page" : undefined} onClick={() => setTab(t)} className={cn("relative flex flex-col items-center gap-0.5 py-2 text-[11px]", tab === t ? "font-semibold text-foreground" : "text-muted-foreground")}><span className="relative"><Icon size={19} aria-hidden="true" />{t === "trade" && open > 0 && <span className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground" aria-label={`${open} open`}>{open}</span>}</span>{label}</button>)}</nav>

    <Dialog open={ticket} onOpenChange={setTicket}><DialogContent className="fynx-terminal max-h-[92dvh] max-w-md gap-0 overflow-y-auto p-0"><DialogTitle className="px-4 pt-4 text-base">{market.symbol}</DialogTitle><DialogDescription className="px-4 text-xs">{market.name}</DialogDescription>{ticketBox}</DialogContent></Dialog>
    <Dialog open={!!edit} onOpenChange={o => { if (!o) setEditing(null); }}><DialogContent className="fynx-terminal max-w-md">{edit && <EditTrade key={edit.id} desk={desk} trade={edit} profit={profitOf(edit)} onDone={() => setEditing(null)} />}</DialogContent></Dialog>
    <Dialog open={restart} onOpenChange={setRestart}><DialogContent className="fynx-terminal max-w-md"><DialogTitle>Start a new demo</DialogTitle><DialogDescription>Your current demo balance, open trades and history are replaced. This cannot be undone.</DialogDescription><PlanForm first={view.save.plan} onStart={p => { setRestart(false); void desk.begin(p).then(() => toast.success("Your new demo account is ready.")); }} /></DialogContent></Dialog>
    <MarketPicker open={adding} onOpenChange={setAdding} onPick={m => { rememberToken(m); if (!view.save!.watch.includes(m.id)) desk.toggleWatch(m.id); }} recent={[]} current={market.id} />
  </div>;
}

function TopBar({ demo = false }: { demo?: boolean }) {
  return <header className="flex shrink-0 items-center justify-between gap-3 border-b bg-card px-3 py-2 sm:px-4">
    <div className="flex items-center gap-3"><TradeMark />{demo && <span className="rounded-md border px-2 py-0.5 text-xs font-medium">Demo</span>}</div>
    <div className="flex items-center gap-1"><Link to="/challenges" className="hidden rounded-md px-3 py-2 text-sm hover:bg-secondary sm:block">Challenges</Link><Link to="/account" className="rounded-md px-3 py-2 text-sm hover:bg-secondary">My FYNX</Link><ThemeToggle /></div>
  </header>;
}

function PlanForm({ first, onStart }: { first?: DemoPlan; onStart: (p: DemoPlan) => void }) {
  const [size, setSize] = useState(first?.size ?? 10_000), [mode, setMode] = useState<DemoMode>(first?.mode ?? "free"), rules = demoRules({ size, mode: "challenge" });
  const card = (on: boolean) => cn("rounded-lg border p-4 text-left transition", on ? "border-foreground bg-secondary" : "hover:border-foreground/40");
  return <div className="space-y-6">
    <fieldset><legend className="text-sm font-medium">Demo balance</legend><div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">{DEMO_SIZES.map(s => <button key={s} type="button" aria-pressed={size === s} onClick={() => setSize(s)} className={cn("rounded-lg border py-3 font-mono text-sm", size === s ? "border-foreground bg-primary text-primary-foreground" : "hover:border-foreground/40")}>${s / 1000}K</button>)}</div></fieldset>
    <fieldset><legend className="text-sm font-medium">How do you want to practice?</legend><div className="mt-2 grid gap-2">
      <button type="button" aria-pressed={mode === "free"} onClick={() => setMode("free")} className={card(mode === "free")}><span className="block font-semibold">Free practice</span><span className="mt-1 block text-sm text-muted-foreground">No target and no loss limits.</span></button>
      <button type="button" aria-pressed={mode === "challenge"} onClick={() => setMode("challenge")} className={card(mode === "challenge")}><span className="block font-semibold">Practice the challenge</span><span className="mt-1 block text-sm text-muted-foreground">Phase 1 of the 2-phase program: {rules.profitTargetPercent}% target ({money(size * rules.profitTargetPercent! / 100)}), {rules.dailyLossPercent}% daily loss, {rules.maxLossPercent}% maximum loss, {rules.minTradingDays} trading days.</span></button>
    </div></fieldset>
    <button type="button" className="w-full rounded-lg bg-primary py-3.5 font-semibold text-primary-foreground hover:opacity-90" onClick={() => onStart({ size, mode })}>Start demo trading</button>
    <p className="text-xs leading-relaxed text-muted-foreground">Demo money has no value and cannot be paid out. Passing the practice challenge does not give you a funded account.</p>
  </div>;
}

function Quotes({ desk, view, current, onPick, onAdd }: { desk: DemoDesk; view: DeskView; current: string; onPick: (m: Market) => void; onAdd: () => void }) {
  const [edit, setEdit] = useState(false), last = useRef(new Map<string, { price: number; up: boolean | null }>());
  const rows = view.save!.watch.map(marketFromId).filter((m): m is Market => !!m);
  return <><div className="flex shrink-0 items-center justify-between border-b px-3 py-2"><h2 className="text-sm font-semibold">Quotes</h2><div className="flex gap-1"><button type="button" aria-pressed={edit} className="rounded-md px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-secondary" onClick={() => setEdit(v => !v)}>{edit ? "Done" : "Edit"}</button><button type="button" className="inline-flex items-center gap-1 rounded-md bg-secondary px-2.5 py-1.5 text-xs font-medium" onClick={onAdd}><Plus size={14} aria-hidden="true" />Add market</button></div></div>
    <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="Watched markets">{rows.map(m => {
      const q = desk.quote(m), was = last.current.get(m.id), up = q ? (was && was.price !== q.quote.bid ? q.quote.bid > was.price : was?.up ?? null) : null;
      if (q) last.current.set(m.id, { price: q.quote.bid, up });
      const color = up === null ? "" : up ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400";
      return <li key={m.id} className={cn("flex items-center border-b", m.id === current && "bg-secondary")}><button type="button" onClick={() => onPick(m)} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left hover:bg-secondary"><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{m.symbol}</span><span className="block truncate text-xs text-muted-foreground">{m.name}</span></span>{q ? <span className="shrink-0 text-right font-mono text-[13px] tabular-nums"><span className={cn("block", color)}>{formatPrice(q.quote.bid, q.demo.digits)}</span><span className="block text-xs text-muted-foreground">{formatPrice(q.quote.ask, q.demo.digits)}</span></span> : <span className="text-xs text-muted-foreground">Waiting</span>}</button>{edit && <button type="button" aria-label={`Remove ${m.symbol}`} className="p-3 text-muted-foreground hover:text-foreground" onClick={() => desk.toggleWatch(m.id)}><X size={15} /></button>}</li>;
    })}</ul>
    <p className="shrink-0 border-t px-3 py-2 text-[11px] text-muted-foreground">Bid above, ask below. Prices refresh every 5 to 25 seconds.</p></>;
}

function Trades({ desk, state, profitOf, onOpen, onEdit, onNew }: { desk: DemoDesk; state: { positions: Position[]; orders: PendingOrder[] }; profitOf: (p: Position) => number | null; onOpen: (m: Market) => void; onEdit: (id: string) => void; onNew: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, job: () => Promise<unknown>, done: string) => { setBusy(key); try { await job(); toast.success(done); } catch (e) { toast.error(errorText(e)); } finally { setBusy(null); } };
  const closeAll = () => run("all", async () => { const failed: string[] = []; for (const p of state.positions) await desk.close(p.id).catch(e => failed.push(errorText(e))); if (failed.length) throw Error(failed[0]); }, "All trades closed.");
  const btn = "rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-secondary disabled:opacity-40", name = (s: string) => desk.marketOf(s)?.symbol ?? s, px = (s: string, p: number) => formatPrice(p, desk.digitsOf(s));
  const total = state.positions.reduce((t, p) => t + (profitOf(p) ?? 0), 0);
  if (!state.positions.length && !state.orders.length) return <div className="grid h-full min-h-[180px] place-items-center p-6 text-center"><div><p className="font-medium">No open trades</p><p className="mt-1 text-sm text-muted-foreground">Tap Sell or Buy on the chart, or set up an order with a stop and target.</p><button type="button" className="mt-4 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground lg:hidden" onClick={onNew}>New order</button></div></div>;
  return <div>
    {state.positions.length > 0 && <div className="flex items-center justify-between border-b px-3 py-2 text-sm"><span>{state.positions.length} open <span className={cn("ml-1 font-mono font-semibold", tone(total))}>{signed(total)}</span></span><button type="button" className={btn} disabled={!!busy} onClick={() => void closeAll()}>Close all</button></div>}
    <ul aria-label="Open trades">{state.positions.map(p => { const pl = profitOf(p), q = desk.view.snapshot?.quotes[p.symbol], m = desk.marketOf(p.symbol); return <li key={p.id} className="border-b px-3 py-3">
      <div className="flex items-start justify-between gap-3"><button type="button" className="min-w-0 text-left" onClick={() => m && onOpen(m)}><span className="block text-sm font-semibold">{name(p.symbol)} <span className={p.side === "buy" ? "text-blue-600 dark:text-blue-400" : "text-red-600 dark:text-red-400"}>{p.side === "buy" ? "buy" : "sell"} {p.lots}</span></span><span className="block font-mono text-xs tabular-nums text-muted-foreground">{px(p.symbol, p.entryPrice)} → {q ? px(p.symbol, p.side === "buy" ? q.bid : q.ask) : "—"}</span></button><span className={cn("font-mono text-base font-semibold tabular-nums", pl === null ? "" : tone(pl))}>{pl === null ? "—" : signed(pl)}</span></div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted-foreground">Stop {p.stopLoss === undefined ? "off" : px(p.symbol, p.stopLoss)} · Target {p.takeProfit === undefined ? "off" : px(p.symbol, p.takeProfit)}</span><span className="flex gap-2"><button type="button" className={btn} onClick={() => onEdit(p.id)}>Edit</button><button type="button" className={btn} disabled={!!busy} aria-label={`Close ${name(p.symbol)}`} onClick={() => void run(p.id, () => desk.close(p.id), `${name(p.symbol)} closed.`)}>Close</button></span></div>
    </li>; })}</ul>
    {state.orders.length > 0 && <><h3 className="border-b bg-secondary/50 px-3 py-2 text-xs font-medium text-muted-foreground">Waiting orders</h3><ul aria-label="Waiting orders">{state.orders.map(o => <li key={o.id} className="flex items-center justify-between gap-3 border-b px-3 py-3"><span className="min-w-0"><span className="block text-sm font-semibold">{name(o.symbol)} <span className="font-normal">{o.side} {o.type} {o.lots}</span></span><span className="block font-mono text-xs text-muted-foreground">at {px(o.symbol, o.price)}</span></span><button type="button" className={btn} disabled={!!busy} onClick={() => void run(o.id, () => desk.cancel(o.id), "Order cancelled.")}>Cancel</button></li>)}</ul></>}
  </div>;
}

function EditTrade({ desk, trade, profit, onDone }: { desk: DemoDesk; trade: Position; profit: number | null; onDone: () => void }) {
  const digits = desk.digitsOf(trade.symbol), m = desk.marketOf(trade.symbol), spec = m ? desk.quote(m)?.spec : undefined, usd = desk.usd(trade.symbol.slice(-3));
  const [stop, setStop] = useState(trade.stopLoss?.toFixed(digits) ?? ""), [target, setTarget] = useState(trade.takeProfit?.toFixed(digits) ?? ""), [part, setPart] = useState(100), [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<unknown>, done: string) => { setBusy(true); try { await job(); toast.success(done); onDone(); } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); } };
  const save = () => { const s = parseAmount(stop), t = parseAmount(target); if ((stop.trim() && s === null) || (target.trim() && t === null)) return toast.error("Type a price, or leave the box empty for none."); void run(() => desk.modify(trade.id, { stopLoss: s === null ? null : roundTo(s, digits), takeProfit: t === null ? null : roundTo(t, digits) }), "Trade updated."); };
  const lots = part === 100 ? trade.lots : Math.max(0.01, Math.floor(trade.lots * part) / 100), hint = (text: string) => { const p = parseAmount(text); return p && spec && usd ? signed(resultAt(trade.side, trade.entryPrice, p, spec, trade.lots, usd)) : "none"; };
  const box = "mt-1 w-full rounded-md border bg-background px-3 py-2.5 font-mono text-base text-foreground outline-none focus:ring-2 focus:ring-ring sm:text-sm", second = "rounded-md border px-3 py-2.5 text-sm font-medium hover:bg-secondary disabled:opacity-40";
  return <><DialogTitle>{m?.symbol} {trade.side} {trade.lots}</DialogTitle><DialogDescription>Opened at {formatPrice(trade.entryPrice, digits)}. Now {profit === null ? "waiting for a price" : signed(profit)}.</DialogDescription>
    <div className="grid grid-cols-2 gap-3"><label className="text-xs text-muted-foreground">Stop loss: {hint(stop)}<input inputMode="decimal" value={stop} onChange={e => setStop(e.target.value)} placeholder="Off" className={box} /></label><label className="text-xs text-muted-foreground">Take profit: {hint(target)}<input inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} placeholder="Off" className={box} /></label></div>
    <div className="flex gap-2"><button type="button" disabled={busy} className="flex-1 rounded-md bg-primary py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-40" onClick={save}>Save</button><button type="button" disabled={busy} className={second} onClick={() => setStop(trade.entryPrice.toFixed(digits))}>Stop at entry</button></div>
    <div className="border-t pt-4"><p className="text-xs text-muted-foreground">Close how much?</p><div className="mt-2 grid grid-cols-4 gap-2" role="group" aria-label="Part to close">{[25, 50, 75, 100].map(n => <button key={n} type="button" aria-pressed={part === n} onClick={() => setPart(n)} className={cn("rounded-md border py-2 text-sm", part === n && "border-foreground bg-secondary font-semibold")}>{n === 100 ? "All" : `${n}%`}</button>)}</div>
      <div className="mt-3 flex gap-2"><button type="button" disabled={busy} className={cn(second, "flex-1")} onClick={() => void run(() => desk.close(trade.id, lots), `Closed ${lots} ${m?.symbol}.`)}>Close {lots} lots</button><button type="button" disabled={busy} className={second} onClick={() => void run(() => desk.reverse(trade.id), "Trade reversed.")}>Reverse</button></div></div></>;
}

function Deals({ desk, list, archived }: { desk: DemoDesk; list: Deal[]; archived: number }) {
  const [days, setDays] = useState(0), from = days ? Date.now() - days * 86_400_000 : 0, shown = [...list].filter(d => d.closedAt >= from).reverse(), f = historyFigures(shown), [limit, setLimit] = useState(50);
  if (!list.length) return <p className="grid min-h-[180px] place-items-center p-6 text-center text-sm text-muted-foreground">Closed trades appear here with your results.</p>;
  return <div><div className="flex gap-1 border-b px-3 py-2" role="group" aria-label="Period">{([[1, "24 hours"], [7, "7 days"], [30, "30 days"], [0, "All"]] as const).map(([d, l]) => <button key={l} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={cn("rounded-md px-2.5 py-1.5 text-xs font-medium", days === d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary")}>{l}</button>)}</div>
    <dl className="grid grid-cols-3 gap-px border-b bg-border text-xs sm:grid-cols-6">{([["Net result", signed(f.net), tone(f.net)], ["Trades", String(f.trades)], ["Win rate", f.winRate === null ? "—" : `${f.winRate.toFixed(0)}%`], ["Profit factor", f.profitFactor === null ? "—" : f.profitFactor.toFixed(2)], ["Best", signed(f.best), tone(f.best)], ["Worst", signed(f.worst), tone(f.worst)]] as [string, string, string?][]).map(([l, v, t]) => <div key={l} className="bg-card px-3 py-2"><dt className="text-muted-foreground">{l}</dt><dd className={cn("font-mono text-sm font-semibold tabular-nums", t)}>{v}</dd></div>)}</dl>
    <ul aria-label="Closed trades">{shown.slice(0, limit).map(d => <li key={d.id} className="flex items-start justify-between gap-3 border-b px-3 py-2.5"><span className="min-w-0"><span className="block text-sm font-semibold">{desk.marketOf(d.symbol)?.symbol ?? d.symbol} <span className="font-normal">{d.side} {d.lots}</span></span><span className="block font-mono text-xs text-muted-foreground">{formatPrice(d.entryPrice, desk.digitsOf(d.symbol))} → {formatPrice(d.exitPrice, desk.digitsOf(d.symbol))}</span><span className="block text-xs text-muted-foreground">{reasonText(d.reason)} · {time(d.closedAt)}</span></span><span className={cn("font-mono text-sm font-semibold tabular-nums", tone(d.netProfit))}>{signed(d.netProfit)}</span></li>)}</ul>
    {shown.length > limit && <button type="button" className="w-full py-3 text-sm underline" onClick={() => setLimit(n => n + 100)}>Show more</button>}
    {archived > 0 && <p className="px-3 py-3 text-xs text-muted-foreground">{archived} older trades are no longer listed. Their results are still in your balance.</p>}</div>;
}

function AccountPanel({ view, onRestart }: { view: DeskView; onRestart: () => void }) {
  const save = view.save!, rules = demoRules(save.plan), report = view.snapshot?.report, m = view.snapshot?.metrics, challenge = save.plan.mode === "challenge";
  const Bar = ({ label, text, share, danger }: { label: string; text: string; share: number; danger?: boolean }) => <div><div className="flex justify-between gap-3 text-sm"><span>{label}</span><span className="font-mono text-xs tabular-nums text-muted-foreground">{text}</span></div><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.max(0, Math.min(1, share)) * 100)}><div className={cn("h-full rounded-full", danger ? "bg-red-600" : "bg-foreground")} style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} /></div></div>;
  const daily = m ? save.state.dayStartBalance - m.equity : 0, dailyMax = m ? save.state.dayStartBalance - m.dailyLossFloor : 1, total = m ? rules.startingBalance - m.equity : 0, totalMax = m ? rules.startingBalance - m.maxLossFloor : 1;
  return <div className="mx-auto max-w-2xl space-y-6 p-4">
    <div><h2 className="text-lg font-semibold">{money(save.plan.size)} {challenge ? "practice challenge" : "free practice"}</h2><p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">{view.synced ? <><CheckCircle2 size={14} aria-hidden="true" />Saved to your FYNX login</> : <><CloudOff size={14} aria-hidden="true" />Saved on this device only for now</>}</p></div>
    {challenge && m && report && <div className="space-y-4 rounded-lg border p-4">
      {report.ready && <p className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">You met every objective of phase 1.</p>}
      <Bar label="Profit target" text={`${signed(report.profit)} of ${money(report.targetProfit ?? 0)}`} share={report.profit / (report.targetProfit || 1)} />
      <Bar label="Daily loss used" text={`${money(Math.max(0, daily))} of ${money(dailyMax)}`} share={daily / dailyMax} danger={daily / dailyMax > 0.7} />
      <Bar label="Maximum loss used" text={`${money(Math.max(0, total))} of ${money(totalMax)}`} share={total / totalMax} danger={total / totalMax > 0.7} />
      <Bar label="Trading days" text={`${report.tradingDays} of ${report.minTradingDays}`} share={report.tradingDays / report.minTradingDays} />
      <p className="text-xs text-muted-foreground">Your best day may be at most {report.consistencyLimit}% of your profit{report.bestDayShare !== null && report.profit > 0 ? `; it is ${report.bestDayShare}% now` : ""}. The daily limit restarts at 22:00 UTC.</p>
    </div>}
    <div className="flex flex-wrap gap-2"><Link to="/challenges" className="rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">See FYNX Funded challenges</Link><button type="button" className="inline-flex items-center gap-2 rounded-md border px-4 py-2.5 text-sm font-medium hover:bg-secondary" onClick={onRestart}><RotateCcw size={15} aria-hidden="true" />Start a new demo</button></div>
    <div className="space-y-2 border-t pt-4 text-xs leading-relaxed text-muted-foreground"><p>Stops, targets and limits are checked while this page is open. When you come back after closing it, the prices you missed are played through first. 24 less common forex pairs have one official price a day and are for charts only.</p><p>Prices come from {PRICE_SOURCES}. They can differ from a broker's prices. Demo results do not predict real results.</p></div>
  </div>;
}

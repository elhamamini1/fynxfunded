import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTheme } from 'next-themes';
import { Activity, ArrowDownRight, ArrowLeft, ChevronDown, LogOut, ArrowUpRight, BarChart3, CheckCircle2, Clock, History, Info, Layers, LineChart, ListOrdered, LockKeyhole, Mail, Newspaper, PauseCircle, CalendarClock, Minus, Pencil, Plus, RefreshCw, Search, ShieldAlert, Star, User, Wallet, X } from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';
import { useAuth } from '@/contexts/AuthContext';
import { fundedAccessCall } from '@/services/funded-access';
import { positionSizeLink } from '@/lib/positionSize';
import { formatCountdown, tradingDayStatus } from '@/lib/tradingDayClock';
import { accountEmailStatus } from './email-status';
import {
  CONTRACT_SIZE, DEFAULT_SYMBOL, FOREX_PAIRS, LOT_MAX, LOT_MIN, LOT_STEP, calculatorKind, findPair,
  loadFavorites, normalizeLots, pairLabel, pairName, saveFavorites, searchPairs, type ForexGroup, type ForexPair,
} from './instruments';
import { parsePips, protectionPrices, rulesInDollars, ticketBreakEven, ticketFigures, ticketPartialTake, type AccountRules } from './ticket';
import { orderCosts, weekdayName } from './costs';
import { reasonLabel } from './statement';
import { pairWeekendCutoff, weekendNote, weekendRule, weekendRuleText } from './weekend-close';
import { exposureRule, ticketExposure } from './exposure-limit';
import { exposureRuleText } from '@/engine/exposure';
import { stopOutNote, stopOutRuleText } from '@/engine/stop-out';
import { stopOutRule } from './stop-out';
import { ticketRiskRule, tradeRiskFromSnapshot } from './trade-risk';
import { tradeRiskRuleText } from '@/engine/trade-risk';
import { hedgeHold, hedgingOff, ticketHedge } from './hedging';
import { HEDGING_RULE_TEXT } from '@/engine/hedging';
import { TARGET_STOP_RULE_TEXT, targetStopNote } from '@/engine/target-stop';
import TicketRiskSize from './TicketRiskSize';
import TicketPresets from './TicketPresets';
import { pendingSideProblem } from './ticket-presets';
import StatementBar from './StatementBar';
import { engineLabel, useEngine, type EngineHandle } from './useEngine';
import { pausedSentence, pausedUntilText } from './paused';
import { pendingHold, waitingOrdersSentence } from './pending-hold';
import { newsBlocks, newsHoldSentence, newsNoteSentence, pairNews } from './news-windows';
import type { TradingGateway } from '@/engine/gateway';
import type { Snapshot } from '@/engine/venue';
import { profitUsd } from '@/engine/core';
import { livePositionProfit } from '@/engine/live-metrics';
import type { Deal, HistoryPage, InstrumentSpec, QuoteBook } from '@/engine/types';
import TvWidget from './TvWidget';
import FynxChart from '@/trade-chart/FynxChart';
import LiveGate, { PRICE_SOURCES, readChartConsent, saveChartConsent } from '@/trade-chart/LiveGate';
import { forexMarket, marketFromId } from '@/trade-chart/markets';
import type { Market } from '@/trade-chart/types';
import { accountLines } from './chart-lines';
import PositionEditor from './PositionEditor';
import OrderEditor from './OrderEditor';
import BulkClose from './BulkClose';
import { breakEvenPreview, parseBreakEven, parseDeviation, parseTrailing, trailingPreview } from './protection';
import ExpiryPicker from './ExpiryPicker';
import OcoPicker from './OcoPicker';
import { chosenLink, orderLabel } from './oco';
import { expiryAt, expiryLabel, expiryValue, type ExpiryChoice } from './expiry';
import TargetProgress from './TargetProgress';
import DailyStatement from './DailyStatement';
import { todayLow } from './daily-statement';
import { newlyWarned, warningKey, warningSentence } from './near-limit';
import ContractSpec from './ContractSpec';
import { dayHeading, daySentence, pairDay, percentLabel, pipsLabel, type DayView } from './day-range';
import AlertsPanel from './AlertsPanel';
import JournalPanel from './JournalPanel';
import ExposurePanel from './ExposurePanel';
import { firedSentence, newlyFired } from './alerts';
import { toast } from 'sonner';
import { spreadOf } from './contract-spec';
import { FOREX_HOURS, marketState } from '@/engine/hours';
import { closedSentence, localAt, pairMarket, untilLabel, useNow, type PairMarket } from './market-hours';
import type { GatewayStatus, QuoteStreamState } from '@/engine/gateway';
import { accountClosedSentence, metricsGaps } from './live-account';
import { tradeAccessError } from './account-limits';

interface Account {
  accountId: string; challengeId: string; orderId: string; platform: string; status: string;
  activationStatus: string; currentPhase: number; startingBalance: number; balance: number; equity: number;
  tradingEnabled: boolean; tradingHoldReason: string; access?: string; accountEmailStatus?: string;
  rules: AccountRules;
}
type Side = 'buy' | 'sell';
type MobileView = 'quotes' | 'chart' | 'trade' | 'history' | 'account';
type ToolTab = 'positions' | 'orders' | 'history' | 'exposure' | 'journal' | 'alerts' | 'account';

// Phone tabs share one page: start each tab at the top (wide screens show everything, so no scrolling).
const toTop = () => { if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 1023px)').matches) window.scrollTo({ top: 0 }); };
const money = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(n);
const GROUPS: (ForexGroup | 'Favorites' | 'All')[] = ['All', 'Favorites', 'Majors', 'Minors', 'Exotics'];

export default function TradeAccess({ gateway }: { gateway?: TradingGateway } = {}) {
  const { user, signOut } = useAuth(), uid = user?.userId;
  const { resolvedTheme } = useTheme(), dark = resolvedTheme !== 'light';
  const [params, setParams] = useSearchParams(), requested = params.get('account') || '';
  const [accounts, setAccounts] = useState<Account[]>([]), [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [refresh, setRefresh] = useState(0);
  const [errorKind, setErrorKind] = useState<'private' | 'signin' | 'other'>('other');
  const [loadedFor, setLoadedFor] = useState('');
  const selection = useRef('');
  const reload = useCallback(() => setRefresh(n => n + 1), []);

  // Account loading is unchanged from the previous portal: list, then open the selected account.
  useEffect(() => {
    let active = true;
    setLoading(true); setError(''); setErrorKind('other');
    const key = `${uid}:${requested}`;
    if (selection.current !== key) { setAccount(null); setAccounts([]); setLoadedFor(''); selection.current = key; }
    if (!uid) return;
    (async () => {
      const result = await fundedAccessCall<{ accounts: Account[] }>('fundedTradeAccess', { action: 'list' });
      if (!active) return;
      setAccounts(result.accounts); setLoadedFor(uid);
      const selected = requested || result.accounts[0]?.accountId;
      if (selected) {
        if (!result.accounts.some(a => a.accountId === selected)) throw Error('This account is not available under your current login. Use the FYNX account used at checkout.');
        const opened = await fundedAccessCall<Account>('fundedTradeAccess', { action: 'open', accountId: selected });
        if (active) setAccount(opened);
      }
    })().catch(e => { if (active) { const t = tradeAccessError(e); setError(t.message); setErrorKind(t.kind); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [uid, requested, refresh]);
  useEffect(() => {
    window.addEventListener('online', reload);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') reload(); }, 30000);
    return () => { window.removeEventListener('online', reload); window.clearInterval(timer); };
  }, [reload]);
  const visible = loadedFor === uid ? account : null;
  const engine = useEngine(visible?.accountId ?? null, gateway, { streamQuotes: true });
  // Price alerts that fire while the terminal is open pop up once; ones that fired earlier are only listed in the Alerts tab.
  const seenAlerts = useRef<{ account: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    const snap = engine.snapshot;
    if (!snap) return;
    const fired = snap.state.triggeredAlerts;
    if (seenAlerts.current?.account !== snap.state.accountId) { seenAlerts.current = { account: snap.state.accountId, ids: new Set((fired ?? []).map(a => a.id)) }; return; }
    for (const a of newlyFired(fired, seenAlerts.current.ids)) toast(`Price alert: ${firedSentence(a, findPair(a.symbol)?.digits ?? 5)}`, { description: a.note });
  }, [engine.snapshot]);
  // "Close to a loss limit" warnings that arrive while the terminal is open pop up once.
  const seenNear = useRef<{ account: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    const snap = engine.snapshot;
    if (!snap) return;
    const list = snap.state.nearWarnings;
    if (seenNear.current?.account !== snap.state.accountId) { seenNear.current = { account: snap.state.accountId, ids: new Set((list ?? []).map(warningKey)) }; return; }
    for (const w of newlyWarned(list, seenNear.current.ids)) toast(`Close to your ${w.limit === 'daily' ? 'daily' : 'maximum'} loss limit`, { description: warningSentence(w, ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) });
  }, [engine.snapshot]);

  // Terminal state
  const pair = findPair(params.get('symbol')) ?? findPair(DEFAULT_SYMBOL)!;
  const setSymbol = (symbol: string) => setParams(prev => { const next = new URLSearchParams(prev); next.set('symbol', symbol); next.delete('chart'); return next; }, { replace: true });
  // The chart can show any market; the order panel only trades the forex pair.
  const chartId = params.get('chart'), [picked, setPicked] = useState<Market | null>(null), [tvPair, setTvPair] = useState('');
  const chartMarket = useMemo(() => (chartId && (picked?.id === chartId ? picked : marketFromId(chartId))) || forexMarket(pair), [chartId, picked, pair]);
  const onPair = chartMarket.id === `FX:${pair.symbol}`;
  const showMarket = (m: Market) => {
    if (m.id.startsWith('FX:')) { setSymbol(m.id.slice(3)); return; }
    setPicked(m); setParams(prev => { const next = new URLSearchParams(prev); next.set('chart', m.id); return next; }, { replace: true });
  };
  const chartState = engine.snapshot?.state, chartLines = useMemo(() => (onPair ? accountLines(pair.symbol, chartState?.positions, chartState?.orders) : []), [onPair, pair.symbol, chartState]);
  const [live, setLive] = useState(readChartConsent);
  const [view, setView] = useState<MobileView>('chart');
  const [tool, setTool] = useState<ToolTab>('positions');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 1000); return () => window.clearInterval(t); }, []);
  const enableLive = () => { saveChartConsent(true); setLive(true); };
  const disableLive = () => { saveChartConsent(false); setLive(false); };

  const show = (v: MobileView) => `${view === v ? 'flex' : 'hidden'} lg:flex`;
  const rules = visible ? rulesInDollars(visible.startingBalance, visible.rules) : null;
  const market = marketState(FOREX_HOURS, now.getTime()), marketOpen = market.open, day = tradingDayStatus(now);
  const pairState = pairMarket(engine.status, pair.symbol, now.getTime());

  // Shown until this account can actually send orders (trading switched on and the server accepting them).
  const tradingLive = !!(visible?.tradingEnabled && engine.status?.execution);
  // Chart quick SELL/BUY: jump to the order panel with the review open for that side.
  const [quick, setQuick] = useState<{ side: Side; n: number } | null>(null);
  const quickTrade = (side: Side) => { setQuick(q => ({ side, n: (q?.n ?? 0) + 1 })); setView('trade'); toTop(); };
  const chartQuote = engine.snapshot?.quotes[pair.symbol];

  return <div className="fynx-terminal flex min-h-screen flex-col bg-background pb-[calc(4rem+env(safe-area-inset-bottom))] text-foreground antialiased lg:pb-0">
    {/* Top bar */}
    <header className="border-b bg-card">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <Link to="/trade" aria-label="FYNX Trade home" className="flex items-center gap-2 text-[17px] font-semibold tracking-tight"><span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-amber-300 to-amber-500 shadow-[0_0_20px_-6px_rgba(251,191,36,.7)]"><Activity size={16} strokeWidth={2.5} className="text-black" aria-hidden="true" /></span>FYNX <span className="font-normal text-muted-foreground">Trade</span></Link>
          {loadedFor === uid && accounts.length > 0 && <label className="hidden min-w-0 items-center gap-2 text-xs text-muted-foreground sm:flex"><span className="sr-only">Trading account</span>
            <select value={requested || accounts[0]?.accountId} onChange={e => setParams(prev => { const next = new URLSearchParams(prev); next.set('account', e.target.value); return next; })} className="max-w-[260px] truncate rounded-md border bg-background px-2 py-1.5 font-mono text-xs text-foreground">
              {accounts.map(a => <option key={a.accountId} value={a.accountId}>#{a.accountId.slice(-8)} · {money(a.startingBalance)} · {a.status}</option>)}
            </select></label>}
        </div>
        <div className="flex items-center gap-1 text-sm sm:gap-3">
          <span data-testid="engine-status" title={engine.status?.message} className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs md:inline-flex ${engine.status?.execution ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-secondary text-muted-foreground'}`}><span className={`h-1.5 w-1.5 rounded-full ${engine.status?.execution ? 'bg-emerald-500' : engine.status?.connected ? 'bg-amber-500' : 'bg-muted-foreground'}`} />{engineLabel(engine.status)}</span>
          <span className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs md:inline-flex ${marketOpen ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-secondary text-muted-foreground'}`} title={`Forex week: Sunday 17:00 to Friday 17:00 New York time (22:00 UTC, 21:00 in US summer). ${market.nextChange ? `${marketOpen ? 'Closes' : 'Opens'} ${localAt(market.nextChange)} your time.` : ''} Broker hours can differ.`}><span className={`h-1.5 w-1.5 rounded-full ${marketOpen ? 'bg-emerald-500' : 'bg-muted-foreground'}`} />Forex {marketOpen ? 'open' : 'closed'}</span>
          <span className="hidden items-center gap-1.5 text-xs text-muted-foreground xl:inline-flex" title="The daily loss limit restarts from the balance at 22:00 UTC"><Clock size={13} aria-hidden="true" />Daily reset in {formatCountdown(day.msUntilReset)}</span>
          <button disabled={loading} onClick={reload} aria-label="Refresh accounts" className="rounded-md p-2 hover:bg-secondary disabled:opacity-50"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /></button>
          <Link to="/dashboard" className="hidden items-center gap-1 rounded-md px-2 py-1.5 hover:bg-secondary sm:inline-flex"><ArrowLeft size={14} />Dashboard</Link>
          <ThemeToggle />
          <button aria-label="Sign out" className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 hover:bg-secondary" onClick={() => void signOut().catch(() => setError('Sign out could not finish. Try again.'))}><LogOut size={15} className="sm:hidden" aria-hidden="true" /><span className="hidden sm:inline">Sign out</span></button>
        </div>
      </div>
      <AccountStrip account={visible} loading={loading} snapshot={engine.snapshot} live={engine.liveFigures} />
    </header>

    {!tradingLive && <div className="flex items-start gap-2 border-b border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs sm:px-5" role="note" data-testid="trading-soon">
      <LockKeyhole size={14} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
      <p><span className="font-medium">Trading opens soon.</span> <span className="text-muted-foreground"><span className="hidden sm:inline">Prices, charts and the order panel are ready. </span>Order placement unlocks when FYNX switches on trading for your account; until then no order is sent.</span></p>
    </div>}
    {engine.status?.paused && <div data-testid="trading-paused" role="status" className="flex items-start gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs sm:px-5">
      <PauseCircle size={14} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
      <p><span className="font-medium">New trading is paused by FYNX.</span> <span className="text-muted-foreground">{engine.status.paused.reason} {pausedUntilText(engine.status.paused, now.getTime())} Your open trades, stops and loss limits keep working; you can still close trades and cancel orders. New orders and changes are refused until trading resumes. {waitingOrdersSentence(engine.status.paused.holdPending, 'pause')}</span></p>
    </div>}
    {error && errorKind === 'private' && <div role="status" className="border-b border-sky-500/40 bg-sky-500/5 px-3 py-2 text-sm sm:px-5"><p className="font-medium">{error}</p><p className="mt-1 text-muted-foreground">Testers sign in with their FYNX email and password. <button type="button" className="underline" onClick={() => void signOut().catch(() => setError('Sign out could not finish. Try again.'))}>Sign out and sign in again</button> · <Link className="underline" to="/dashboard/support">Contact support</Link></p></div>}
    {error && errorKind !== 'private' && <div role="alert" className="border-b border-red-500/40 bg-red-500/5 px-3 py-2 text-sm sm:px-5">{error} <Link className="underline" to="/dashboard/support">Contact support</Link></div>}

    {/* Workspace */}
    <main className="grid flex-1 gap-px bg-border lg:grid-cols-[300px_minmax(0,1fr)_330px] xl:grid-cols-[320px_minmax(0,1fr)_340px] lg:grid-rows-[minmax(520px,1fr)_auto]">
      <section className={`${show('quotes')} min-h-0 flex-col bg-card lg:row-span-2`} aria-label="Market watch">
        <MarketWatch selected={pair} status={engine.status} quotes={engine.snapshot?.quotes} stream={engine.quoteStream} now={now.getTime()} onSelect={p => { setSymbol(p.symbol); setView('chart'); }} />
      </section>

      <section className={`${show('chart')} min-w-0 flex-col bg-card`} aria-label="Chart">
        {live ? <h1 className="sr-only">{onPair ? pairLabel(pair) : chartMarket.symbol}</h1>
          : <div className="border-b px-3 py-2"><h1 className="text-lg font-semibold leading-tight">{pairLabel(pair)}</h1><p className="truncate text-xs text-muted-foreground">{pairName(pair)} · {pair.group}</p></div>}
        {onPair || !live
          ? <QuoteBar pair={pair} quote={chartQuote} quotes={engine.snapshot?.quotes} status={engine.status} onTrade={quickTrade} />
          : <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b px-3 py-2 text-xs" data-testid="view-only-market"><span><span className="font-medium">{chartMarket.symbol} is view only.</span> <span className="text-muted-foreground">The order panel stays on {pairLabel(pair)}.</span></span><button type="button" className="font-medium underline underline-offset-2" onClick={() => setSymbol(pair.symbol)}>Back to {pairLabel(pair)}</button></div>}
        <div className="relative min-h-[66vh] flex-1 lg:min-h-[480px]">
          {!live ? <LiveGate onAllow={enableLive} />
            : tvPair === pair.symbol && onPair
              ? <div className="absolute inset-0 flex flex-col"><div className="flex shrink-0 items-center justify-between gap-3 border-b px-3 py-2 text-xs"><span className="text-muted-foreground">{pairLabel(pair)} on TradingView</span><button type="button" className="font-medium underline underline-offset-2" onClick={() => setTvPair('')}>Back to the FYNX chart</button></div>
                <TvWidget key={`chart-${pair.symbol}-${dark}`} title={`${pairLabel(pair)} chart`} script="advanced-chart" className="min-h-0 flex-1" config={{ autosize: true, symbol: pair.tvSymbol, interval: '15', timezone: 'Etc/UTC', theme: dark ? 'dark' : 'light', style: '1', locale: 'en', allow_symbol_change: false, hide_side_toolbar: false, calendar: false, support_host: 'https://www.tradingview.com' }} /></div>
              : <FynxChart market={chartMarket} onMarket={showMarket} dark={dark} lines={chartLines} onOtherChart={onPair ? () => setTvPair(pair.symbol) : undefined} />}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1.5 text-[11px] text-muted-foreground">
          <span title={`Prices from ${PRICE_SOURCES}`}>Chart prices come from public markets. They are for display only and don't fill orders or change your balance.</span>
          {live && <button className="underline" onClick={disableLive}>Turn off live prices</button>}
        </div>
      </section>

      <section className={`${show('trade')} min-h-0 flex-col bg-card lg:row-span-2`} aria-label="Order panel">
        <OrderTicket key={pair.symbol} pair={pair} account={visible} dailyLossAmount={rules?.dailyLossAmount ?? null} market={pairState} now={now.getTime()} engine={engine} quick={quick} />
      </section>

      <section className={`${view === 'trade' || view === 'history' || view === 'account' ? 'flex' : 'hidden'} min-w-0 flex-col bg-card lg:flex`} aria-label="Terminal">
        <Toolbox engine={engine} pair={pair} now={now.getTime()} tab={view === 'account' ? 'account' : view === 'trade' && tool === 'account' ? 'positions' : tool} setTab={t => { setTool(t); if (view !== 'account' && t === 'account') setView('account'); else if (view === 'account' && t !== 'account') setView('history'); }}
          account={visible} accounts={accounts} loading={loading} rules={rules} loadedFor={loadedFor === uid} requested={requested}
          onSelectAccount={id => setParams(prev => { const next = new URLSearchParams(prev); next.set('account', id); return next; })} />
      </section>
    </main>

    {/* Phone navigation, like the MT5 app */}
    <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="Terminal sections">
      {([['quotes', 'Quotes', ListOrdered], ['chart', 'Chart', LineChart], ['trade', 'Trade', BarChart3], ['history', 'History', History], ['account', 'Account', User]] as const).map(([id, label, Icon]) => {
        const open = engine.snapshot?.state.positions.length ?? 0;
        return <button key={id} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => { setView(id); if (id === 'history') setTool('history'); else if (id === 'trade' && (tool === 'account' || tool === 'history')) setTool('positions'); toTop(); }} className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] ${view === id ? 'font-semibold text-primary' : 'text-muted-foreground'}`}>
          {view === id && <span className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-primary" aria-hidden="true" />}
          <span className="relative"><Icon size={19} aria-hidden="true" />{id === 'trade' && open > 0 && <span className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground" aria-label={`${open} open`}>{open}</span>}</span>{label}</button>;
      })}
    </nav>
  </div>;
}

/** Chart header strip: the trading server's bid/ask for the pair, one-tap SELL/BUY into the order panel, and today's range. */
function QuoteBar({ pair, quote, quotes, status, onTrade }: { pair: ForexPair; quote?: { bid: number; ask: number; time?: number }; quotes?: QuoteBook | null; status?: GatewayStatus | null; onTrade: (side: Side) => void }) {
  const spread = spreadOf(pair, quote, quotes);
  const day = pairDay(status, pair, quote && quote.time !== undefined ? { bid: quote.bid, time: quote.time } : null);
  const btn = 'flex min-w-0 flex-1 flex-col items-center rounded-md px-2 py-1.5 font-semibold text-white transition active:scale-[.98]';
  return <div className="border-b px-3 py-2" data-testid="quote-bar">
    <div className="flex items-stretch gap-2">
      <button type="button" onClick={() => onTrade('sell')} aria-label={`Sell ${pair.symbol}`} className={`${btn} bg-red-600 hover:bg-red-700`}><span className="text-[10px] uppercase tracking-wider opacity-80">Sell</span><span className="font-mono text-sm tabular-nums">{quote ? quote.bid.toFixed(pair.digits) : '—'}</span></button>
      <div className="flex shrink-0 flex-col items-center justify-center px-1 text-center"><span className="text-[10px] uppercase tracking-wider text-muted-foreground">Spread</span><span className="font-mono text-xs tabular-nums">{spread ? spread.pips.toFixed(1) : '—'}</span></div>
      <button type="button" onClick={() => onTrade('buy')} aria-label={`Buy ${pair.symbol}`} className={`${btn} bg-blue-600 hover:bg-blue-700`}><span className="text-[10px] uppercase tracking-wider opacity-80">Buy</span><span className="font-mono text-sm tabular-nums">{quote ? quote.ask.toFixed(pair.digits) : '—'}</span></button>
    </div>
    {day && <DayRangeStrip pair={pair} day={day} />}
  </div>;
}

/** Today's low–high with the bid's place in it and the change from yesterday's close, from the trading server's prices. */
function DayRangeStrip({ pair, day }: { pair: ForexPair; day: DayView }) {
  const sentence = daySentence(pair, day);
  const up = (day.change?.price ?? 0) > 0, down = (day.change?.price ?? 0) < 0;
  return <div className="mt-2 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-0.5 text-[11px]" data-testid="day-range" data-complete={day.complete ? 'true' : 'false'} data-final={day.final ? 'true' : 'false'} title={sentence}>
    <span className="col-span-3 flex flex-wrap items-baseline justify-between gap-x-2 text-muted-foreground">
      <span className="uppercase tracking-wider text-[10px]" data-testid="day-heading">{dayHeading(day)} · range {day.rangePips.toFixed(1)} pips</span>
      {day.change
        ? <span data-testid="day-change" className={`font-mono font-semibold tabular-nums ${up ? 'text-emerald-600 dark:text-emerald-400' : down ? 'text-red-500' : 'text-foreground'}`}>{pipsLabel(day.change.pips)} · {percentLabel(day.change.percent)}</span>
        : <span data-testid="day-change-missing">{day.final ? 'Change: not known' : 'Change: waiting for a full day'}</span>}
    </span>
    <span className="font-mono tabular-nums text-muted-foreground"><span className="sr-only">Low </span>{day.low.toFixed(pair.digits)}</span>
    <span className="relative h-1.5 rounded-full bg-secondary" aria-hidden="true"><span className="absolute top-1/2 h-3 w-1 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-primary" style={{ left: `${(day.position * 100).toFixed(1)}%` }} /></span>
    <span className="font-mono tabular-nums text-muted-foreground"><span className="sr-only">High </span>{day.high.toFixed(pair.digits)}</span>
    <span className="sr-only">{sentence}</span>
  </div>;
}

function AccountStrip({ account, loading, snapshot, live = false }: { account: Account | null; loading: boolean; snapshot: Snapshot | null; live?: boolean }) {
  const m = snapshot?.metrics;
  const gaps = m ? metricsGaps(m) : null;
  const tone = (v: number) => (v < 0 ? 'text-red-500' : v > 0 ? 'text-emerald-500' : '');
  const wait = 'Waiting…';
  const eq = !!gaps?.equityKnown, mg = eq && !!gaps?.marginKnown;
  // Optional margin stop out: a note while the margin level is close to (or at) the level.
  const stopOut = m && mg ? stopOutNote(m.marginLevel, stopOutRule(snapshot)) : null;
  const items: [string, string, string?][] = m
    ? [['Balance', money(m.balance)], ['Equity', eq ? money(m.equity) : wait], ['Floating P/L', eq ? money(m.floatingProfit) : wait, eq ? tone(m.floatingProfit) : ''], ['Margin', gaps?.marginKnown ? money(m.margin) : wait], ['Free margin', mg ? money(m.freeMargin) : wait], ['Margin level', !mg ? wait : m.marginLevel === null ? '—' : `${m.marginLevel.toFixed(0)}%`], ['Room to loss limit', eq ? money(m.roomToFloor) : wait, eq && m.roomToFloor < 0 ? 'text-red-500' : '']]
    : account
      ? [['Balance', money(account.balance)], ['Equity', money(account.equity)], ['Floating P/L', money(account.equity - account.balance), tone(account.equity - account.balance)], ['Margin', money(0)], ['Free margin', money(account.equity)], ['Stage', `Phase ${account.currentPhase}`]]
      : [['Balance', '—'], ['Equity', '—'], ['Floating P/L', '—'], ['Margin', '—'], ['Free margin', '—'], ['Stage', loading ? 'Loading…' : 'No account']];
  return <div className="border-t">
    <dl className="flex gap-px overflow-x-auto bg-border text-xs" aria-label="Account summary" data-live={live ? 'true' : 'false'}>
      {items.map(([label, value, t]) => <div key={label} className="min-w-[100px] flex-1 bg-card px-3 py-1.5 sm:min-w-[110px]"><dt className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}{live && LIVE_FIGURES.has(label) && <span data-testid="live-figure" title="Moves with the live prices between account refreshes. The trading server checks your limits and margin on its own prices." className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 align-middle" aria-hidden="true" />}</dt><dd className={`font-mono text-sm font-semibold tabular-nums ${t ?? ''}`}>{value}</dd></div>)}
    </dl>
    {live && <p className="sr-only" data-testid="live-figures-note">Equity, open profit and margin move with the live prices between account refreshes.</p>}
    {stopOut && <p role="status" data-testid="stop-out-note" className={`px-3 py-1 text-[11px] ${stopOut.reached ? 'bg-red-500/10 text-red-600 dark:text-red-400' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>{stopOut.text}</p>}
    {gaps?.message && <p role="status" data-testid="strip-prices-missing" className="bg-amber-500/10 px-3 py-1 text-[11px] text-amber-700 dark:text-amber-300">{gaps.message}</p>}
  </div>;
}

/** Account strip figures that move with streamed prices (balance only changes when a trade closes). */
const LIVE_FIGURES = new Set(['Equity', 'Floating P/L', 'Margin', 'Free margin', 'Margin level', 'Room to loss limit']);

/** Whether prices tick live from the server's stream or refresh with the account every few seconds. */
function StreamBadge({ state }: { state: QuoteStreamState }) {
  const live = state === 'live';
  const text = live ? 'Live' : state === 'connecting' || state === 'retrying' ? 'Connecting…' : 'Every 2 s';
  const title = live ? 'Prices arrive from the trading server as they change.' : state === 'off' ? 'Prices refresh with your account every 2 seconds.' : 'Reconnecting to the live price stream; prices refresh every 2 seconds meanwhile.';
  return <span data-testid="quote-stream" data-state={state} title={title} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 ${live ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-secondary'}`}><span className={`h-1.5 w-1.5 rounded-full ${live ? 'animate-pulse bg-emerald-500' : 'bg-muted-foreground'}`} aria-hidden="true" />{text}<span className="sr-only">{live ? ' prices' : ' price refresh'}</span></span>;
}

function MarketWatch({ selected, onSelect, status, quotes, stream = 'off', now }: { selected: ForexPair; onSelect: (p: ForexPair) => void; status: GatewayStatus | null; quotes?: QuoteBook | null; stream?: QuoteStreamState; now: number }) {
  const [query, setQuery] = useState(''), [group, setGroup] = useState<(typeof GROUPS)[number]>('All');
  const [specFor, setSpecFor] = useState<ForexPair | null>(null);
  const [favorites, setFavorites] = useState<string[]>(loadFavorites);
  const toggleFavorite = (symbol: string) => setFavorites(prev => { const next = prev.includes(symbol) ? prev.filter(s => s !== symbol) : [...prev, symbol]; saveFavorites(next); return next; });
  const list = useMemo(() => {
    const base = group === 'All' ? FOREX_PAIRS : group === 'Favorites' ? FOREX_PAIRS.filter(p => favorites.includes(p.symbol)) : FOREX_PAIRS.filter(p => p.group === group);
    return searchPairs(base, query);
  }, [group, favorites, query]);
  // Tick direction per pair since the last price, for the up/down colour like MT5.
  const last = useRef<Record<string, number>>({}), dir = useRef<Record<string, 1 | -1>>({});
  if (quotes) for (const [sym, q] of Object.entries(quotes)) { const prev = last.current[sym]; if (prev !== undefined && q.bid !== prev) dir.current[sym] = q.bid > prev ? 1 : -1; last.current[sym] = q.bid; }
  const priced = !!quotes && Object.keys(quotes).length > 0;
  return <>
    <div className="border-b px-3 pb-2 pt-3">
      <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Market Watch</h2><span className="flex items-center gap-2 text-[11px] text-muted-foreground">{priced && <StreamBadge state={stream} />}{FOREX_PAIRS.length} forex pairs</span></div>
      <label className="mt-2 flex items-center gap-2 rounded-md border bg-background px-2"><Search size={14} className="text-muted-foreground" aria-hidden="true" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search EUR, yen, GBP/JPY…" aria-label="Search forex pairs" className="w-full bg-transparent py-1.5 text-sm outline-none" />{query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')}><X size={14} /></button>}</label>
      <div className="mt-2 flex gap-1 overflow-x-auto" role="group" aria-label="Pair groups">
        {GROUPS.map(g => <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)} className={`shrink-0 rounded px-2 py-1 text-xs ${group === g ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary'}`}>{g === 'Favorites' ? `★ ${favorites.length}` : g}</button>)}
      </div>
    </div>
    <div className="grid grid-cols-[1fr_auto_auto_auto] gap-2 border-b px-3 py-1 text-[10px] uppercase tracking-wider text-muted-foreground"><span>Symbol</span>{priced ? <span className="grid w-[132px] grid-cols-2 text-right"><span>Bid</span><span>Ask</span></span> : <span>Pip</span>}<span className="w-6" /><span className="w-6" /></div>
    <ul className="min-h-0 flex-1 overflow-y-auto lg:max-h-[calc(100vh-230px)]" data-testid="market-watch">
      {list.map(p => {
        const active = p.symbol === selected.symbol, fav = favorites.includes(p.symbol);
        const m = pairMarket(status, p.symbol, now), special = !m.open && m.reason && m.reason !== 'Outside trading hours' ? m.reason : '';
        return <li key={p.symbol} className={`grid grid-cols-[1fr_auto_auto_auto] items-center gap-2 border-b border-border/50 px-3 ${active ? 'bg-primary/10' : 'hover:bg-secondary/60'}`}>
          <button type="button" onClick={() => onSelect(p)} aria-current={active ? 'true' : undefined} className="min-w-0 py-2 text-left">
            <span className="flex items-center gap-1.5 font-mono text-sm font-semibold">{p.symbol}{(() => { const n = pairNews(status, p, now); const soon = n.active ?? (n.upcoming[0] && n.upcoming[0].from - now <= 15 * 60_000 ? n.upcoming[0] : null); return soon && m.open ? <span data-testid={`news-${p.symbol}`} title={newsNoteSentence(n, p.symbol, now) ?? undefined} className={`inline-flex items-center gap-0.5 rounded px-1 py-px font-sans text-[10px] font-normal ${n.active && n.enforce ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-secondary text-muted-foreground'}`}><Newspaper size={9} aria-hidden="true" />{n.active ? 'News now' : 'News soon'}</span> : null; })()}{!m.open && <span data-testid={`closed-${p.symbol}`} title={closedSentence(p.symbol, m, now)} className="inline-flex items-center gap-0.5 rounded bg-secondary px-1 py-px font-sans text-[10px] font-normal text-muted-foreground"><LockKeyhole size={9} aria-hidden="true" />{special || 'Closed'}</span>}</span>
            <span className="block truncate text-[11px] text-muted-foreground">{pairName(p)}</span>
          </button>
          {priced ? (() => { const q = quotes?.[p.symbol], d = dir.current[p.symbol], tone = d === 1 ? 'text-blue-500' : d === -1 ? 'text-red-500' : ''; const sp = spreadOf(p, q, quotes); return <button type="button" tabIndex={-1} onClick={() => onSelect(p)} className="grid w-[132px] grid-cols-2 gap-x-1 text-right font-mono text-[13px] font-semibold tabular-nums" data-testid={`watch-price-${p.symbol}`}><span className={tone}>{q ? q.bid.toFixed(p.digits) : '—'}</span><span className={tone}>{q ? q.ask.toFixed(p.digits) : '—'}</span><span className="col-span-2 text-[10px] font-normal text-muted-foreground">{sp ? `spread ${sp.pips.toFixed(1)}` : `pip ${p.pipSize}`}{(() => { const dv = pairDay(status, p, q); if (!dv?.change) return null; const c = dv.change.price; return <> · <span data-testid={`watch-change-${p.symbol}`} title={dv.final ? `Market closed: change on the last trading day against the day before's last bid (${dv.prevClose?.toFixed(p.digits)}), from the trading server's prices` : `Change today against yesterday's last bid (${dv.prevClose?.toFixed(p.digits)}), from the trading server's prices`} className={c > 0 ? 'text-emerald-600 dark:text-emerald-400' : c < 0 ? 'text-red-500' : ''}>{percentLabel(dv.change.percent)}</span></>; })()}</span></button>; })()
            : <span className="font-mono text-[11px] text-muted-foreground">{p.pipSize}</span>}
          <button type="button" onClick={() => setSpecFor(p)} aria-label={`Contract specification for ${p.symbol}`} data-testid={`watch-spec-${p.symbol}`} className="grid h-6 w-6 place-items-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"><Info size={14} aria-hidden="true" /></button>
          <button type="button" onClick={() => toggleFavorite(p.symbol)} aria-pressed={fav} aria-label={`${fav ? 'Remove' : 'Add'} ${p.symbol} ${fav ? 'from' : 'to'} favourites`} className="grid h-6 w-6 place-items-center"><Star size={14} className={fav ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground'} /></button>
        </li>;
      })}
      {!list.length && <li className="p-4 text-sm text-muted-foreground">{group === 'Favorites' && !query ? 'Tap the star next to a pair to keep it here.' : 'No pair matches your search.'}</li>}
    </ul>
    {specFor && <ContractSpec pair={specFor} status={status} quotes={quotes} market={pairMarket(status, specFor.symbol, now)} now={now} open onOpenChange={o => { if (!o) setSpecFor(null); }} trigger={false} />}
  </>;
}

/** Optional trailing stop in the order ticket, with where it starts for this entry. */
function TicketTrailing({ pair, text, onText, type, entry, quote }: { pair: ForexPair; text: string; onText: (v: string) => void; type: 'market' | 'limit' | 'stop'; entry: string; quote?: { bid: number; ask: number } }) {
  const t = parseTrailing(text);
  const ref = type === 'market' ? null : Number(entry.replace(',', '.'));
  const fmt = (v: number) => v.toFixed(pair.digits);
  const pre = (side: Side, at: number | undefined) => t.ok && t.value !== null && at !== undefined && Number.isFinite(at) && at > 0 ? fmt(trailingPreview(pair, side, at, undefined, t.value, null).startsAt) : null;
  const buyAt = pre('buy', type === 'market' ? quote?.ask : ref ?? undefined), sellAt = pre('sell', type === 'market' ? quote?.bid : ref ?? undefined);
  return <div>
    <label htmlFor="ticket-trailing" className="text-xs text-muted-foreground">Trailing stop (pips)</label>
    <div className="mt-1 flex items-stretch gap-1">
      <input id="ticket-trailing" inputMode="decimal" value={text} onChange={e => onText(e.target.value)} placeholder="Off" aria-invalid={!t.ok} aria-describedby="ticket-trailing-help" className="w-full rounded-md border bg-background px-2.5 py-2 font-mono text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring" />
      {['15', '30'].map(v => <button key={v} type="button" onClick={() => onText(text === v ? '' : v)} aria-pressed={text === v} aria-label={`Trailing stop ${v} pips`} className={`rounded border px-2 font-mono text-xs ${text === v ? 'border-primary bg-primary/10' : 'hover:bg-secondary'}`}>{v}</button>)}
    </div>
    <p id="ticket-trailing-help" data-testid="ticket-trailing-help" className={`mt-1 text-[11px] ${t.ok ? 'text-muted-foreground' : 'text-red-500'}`}>
      {t.ok === false ? t.error
        : t.value === null ? 'Off. With a distance, the trading server moves your stop behind the price once the trade is that far in profit, even with this page closed.'
        : `Starts ${t.value} pips in profit with the stop at break-even, then follows the price and never moves back.${buyAt && sellAt ? ` From ${type === 'market' ? 'the current price' : 'this order price'} it starts at ${buyAt} on a buy, ${sellAt} on a sell.` : ''}${type !== 'market' ? ' Applied when the order fills.' : ''}`}
    </p>
  </div>;
}

/** Optional partial take profit in the order ticket: close part of the trade a number of pips in profit. */
function TicketPartial({ pair, pipsText, onPips, lotsText, onLots, breakEven, onBreakEven, orderLots, type, entry, quote, errors }: { pair: ForexPair; pipsText: string; onPips: (v: string) => void; lotsText: string; onLots: (v: string) => void; breakEven: boolean; onBreakEven: (v: boolean) => void; orderLots: number | null; type: 'market' | 'limit' | 'stop'; entry: string; quote?: { bid: number; ask: number }; errors: string[] }) {
  const pips = parsePips(pipsText), lots = lotsText.trim() ? Number(lotsText.trim().replace(',', '.')) : null;
  const ref = (side: Side) => (type === 'market' ? (side === 'buy' ? quote?.ask : quote?.bid) : Number(entry.replace(',', '.')));
  const at = (side: Side) => { const r = ref(side); return pips !== null && r !== undefined && Number.isFinite(r) && r > 0 ? (r + (side === 'buy' ? 1 : -1) * pips * pair.pipSize).toFixed(pair.digits) : null; };
  const buyAt = at('buy'), sellAt = at('sell');
  const half = orderLots !== null && orderLots > 0.01 ? Math.floor((orderLots / 2) * 100) / 100 : null;
  const rest = orderLots !== null && lots !== null && Number.isFinite(lots) ? Math.round((orderLots - lots) * 100) / 100 : null;
  const input = 'w-full min-w-0 rounded-md border bg-background px-2.5 py-2 font-mono text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring';
  return <fieldset className="min-w-0" data-testid="ticket-partial">
    <legend className="text-xs text-muted-foreground">Partial take profit (close part at a first target)</legend>
    <div className="mt-1 grid grid-cols-2 gap-1">
      <div className="min-w-0"><label htmlFor="ticket-partial-pips" className="sr-only">Partial take profit, pips in profit</label><input id="ticket-partial-pips" inputMode="decimal" value={pipsText} onChange={e => onPips(e.target.value)} placeholder="Pips" aria-invalid={errors.length > 0} aria-describedby="ticket-partial-help" className={input} /></div>
      <div className="min-w-0"><label htmlFor="ticket-partial-lots" className="sr-only">Lots to close at the partial take profit</label><input id="ticket-partial-lots" inputMode="decimal" value={lotsText} onChange={e => onLots(e.target.value)} placeholder="Lots" aria-invalid={errors.length > 0} aria-describedby="ticket-partial-help" className={input} /></div>
    </div>
    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
      {half !== null && <button type="button" onClick={() => onLots(half.toFixed(2))} aria-pressed={lots === half} className={`rounded border px-2 py-0.5 ${lots === half ? 'border-primary bg-primary/10' : 'hover:bg-secondary'}`}>Half ({half.toFixed(2)} lots)</button>}
      <label className="flex items-center gap-1.5 text-muted-foreground"><input type="checkbox" checked={breakEven} onChange={e => onBreakEven(e.target.checked)} /> Then stop to break-even</label>
      {(pipsText || lotsText) && <button type="button" onClick={() => { onPips(''); onLots(''); }} className="rounded border px-2 py-0.5 hover:bg-secondary">Clear</button>}
    </div>
    <p id="ticket-partial-help" data-testid="ticket-partial-help" className={`mt-1 text-[11px] ${errors.length ? 'text-red-500' : 'text-muted-foreground'}`}>
      {errors.length ? errors.join(' ')
        : pips === null || lots === null ? 'Off. With pips and lots, the trading server closes that part once the trade is that far in profit, even with this page closed.'
        : <>Closes {lots.toFixed(2)} lots {pips} pips in profit{buyAt && sellAt ? ` (${buyAt} on a buy, ${sellAt} on a sell${type === 'market' ? ' from the current price' : ''})` : ''}{rest !== null && rest > 0 ? `; ${rest.toFixed(2)} lots stay open` : ''}{breakEven ? ' with the stop moved to the entry price' : ''}.{type !== 'market' ? ' Applied when the order fills.' : ''}</>}
    </p>
  </fieldset>;
}

/** Optional automatic break-even in the order ticket: move the stop to the entry once the trade is that far in profit. */
function TicketBreakEven({ pair, pipsText, onPips, lockText, onLock, type, entry, quote, pipValue, errors }: { pair: ForexPair; pipsText: string; onPips: (v: string) => void; lockText: string; onLock: (v: string) => void; type: 'market' | 'limit' | 'stop'; entry: string; quote?: { bid: number; ask: number }; pipValue: number | null; errors: string[] }) {
  const parsed = parseBreakEven(pipsText, lockText), draft = parsed.ok && parsed.value && parsed.value.lockPips < parsed.value.pips ? parsed.value : null;
  const ref = (side: Side) => (type === 'market' ? (side === 'buy' ? quote?.ask : quote?.bid) : Number(entry.replace(',', '.')));
  const at = (side: Side) => { const r = ref(side); return draft && r !== undefined && Number.isFinite(r) && r > 0 ? breakEvenPreview(pair, side, r, draft) : null; };
  const buy = at('buy'), sell = at('sell');
  const input = 'w-full min-w-0 rounded-md border bg-background px-2.5 py-2 font-mono text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring';
  return <fieldset className="min-w-0" data-testid="ticket-break-even">
    <legend className="text-xs text-muted-foreground">Automatic break-even (stop to the entry once in profit)</legend>
    <div className="mt-1 grid grid-cols-2 gap-1">
      <div className="min-w-0"><label htmlFor="ticket-be-pips" className="sr-only">Automatic break-even, pips in profit that move the stop</label><input id="ticket-be-pips" inputMode="decimal" value={pipsText} onChange={e => onPips(e.target.value)} placeholder="At +pips" aria-invalid={errors.length > 0} aria-describedby="ticket-be-help" className={input} /></div>
      <div className="min-w-0"><label htmlFor="ticket-be-lock" className="sr-only">Pips of profit to lock in</label><input id="ticket-be-lock" inputMode="decimal" value={lockText} onChange={e => onLock(e.target.value)} placeholder="Lock 0" aria-invalid={errors.length > 0} aria-describedby="ticket-be-help" className={input} /></div>
    </div>
    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
      {['10', '20'].map(v => <button key={v} type="button" onClick={() => onPips(pipsText === v ? '' : v)} aria-pressed={pipsText === v} aria-label={`Automatic break-even at ${v} pips in profit`} className={`rounded border px-2 py-0.5 font-mono ${pipsText === v ? 'border-primary bg-primary/10' : 'hover:bg-secondary'}`}>+{v}</button>)}
      {(pipsText || lockText) && <button type="button" onClick={() => { onPips(''); onLock(''); }} className="rounded border px-2 py-0.5 hover:bg-secondary">Clear</button>}
    </div>
    <p id="ticket-be-help" data-testid="ticket-be-help" className={`mt-1 text-[11px] ${errors.length ? 'text-red-500' : 'text-muted-foreground'}`}>
      {errors.length ? errors.join(' ')
        : !draft ? 'Off. With a profit in pips, the trading server moves your stop loss to the entry once the trade gets there, even with this page closed.'
        : <>Once the trade is {draft.pips} pips in profit, the stop moves to {draft.lockPips ? `the entry + ${draft.lockPips} pips` : 'the entry'}{buy && sell ? ` (buy: at ${buy.triggerAt.toFixed(pair.digits)} the stop goes to ${buy.stopAt.toFixed(pair.digits)}; sell: at ${sell.triggerAt.toFixed(pair.digits)} to ${sell.stopAt.toFixed(pair.digits)}${type === 'market' ? ', from the current price' : ''})` : ''}{draft.lockPips && pipValue !== null ? `, locking in about ${money(Math.round(pipValue * draft.lockPips * 100) / 100)}` : ''}. It happens once.{type !== 'market' ? ' Applied when the order fills, counted from the fill.' : ''}</>}
    </p>
  </fieldset>;
}

/** Market orders: optional price protection (largest move against the trader between Confirm and the fill). */
function TicketDeviation({ pair, text, onText }: { pair: ForexPair; text: string; onText: (v: string) => void }) {
  const d = parseDeviation(text);
  const pipText = pair.pipSize.toFixed(pair.digits - 1);
  return <div>
    <label htmlFor="ticket-deviation" className="text-xs text-muted-foreground">Price protection (pips)</label>
    <div className="mt-1 flex items-stretch gap-1">
      <input id="ticket-deviation" inputMode="decimal" value={text} onChange={e => onText(e.target.value)} placeholder="Off" aria-invalid={!d.ok} aria-describedby="ticket-deviation-help" className="w-full rounded-md border bg-background px-2.5 py-2 font-mono text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring" />
      {['0', '1', '3'].map(v => <button key={v} type="button" onClick={() => onText(text === v ? '' : v)} aria-pressed={text === v} aria-label={`Price protection ${v} pips`} className={`rounded border px-2 font-mono text-xs ${text === v ? 'border-primary bg-primary/10' : 'hover:bg-secondary'}`}>{v}</button>)}
    </div>
    <p id="ticket-deviation-help" data-testid="ticket-deviation-help" className={`mt-1 text-[11px] ${d.ok ? 'text-muted-foreground' : 'text-red-500'}`}>
      {d.ok === false ? d.error
        : d.value === null ? 'Off: the order fills at the price on the trading server when it arrives, even if it moved since you pressed Confirm.'
        : d.value === 0 ? 'Fills only at the price you see when you press Confirm, or better. If it moved against you, nothing is opened.'
        : `Fills only if the price moved no more than ${d.value} pips (${(d.value * pair.pipSize).toFixed(pair.digits)}) against you after Confirm; one pip is ${pipText}. A better price always fills.`}
    </p>
  </div>;
}

function OrderTicket({ pair, account, dailyLossAmount, market, now, engine, quick }: { pair: ForexPair; account: Account | null; dailyLossAmount: number | null; market: PairMarket; now: number; engine: EngineHandle; quick?: { side: Side; n: number } | null }) {
  const marketOpen = market.open;
  const [lotsText, setLotsText] = useState('0.10'), [type, setType] = useState<'market' | 'limit' | 'stop'>('market');
  const [entry, setEntry] = useState(''), [slText, setSlText] = useState(''), [tpText, setTpText] = useState(''), [trailText, setTrailText] = useState(''), [deviationText, setDeviationText] = useState('');
  const [review, setReview] = useState<Side | null>(null), [sent, setSent] = useState('');
  const [expiryChoice, setExpiryChoice] = useState<ExpiryChoice>('gtc'), [expiryText, setExpiryText] = useState('');
  const [ocoChoice, setOcoChoice] = useState('');
  const [partPipsText, setPartPipsText] = useState(''), [partLotsText, setPartLotsText] = useState(''), [partBreakEven, setPartBreakEven] = useState(true);
  const [bePipsText, setBePipsText] = useState(''), [beLockText, setBeLockText] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  // Order details start open on wide screens, folded on phones.
  const [detailsOpen, setDetailsOpen] = useState(() => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(min-width: 1024px)').matches);
  // SELL/BUY pressed on the chart: open the review for that side (never sends by itself).
  const quickSeen = useRef(quick?.n ?? 0);
  useEffect(() => { if (quick && quick.n !== quickSeen.current) { quickSeen.current = quick.n; setSent(''); setType('market'); setReview(quick.side); } }, [quick]);
  const pendingOrders = engine.snapshot?.state.orders ?? [];
  // A link only applies to pending orders and only while the other order is still pending.
  const ocoWith = type === 'market' ? '' : chosenLink(ocoChoice, pendingOrders);
  const ocoPartner = pendingOrders.find(o => o.id === ocoWith);
  const lots = normalizeLots(lotsText);
  const step = (dir: 1 | -1) => setLotsText(((normalizeLots((lots ?? LOT_MIN) + dir * LOT_STEP) ?? LOT_MIN)).toFixed(2));
  const sl = parsePips(slText), tp = parsePips(tpText);
  const trail = parseTrailing(trailText), trailPips = trail.ok ? trail.value : null;
  // Partial take profit: pips in profit and lots to close (both or neither).
  const partPips = parsePips(partPipsText), partLotsRaw = partLotsText.trim().replace(',', '.'), partLots = partLotsRaw ? Number(partLotsRaw) : null;
  const partFieldErrors = [...(partPipsText.trim() && partPips === null ? ['Partial take profit: pips must be a number above 0.'] : []), ...(partLots !== null && !Number.isFinite(partLots) ? ['Partial take profit: lots must be a number like 0.50.'] : [])];
  const partDraft = { pips: partPips, lots: partLots !== null && Number.isFinite(partLots) ? Math.round(partLots * 1e6) / 1e6 : null, breakEven: partBreakEven };
  const partCheck = ticketPartialTake(review ?? 'buy', null, lots, tp, partDraft, pair.pipSize, pair.digits);
  const partErrors = partFieldErrors.length ? partFieldErrors : partCheck.errors;
  const partOn = partDraft.pips !== null && partDraft.lots !== null && !partErrors.length;
  // Automatic break-even: profit in pips that moves the stop to the entry, and pips to lock in.
  const breakEven = ticketBreakEven(bePipsText, beLockText, tp);
  const beErrors = breakEven.errors;
  // Price protection only applies to market orders; pending orders fill at their own price.
  const deviation = type === 'market' ? parseDeviation(deviationText) : { ok: true as const, value: null };
  const deviationPips = deviation.ok ? deviation.value : null;
  // Expiry only applies to pending orders; market orders fill at once.
  const expiry = type === 'market' ? { ok: true as const, value: null } : expiryValue(expiryChoice, expiryText, now);
  // The trading server's balance and prices when connected; the account record otherwise.
  const balance = engine.snapshot?.metrics.balance ?? account?.balance;
  const f = ticketFigures({ pair, lots, slPips: sl, tpPips: tp, balance, dailyLossAmount, quotes: engine.snapshot?.quotes });
  // Leverage, commission and swap only from the trading server's published conditions.
  const conditions = engine.status?.instruments?.[pair.symbol] ?? null;
  const gaps = engine.snapshot ? metricsGaps(engine.snapshot.metrics) : null;
  const figuresKnown = !gaps?.missing.length;
  // Free margin and room are only used while every open trade is valued.
  const costs = orderCosts({ pair, lots, conditions, quotes: engine.snapshot?.quotes, freeMargin: figuresKnown ? engine.snapshot?.metrics.freeMargin : null });
  const notConnected = 'Shown once trading is connected';
  const calc = calculatorKind(pair);
  const sizeLink = positionSizeLink({ accountSize: [5000, 10000, 25000, 50000, 100000, 200000].includes(account?.startingBalance ?? 0) ? account!.startingBalance : 10000, kind: calc.kind, quote: calc.quote, stop: sl ?? undefined });
  const quote = engine.snapshot?.quotes[pair.symbol];
  const spread = spreadOf(pair, quote, engine.snapshot?.quotes);
  const news = pairNews(engine.status, pair, now);
  const newsNote = newsNoteSentence(news, pair.symbol, now);
  // "No weekend holding" (from the account's purchased rules on the trading server).
  const weekendMinutes = weekendRule(engine.snapshot);
  const weekend = weekendMinutes !== null && marketOpen ? weekendNote(pairWeekendCutoff(engine.status, pair.symbol, now, weekendMinutes), weekendMinutes, pair.symbol, now) : null;
  const weekendBlocks = !!weekend?.inCutoff && type === 'market';
  // Optional open-exposure limits (most lots / trades open at once) from the account's purchased rules.
  const exposure = ticketExposure(engine.snapshot, { lots, type, ...(ocoWith ? { ocoWith } : {}) });
  const exposureBlocks = !!exposure?.breach;
  // Optional "stop loss required" / "maximum risk per trade" from the account's purchased rules.
  const riskRule = ticketRiskRule(engine.snapshot, { slPips: sl, risk: f.risk, balance });
  const riskBlocks = !!riskRule?.blocks;
  // Optional "no hedging" from the account's purchased rules: no buy and sell trades on one pair at once.
  const hedge = ticketHedge(engine.snapshot, pair.symbol, review);
  const hedgeBlocks = !!hedge?.blocks;
  // An account the server closed (passed, loss limit, disabled) takes no new orders: say so instead of sending a refused order.
  const closedAccount = accountClosedSentence(engine.snapshot?.state.status);
  const canSend = !!(!closedAccount && marketOpen && account?.tradingEnabled && engine.status?.execution && !engine.status.paused && !newsBlocks(news) && !weekendBlocks && !exposureBlocks && !riskBlocks && !hedgeBlocks && engine.snapshot && quote);
  const holdReason = !marketOpen ? closedSentence(pair.symbol, market, now) : !account ? 'Open a purchased account to trade.' : closedAccount ? closedAccount : !account.tradingEnabled ? (account.tradingHoldReason || 'Trading is not available yet.') : !engine.status?.connected ? 'Trading isn\u2019t connected yet.' : engine.status.paused ? pausedSentence(engine.status.paused, now) : newsBlocks(news) ? newsHoldSentence(news.active!, pair.symbol, now, undefined, news.holdPending) : weekendBlocks ? weekend!.text : exposureBlocks ? exposure!.text : riskBlocks ? riskRule!.text : hedgeBlocks ? hedge!.text : !quote ? `No live ${pair.symbol} price from the trading server.` : !engine.status.execution ? (engine.status.message || 'The trading server is not accepting orders right now.') : !engine.snapshot ? 'Loading this account from the trading server.' : '';
  const send = async () => {
    if (!review || !lots || !account || !quote || !trail.ok || !expiry.ok || !deviation.ok || partErrors.length || beErrors.length) return;
    // "End of today" is worked out at the moment of sending.
    const exp = type === 'market' ? { ok: true as const, value: null } : expiryValue(expiryChoice, expiryText, Date.now());
    if (!exp.ok) return;
    const entryPrice = type === 'market' ? (review === 'buy' ? quote.ask : quote.bid) : Number(entry.replace(',', '.'));
    if (!Number.isFinite(entryPrice) || entryPrice <= 0) { setSent(''); return; }
    const p = protectionPrices(review, entryPrice, sl, tp, pair.pipSize, pair.digits);
    const partial = ticketPartialTake(review, entryPrice, lots, tp, partDraft, pair.pipSize, pair.digits);
    if (partial.errors.length) return;
    const ok = await engine.run(g => g.placeOrder(account.accountId, { symbol: pair.symbol, side: review, type, lots, ...(type !== 'market' ? { price: entryPrice } : {}), ...p, ...(trailPips !== null ? { trailingPips: trailPips } : {}), ...(partial.value ? { partialTake: partial.value } : {}), ...(breakEven.value ? { breakEven: breakEven.value } : {}), ...(exp.value !== null ? { expiresAt: exp.value } : {}), ...(type === 'market' && deviationPips !== null ? { expectedPrice: entryPrice, maxDeviationPips: deviationPips } : {}), ...(ocoWith ? { ocoWith } : {}), clientId: crypto.randomUUID() }));
    if (ok) { setSent(`${review === 'buy' ? 'Bought' : 'Sold'} ${lots.toFixed(2)} ${pair.symbol}${type === 'market' ? '' : ` (${type} order placed${exp.value !== null ? `, expires ${expiryAt(exp.value)}` : ''}${ocoWith ? `, linked with order ${ocoWith}: one cancels the other` : ''})`}${partial.value ? `, partial take profit ${partial.value.lots.toFixed(2)} lots at ${partial.value.price.toFixed(pair.digits)}${partial.value.breakEven ? ' then stop to break-even' : ''}` : ''}${breakEven.value ? `, automatic break-even at +${breakEven.value.pips} pips${breakEven.value.lockPips ? ` locking ${breakEven.value.lockPips} pips` : ''}` : ''}.`); setReview(null); setOcoChoice(''); }
  };
  const field = 'w-full rounded-md border bg-background px-2.5 py-2 font-mono text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring';
  return <div className="flex flex-col gap-4 overflow-y-auto p-4" data-testid="order-ticket">
    <div className="flex items-start justify-between gap-2">
      <div><h2 className="text-sm font-semibold">New order</h2><p className="font-mono text-lg font-bold">{pair.symbol}</p></div>
      <div className="flex flex-col items-end gap-1.5">
        <span className={`rounded-full px-2 py-0.5 text-[11px] ${marketOpen ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-secondary text-muted-foreground'}`}>Market {marketOpen ? 'open' : 'closed'}</span>
        <ContractSpec pair={pair} status={engine.status} quotes={engine.snapshot?.quotes} market={market} now={now} />
      </div>
    </div>
    {!marketOpen && <MarketClosedNote market={market} now={now} symbol={pair.symbol} />}
    {weekend && <p role="status" data-testid="weekend-note" className={`flex items-start gap-1.5 rounded-md p-2 text-xs ${weekend.warn ? 'bg-amber-500/10' : 'bg-secondary/60 text-muted-foreground'}`}><CalendarClock size={13} className={`mt-0.5 shrink-0 ${weekend.warn ? 'text-amber-600' : ''}`} aria-hidden="true" /><span>{weekend.text}</span></p>}
    {hedge && <p role="status" data-testid="hedge-note" className={`flex items-start gap-1.5 rounded-md p-2 text-xs ${hedge.blocks ? 'bg-red-500/10 text-red-600 dark:text-red-400' : 'bg-secondary/60 text-muted-foreground'}`}><Layers size={13} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{hedge.text}</span></p>}
    {marketOpen && newsNote && <p role="status" data-testid="news-note" className={`flex items-start gap-1.5 rounded-md p-2 text-xs ${newsBlocks(news) ? 'bg-amber-500/10' : 'bg-secondary/60 text-muted-foreground'}`}><Newspaper size={13} className={`mt-0.5 shrink-0 ${newsBlocks(news) ? 'text-amber-600' : ''}`} aria-hidden="true" /><span>{newsNote}</span></p>}

    <label className="text-xs text-muted-foreground">Order type
      <select value={type} onChange={e => setType(e.target.value as typeof type)} className={`${field} mt-1 font-sans`}>
        <option value="market">Market execution</option><option value="limit">Pending · Limit</option><option value="stop">Pending · Stop</option>
      </select></label>

    <TicketPresets fields={{ lots: lotsText, sl: slText, tp: tpText, trail: trailText, partPips: partPipsText, partLots: partLotsText, partBreakEven, bePips: bePipsText, beLock: beLockText, deviation: deviationText }}
      ticket={{ type, entry, quote, pipSize: pair.pipSize, digits: pair.digits, expiryChoice, expiryAt: expiry.ok ? expiry.value : null, now }} onApply={(next, _preset, pend) => {
      setSent(''); setReview(null); setLotsText(next.lots); setSlText(next.sl); setTpText(next.tp); setTrailText(next.trail); setPartPipsText(next.partPips); setPartLotsText(next.partLots); setPartBreakEven(next.partBreakEven); setBePipsText(next.bePips); setBeLockText(next.beLock); setDeviationText(next.deviation);
      if (pend) { setType(pend.type); setEntry(pend.entry); setExpiryChoice(pend.expiryChoice); setExpiryText(pend.expiryText); }
      const t = pend?.type ?? type;
      if (next.trail || next.partPips || next.bePips || (t === 'market' && next.deviation) || (pend && pend.expiryChoice !== 'gtc')) setMoreOpen(true);
    }} />

    <div>
      <label htmlFor="ticket-lots" className="text-xs text-muted-foreground">Volume (lots)</label>
      <div className="mt-1 flex items-stretch gap-1">
        <button type="button" aria-label="Decrease volume" onClick={() => step(-1)} className="rounded-md border px-3 hover:bg-secondary"><Minus size={14} /></button>
        <input id="ticket-lots" inputMode="decimal" value={lotsText} onChange={e => setLotsText(e.target.value)} onBlur={() => lots && setLotsText(lots.toFixed(2))} className={`${field} text-center text-base font-semibold`} aria-invalid={!lots} />
        <button type="button" aria-label="Increase volume" onClick={() => step(1)} className="rounded-md border px-3 hover:bg-secondary"><Plus size={14} /></button>
      </div>
      <div className="mt-1.5 flex gap-1">{['0.01', '0.10', '0.50', '1.00'].map(v => <button key={v} type="button" onClick={() => setLotsText(v)} className={`flex-1 rounded border py-1 font-mono text-xs ${lotsText === v ? 'border-primary bg-primary/10' : 'hover:bg-secondary'}`}>{v}</button>)}</div>
      <p className="mt-1 text-[11px] text-muted-foreground">{lots ? `${f.units?.toLocaleString()} ${pair.base} · ${LOT_MIN}–${LOT_MAX} lots, step ${LOT_STEP}` : `Enter a volume from ${LOT_MIN} to ${LOT_MAX} lots.`}</p>
      {exposure && <p role="status" data-testid="exposure-note" className={`mt-1.5 flex items-start gap-1.5 rounded-md p-2 text-[11px] ${exposure.breach ? 'bg-red-500/10 text-red-600 dark:text-red-400' : exposure.warn ? 'bg-amber-500/10' : 'bg-secondary/60 text-muted-foreground'}`}><Layers size={12} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{exposure.text}</span></p>}
      <TicketRiskSize pair={pair} slPips={sl} balance={balance} quotes={engine.snapshot?.quotes} roomToFloor={figuresKnown ? engine.snapshot?.metrics.roomToFloor : null} dailyLossAmount={dailyLossAmount} currentLots={lots} onUse={v => setLotsText(v.toFixed(2))} />
    </div>

    {type !== 'market' && <label className="text-xs text-muted-foreground">{type === 'limit' ? 'Limit' : 'Stop'} price
      <input inputMode="decimal" value={entry} onChange={e => setEntry(e.target.value)} placeholder={`e.g. ${pair.quote === 'JPY' ? '150.250' : '1.08500'}`} className={`${field} mt-1`} /></label>}

    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs text-muted-foreground">Stop loss (pips){riskRule ? <span className="text-amber-600"> · required</span> : null}<input inputMode="decimal" value={slText} onChange={e => setSlText(e.target.value)} placeholder={riskRule ? 'Required' : 'Off'} aria-required={riskRule ? true : undefined} className={`${field} mt-1`} /></label>
      <label className="text-xs text-muted-foreground">Take profit (pips)<input inputMode="decimal" value={tpText} onChange={e => setTpText(e.target.value)} placeholder="Off" className={`${field} mt-1`} /></label>
    </div>
    {riskRule && <p role="status" data-testid="trade-risk-note" className={`-mt-2 flex items-start gap-1.5 rounded-md p-2 text-[11px] ${riskRule.blocks ? 'bg-red-500/10 text-red-600 dark:text-red-400' : riskRule.warn ? 'bg-amber-500/10' : 'bg-secondary/60 text-muted-foreground'}`}><ShieldAlert size={12} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{riskRule.text}</span></p>}
    {(() => {
      const set = [trailText && 'trailing stop', (partPipsText || partLotsText) && 'partial take profit', (bePipsText || beLockText) && 'break-even', type === 'market' && deviationText && 'price protection', type !== 'market' && expiryChoice !== 'gtc' && 'expiry', type !== 'market' && ocoWith && 'linked order'].filter(Boolean);
      return <details open={moreOpen || set.length > 0} onToggle={e => setMoreOpen((e.currentTarget as HTMLDetailsElement).open)} className="group rounded-lg border" data-testid="ticket-more">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium [&::-webkit-details-marker]:hidden">
          <span>More options <span className="font-normal text-muted-foreground">· {set.length ? set.join(', ') : type === 'market' ? 'trailing stop, partial take profit, break-even, price protection' : 'trailing stop, partial take profit, break-even, expiry, one-cancels-other'}</span></span>
          <ChevronDown size={14} className="shrink-0 transition group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="space-y-4 border-t px-3 pb-3 pt-3">
          <TicketTrailing pair={pair} text={trailText} onText={setTrailText} type={type} entry={entry} quote={quote} />
          <TicketPartial pair={pair} pipsText={partPipsText} onPips={setPartPipsText} lotsText={partLotsText} onLots={setPartLotsText} breakEven={partBreakEven} onBreakEven={setPartBreakEven} orderLots={lots} type={type} entry={entry} quote={quote} errors={partErrors} />
          <TicketBreakEven pair={pair} pipsText={bePipsText} onPips={setBePipsText} lockText={beLockText} onLock={setBeLockText} type={type} entry={entry} quote={quote} pipValue={f.pipValue} errors={beErrors} />
          {type === 'market' && <TicketDeviation pair={pair} text={deviationText} onText={setDeviationText} />}
          {type !== 'market' && <ExpiryPicker id="ticket" choice={expiryChoice} onChoice={setExpiryChoice} dateText={expiryText} onDateText={setExpiryText} now={now} />}
          {type !== 'market' && <OcoPicker id="ticket" orders={pendingOrders} value={ocoWith} onChange={setOcoChoice} draft={review && Number.isFinite(Number(entry.replace(',', '.'))) && entry ? { symbol: pair.symbol, side: review, type, price: Number(entry.replace(',', '.')) } : null} />}
        </div>
      </details>;
    })()}

    <div className="grid grid-cols-2 gap-2">
      <button type="button" onClick={() => { setSent(''); setReview('sell'); }} disabled={!lots} className="flex flex-col items-center rounded-lg bg-red-600 py-3.5 font-semibold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-50" data-testid="sell-button"><span className="flex items-center gap-1 text-base"><ArrowDownRight size={17} aria-hidden="true" />SELL</span><span className="font-mono text-[11px] font-normal opacity-90">{type === 'market' ? (quote ? quote.bid.toFixed(pair.digits) : 'at bid') : `${type} order`}</span></button>
      <button type="button" onClick={() => { setSent(''); setReview('buy'); }} disabled={!lots} className="flex flex-col items-center rounded-lg bg-blue-600 py-3.5 font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50" data-testid="buy-button"><span className="flex items-center gap-1 text-base"><ArrowUpRight size={17} aria-hidden="true" />BUY</span><span className="font-mono text-[11px] font-normal opacity-90">{type === 'market' ? (quote ? quote.ask.toFixed(pair.digits) : 'at ask') : `${type} order`}</span></button>
    </div>
    <p className="-mt-2 text-center text-[11px] text-muted-foreground" data-testid="ticket-spread">{spread ? `Spread ${spread.pips.toFixed(1)} pips${spread.usdPerLot !== null ? ` · ${lots ? `${money(Math.round(spread.usdPerLot * lots * 100) / 100)} on ${lots.toFixed(2)} lots` : `${money(spread.usdPerLot)} per lot`}` : ''}` : 'Spread: from the trading server\u2019s live prices'}</p>

    {review && lots && <div role="status" className={`rounded-lg border p-3 text-sm ${review === 'buy' ? 'border-blue-500/40 bg-blue-500/5' : 'border-red-500/40 bg-red-500/5'}`} data-testid="order-review">
      <div className="flex items-start justify-between gap-2"><p className="font-semibold">{review === 'buy' ? 'Buy' : 'Sell'} {lots.toFixed(2)} {pair.symbol} {type === 'market' ? 'at market' : `${type} at ${entry || '—'}`}</p><button type="button" aria-label="Close order review" onClick={() => setReview(null)}><X size={14} /></button></div>
      <p className="mt-1 text-xs text-muted-foreground">Stop loss {sl ? `${sl} pips` : 'off'} · Take profit {tp ? `${tp} pips` : 'off'}{trailPips !== null ? ` · trailing stop ${trailPips} pips` : ''}{partOn ? ` · partial take profit ${partDraft.lots!.toFixed(2)} lots at ${partDraft.pips} pips${partBreakEven ? ', then stop to break-even' : ''}` : ''}{breakEven.value ? ` · stop to break-even at +${breakEven.value.pips} pips${breakEven.value.lockPips ? ` (locks ${breakEven.value.lockPips} pips)` : ''}` : ''}{f.risk !== null ? ` · risk ${money(f.risk)}` : ''}{type !== 'market' && expiry.ok ? ` · ${expiry.value === null ? 'good till cancelled' : `expires ${expiryAt(expiry.value)}`}` : ''}{type === 'market' && deviationPips !== null ? ` · ${deviationPips === 0 ? 'fills only at the price shown or better' : `fills only within ${deviationPips} pips of the price shown`}` : ''}</p>
      {(() => { const problem = type !== 'market' && entry.trim() ? pendingSideProblem(review, type, Number(entry.replace(',', '.')), quote, pair.digits) : null; return problem ? <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300" data-testid="review-pending-side">{problem}</p> : null; })()}
      {ocoPartner && <p className="mt-1 text-xs" data-testid="review-oco">Linked with {orderLabel(ocoPartner)}: if either fills, the other is cancelled.</p>}
      {type === 'market' && deviationPips !== null && quote && <p className="mt-1 text-xs" data-testid="review-protection">Price now {(review === 'buy' ? quote.ask : quote.bid).toFixed(pair.digits)} ({review === 'buy' ? 'ask' : 'bid'}). {review === 'buy' ? 'Highest' : 'Lowest'} fill accepted: {(review === 'buy' ? quote.ask + deviationPips * pair.pipSize : quote.bid - deviationPips * pair.pipSize).toFixed(pair.digits)}, counted from the price when you press Confirm.</p>}
      {costs.margin !== null && <p className="mt-1 text-xs" data-testid="review-costs">Margin {money(costs.margin)}{costs.freeMarginAfter !== null ? ` · free margin after ${money(costs.freeMarginAfter)}` : ''}{costs.commissionRoundTurn !== null ? ` · commission ${money(costs.commissionRoundTurn)} round turn` : ''}</p>}
      {!figuresKnown && <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300" data-testid="review-prices-missing">The trading server has no price yet for your open {gaps!.missing.join(', ')} trade{gaps!.missing.length === 1 ? '' : 's'}, so it cannot work out free margin and will refuse new orders for a moment. Try again shortly.</p>}
      {costs.notEnoughMargin && <p role="alert" className="mt-2 text-xs text-red-500" data-testid="margin-warning">Not enough free margin: this order needs {money(costs.margin!)} and the account has {money(engine.snapshot!.metrics.freeMargin)} free. The trading server will refuse it; lower the volume.</p>}
      {costs.volumeProblem && <p role="alert" className="mt-2 text-xs text-red-500" data-testid="volume-warning">{costs.volumeProblem} The trading server will refuse this volume.</p>}
      {deviation.ok === false && <p role="alert" className="mt-2 text-xs text-red-500">{deviation.error} Fix it or clear the field to send.</p>}
      {trail.ok === false && <p role="alert" className="mt-2 text-xs text-red-500">{trail.error} Fix it or clear the field to send.</p>}
      {partErrors.length > 0 && <p role="alert" className="mt-2 text-xs text-red-500" data-testid="review-partial-error">{partErrors.join(' ')} Fix it or clear the partial take profit to send.</p>}
      {beErrors.length > 0 && <p role="alert" className="mt-2 text-xs text-red-500" data-testid="review-be-error">{beErrors.join(' ')} Fix it or clear the automatic break-even to send.</p>}
      {'error' in expiry && <p role="alert" className="mt-2 text-xs text-red-500">{expiry.error} Fix it to send.</p>}
      {canSend
        ? <button type="button" disabled={engine.busy || !trail.ok || !expiry.ok || !deviation.ok || partErrors.length > 0 || beErrors.length > 0} onClick={() => void send()} className={`mt-3 w-full rounded-md py-2.5 text-sm font-semibold text-white disabled:opacity-60 ${review === 'buy' ? 'bg-blue-600 hover:bg-blue-700' : 'bg-red-600 hover:bg-red-700'}`} data-testid="confirm-order">{engine.busy ? 'Sending…' : `Confirm ${review === 'buy' ? 'buy' : 'sell'}`}</button>
        : <p className="mt-2 flex items-start gap-1.5 text-xs"><LockKeyhole size={13} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />{holdReason} This order was not sent.</p>}
      {engine.error && <p role="alert" className="mt-2 text-xs text-red-500">{engine.error}</p>}
    </div>}
    {sent && <p role="status" className="rounded-md bg-emerald-500/10 p-2 text-xs text-emerald-700 dark:text-emerald-400" data-testid="order-sent">{sent}</p>}

    <details className="group rounded-lg bg-secondary/40" open={detailsOpen} onToggle={e => setDetailsOpen((e.currentTarget as HTMLDetailsElement).open)} data-testid="ticket-details">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium [&::-webkit-details-marker]:hidden"><span>Order details <span className="font-normal text-muted-foreground">· {f.risk !== null ? `risk ${money(f.risk)}` : 'pip value, margin, costs'}</span></span><ChevronDown size={14} className="shrink-0 transition group-open:rotate-180" aria-hidden="true" /></summary>
    <dl className="space-y-1.5 border-t border-border/60 px-3 pb-3 pt-2 text-xs">
      {([
        ['Contract size', `${(conditions?.contractSize ?? CONTRACT_SIZE).toLocaleString()} ${pair.base} / lot`],
        ['Pip size', String(pair.pipSize)],
        ['Pip value', f.pipValue !== null ? `${money(f.pipValue)} per pip${f.pipSource === 'server' ? ' at the server\u2019s price now' : ''}` : `Moves with the ${pair.quote}/USD rate`],
        ['Risk at stop loss', f.risk !== null ? `${money(f.risk)}${f.riskPercent !== null ? ` (${f.riskPercent}% of balance)` : ''}` : sl ? 'Use the lot size calculator' : 'Set a stop loss'],
        ['Profit at take profit', f.reward !== null ? money(f.reward) : tp ? 'Use the lot size calculator' : '\u2014'],
        ['Reward : risk', f.rewardRatio !== null ? `${f.rewardRatio} : 1` : '—'],
        ['Leverage', costs.leverage !== null ? `1:${costs.leverage}` : notConnected],
        ['Margin needed', costs.margin !== null ? `${money(costs.margin)}${costs.marginSource === 'server' ? ' at the server\u2019s price now' : ''}` : !conditions ? notConnected : lots ? `Needs a live ${pair.base}/USD price` : '\u2014'],
        ...(costs.freeMarginAfter !== null ? [['Free margin after', money(costs.freeMarginAfter)] as const] : []),
        ['Commission', costs.commissionRoundTurn !== null ? `${money(costs.commissionRoundTurn)} open + close (${money(conditions!.commissionPerLotPerSide)} per lot per side)` : conditions ? `${money(conditions.commissionPerLotPerSide)} per lot per side` : notConnected],
        ['Swap per night', !conditions ? notConnected : costs.swapNone ? 'None on this pair' : costs.swapBuy !== null ? `Buy ${money(costs.swapBuy)} · Sell ${money(costs.swapSell!)} (×3 ${weekdayName(costs.tripleWeekday!)})` : '\u2014'],
      ] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
    </dl></details>
    {f.riskShareOfDaily !== null && <p className={`text-xs ${f.riskShareOfDaily >= 100 ? 'text-red-500' : f.riskShareOfDaily >= 50 ? 'text-amber-600' : 'text-muted-foreground'}`} data-testid="daily-share">{f.riskShareOfDaily >= 100 ? `This stop would lose more than your whole daily loss allowance (${money(dailyLossAmount!)}).` : `This stop uses ${f.riskShareOfDaily}% of your ${money(dailyLossAmount!)} daily loss allowance.`}</p>}
    <Link to={sizeLink} className="text-xs underline underline-offset-2">Work out the exact lot size for {pairLabel(pair)}</Link>
    <p className="text-[11px] text-muted-foreground" data-testid="conditions-note">{conditions ? 'Leverage, commission and swap are the trading server\u2019s own settings for this pair; the server sets the fill price and checks margin and your challenge rules again before any order is accepted.' : 'When trading opens, the server sets the fill price, spread and margin and checks your challenge rules before any order is accepted. Leverage and commissions are confirmed with the broker before launch.'}</p>
  </div>;
}

function Toolbox({ engine, pair, now, tab, setTab, account, accounts, loading, rules, loadedFor, requested, onSelectAccount }: {
  engine: EngineHandle; pair: ForexPair; now: number; tab: ToolTab; setTab: (t: ToolTab) => void; account: Account | null; accounts: Account[]; loading: boolean; loadedFor: boolean; requested: string;
  rules: ReturnType<typeof rulesInDollars> | null; onSelectAccount: (id: string) => void;
}) {
  const tabs: [ToolTab, string][] = [['positions', 'Positions'], ['orders', 'Pending orders'], ['history', 'History'], ['exposure', 'Exposure'], ['journal', 'Journal'], ['alerts', `Alerts${engine.snapshot?.state.alerts?.length ? ` (${engine.snapshot.state.alerts.length})` : ''}`], ['account', 'Account']];
  const head = 'whitespace-nowrap px-3 py-1.5 text-left font-medium';
  return <div className="flex min-h-[240px] flex-col">
    <div className="flex overflow-x-auto border-b" role="tablist" aria-label="Terminal">
      {tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => setTab(id)} className={`shrink-0 border-b-2 px-4 py-2 text-xs font-medium ${tab === id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{label}</button>)}
    </div>
    {tab !== 'account' && tab !== 'alerts' && tab !== 'journal' && tab !== 'exposure' && <EngineTables key={tab} tab={tab} engine={engine} hasAccount={!!account} challengeId={account?.challengeId} />}
    {tab === 'exposure' && <ExposurePanel engine={engine} hasAccount={!!account} />}
    {tab === 'journal' && <JournalPanel engine={engine} hasAccount={!!account} />}
    {tab === 'alerts' && <AlertsPanel key={pair.symbol} engine={engine} pair={pair} now={now} />}
    {tab === 'account' && <div className="grid gap-4 p-4 md:grid-cols-2" role="tabpanel">
      <div className="space-y-3">
        {loading && !account && <p role="status" className="text-sm text-muted-foreground">Checking your account…</p>}
        {!loading && loadedFor && !accounts.length && <div className="space-y-2 text-sm"><p className="text-muted-foreground">Your FYNX Trade account appears here after a confirmed challenge purchase. If you already paid, check Billing before paying again.</p><Link to="/challenges" className="inline-flex items-center gap-1 underline">Explore challenges<ArrowUpRight size={14} /></Link><Link className="block underline" to="/dashboard/billing">View orders</Link></div>}
        {loadedFor && accounts.length > 0 && <label className="block text-xs text-muted-foreground">Trading account<select value={requested || accounts[0]?.accountId} onChange={e => onSelectAccount(e.target.value)} className="mt-1 w-full min-w-0 rounded-md border bg-background p-2 font-mono text-sm text-foreground">{accounts.map(a => <option key={a.accountId} value={a.accountId}>#{a.accountId.slice(-8)} · {money(a.startingBalance)} · {a.status}</option>)}</select></label>}
        {account && <>
          <div className="flex flex-wrap items-center gap-2"><span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs"><CheckCircle2 size={13} />{account.access === 'history_only' ? 'History only' : 'Access activated'}</span><span className="rounded-full bg-secondary px-3 py-1 text-xs">Simulated funds</span></div>
          <p className="break-all font-mono text-xs text-muted-foreground">Account {account.accountId}</p>
          <dl className="grid grid-cols-2 gap-2 text-sm">{[['Starting balance', money(account.startingBalance)], ['Balance', money(account.balance)], ['Equity', money(account.equity)], ['Stage', `Phase ${account.currentPhase}`]].map(([k, v]) => <div key={k} className="rounded-md bg-secondary/40 p-2"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-mono font-semibold">{v}</dd></div>)}</dl>
          <Link className="block text-sm underline" to={`/dashboard/accounts/${encodeURIComponent(account.challengeId)}`}>View challenge details</Link>
          <Link className="block text-sm underline" data-testid="account-journal-link" to={`/dashboard/trades?account=${encodeURIComponent(account.challengeId)}`}>This account's trade journal</Link>
        </>}
      </div>
      <div className="space-y-3">
        {account && rules && <div><h3 className="flex items-center gap-1.5 text-sm font-semibold"><Wallet size={15} aria-hidden="true" />Your rules in dollars</h3>
          <dl className="mt-2 space-y-1.5 text-sm" data-testid="trade-rules">{[
            ['Profit target', `${account.rules.profit_target_percent}%${rules.targetAmount !== null ? ` · +${money(rules.targetAmount)} (balance ${money(rules.targetBalance!)})` : ''}`],
            ['Daily loss limit', `${account.rules.daily_loss_percent}%${rules.dailyLossAmount !== null ? ` · ${money(rules.dailyLossAmount)} from the 22:00 UTC balance` : ''}`],
            ['Maximum loss', `${account.rules.max_loss_percent}%${rules.maxLossFloor !== null ? ` · equity must not fall below ${money(rules.maxLossFloor)}` : ''}`],
            ['Minimum trading days', String(account.rules.min_trading_days)],
            ...(weekendRule(engine.snapshot) !== null ? [['Weekend holding', weekendRuleText(weekendRule(engine.snapshot)!)]] : []),
            ...(exposureRule(engine.snapshot) ? [['Open at once', exposureRuleText(exposureRule(engine.snapshot)!)]] : []),
            ...(stopOutRule(engine.snapshot) !== null ? [['Margin stop out', stopOutRuleText(stopOutRule(engine.snapshot)!)]] : []),
            ...(tradeRiskFromSnapshot(engine.snapshot) ? [['Stop loss', tradeRiskRuleText(tradeRiskFromSnapshot(engine.snapshot)!, engine.snapshot?.metrics.balance)]] : []),
            ...(hedgingOff(engine.snapshot) ? [['Hedging', HEDGING_RULE_TEXT]] : []),
            ...(engine.snapshot?.targetStop?.on === true ? [['When objectives are met', TARGET_STOP_RULE_TEXT]] : []),
          ].map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl>
          <p className="mt-2 text-xs text-muted-foreground">Rules recorded with your purchase. Viewing prices does not start a trading day.</p></div>}
        {engine.snapshot?.report && <TargetProgress report={engine.snapshot.report} />}
        {targetStopNote(engine.snapshot) && <p role="status" data-testid="target-stop-note" className={`rounded-md p-2 text-xs ${engine.snapshot?.state.status === 'passed' ? 'bg-emerald-500/10' : 'bg-secondary/60 text-muted-foreground'}`}>{targetStopNote(engine.snapshot)}</p>}
        <div className="rounded-md border p-3"><p className="flex items-center gap-1.5 text-sm font-semibold"><Mail size={15} aria-hidden="true" />Account email</p><p className="mt-1 text-xs text-muted-foreground">After payment and account creation we email a secure link to this account. Sign in with your FYNX login; no trading password is emailed.</p>{account && <p role="status" className="mt-2 text-xs">{accountEmailStatus(account.accountEmailStatus)}</p>}</div>
      </div>
      {engine.snapshot && <div className="md:col-span-2"><DailyStatement accountId={engine.snapshot.state.accountId} closes={engine.snapshot.state.dayCloses} now={now} today={todayLow(engine.snapshot.state, engine.snapshot.metrics)} /></div>}
    </div>}
  </div>;
}

/** Positions tab: the "no weekend holding" reminder while trades are open, from a day before the cutoff. */
function WeekendBanner({ engine, now }: { engine: EngineHandle; now: number }) {
  const snap = engine.snapshot, minutes = weekendRule(snap);
  if (!snap || minutes === null || !snap.state.positions.length) return null;
  const symbols = [...new Set(snap.state.positions.map(p => p.symbol))];
  // The earliest cutoff among the pairs held (they usually share the forex week).
  const first = symbols.map(sym => ({ sym, c: pairWeekendCutoff(engine.status, sym, now, minutes) })).filter(x => x.c).sort((a, b) => a.c!.cutoffAt - b.c!.cutoffAt)[0];
  const note = first ? weekendNote(first.c, minutes, symbols.join(', '), now) : null;
  if (!note) return null;
  return <p role="status" data-testid="weekend-banner" className={`m-2 flex items-start gap-1.5 rounded-md p-2 text-xs ${note.warn ? 'bg-amber-500/10' : 'bg-secondary/60 text-muted-foreground'}`}><CalendarClock size={13} className={`mt-0.5 shrink-0 ${note.warn ? 'text-amber-600' : ''}`} aria-hidden="true" /><span>{note.text}</span></p>;
}

function MarketClosedNote({ market, now, symbol }: { market: PairMarket; now: number; symbol: string }) {
  const special = market.reason && market.reason !== 'Outside trading hours' ? market.reason : '';
  return <div className="rounded-lg border bg-secondary/40 p-3 text-xs" role="note" data-testid="market-closed">
    <p className="flex items-center gap-1.5 font-semibold"><Clock size={13} aria-hidden="true" />{special ? `${symbol} market closed · ${special}` : 'Forex market closed'}</p>
    {market.nextChange && <p className="mt-1">Opens <span className="font-medium">{localAt(market.nextChange)}</span> your time ({new Date(market.nextChange).toUTCString().slice(0, 22)} UTC) · in {untilLabel(market.nextChange - now)}.</p>}
    <p className="mt-1 text-muted-foreground">While the market is closed no order is filled, changed or closed. Pending orders and stops wait for the first price after the open; after a weekend gap that price can be beyond your level, and the order fills there.</p>
  </div>;
}

function floatingUsd(symbol: string, side: Side, lots: number, entry: number, current: number | undefined, quotes: QuoteBook): number {
  const pair = findPair(symbol);
  if (!pair || current === undefined) return NaN;
  try { return profitUsd({ contractSize: CONTRACT_SIZE, quote: pair.quote } as InstrumentSpec, side, lots, entry, current, quotes); } catch { return NaN; }
}

const time = (ms: number) => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const px = (symbol: string, v?: number) => v === undefined ? '—' : v.toFixed(findPair(symbol)?.digits ?? 5);

function EngineTables({ tab, engine, hasAccount, challengeId }: { tab: Exclude<ToolTab, 'account' | 'alerts' | 'journal' | 'exposure'>; engine: EngineHandle; hasAccount: boolean; challengeId?: string }) {
  const snap = engine.snapshot, accountId = snap?.state.accountId;
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const now = useNow();
  const archive = useArchivePages(engine, accountId, snap?.state.archived?.chunks ?? 0);
  const editingOpen = !!editing && (tab === 'positions' ? !!snap?.state.positions.some(p => p.id === editing) : !!snap?.state.orders.some(o => o.id === editing));
  const head = 'whitespace-nowrap px-3 py-1.5 text-left font-medium';
  const cell = 'whitespace-nowrap px-3 py-1.5 font-mono';
  const empty = (what: string) => <p className="p-4 text-sm text-muted-foreground">{what} {!engine.status?.connected && hasAccount ? 'They will appear here once trading opens on this account.' : ''}</p>;
  const headers = tab === 'positions' ? ['Symbol', 'Ticket', 'Time', 'Type', 'Volume', 'Price', 'S/L', 'T/P', 'Current', 'Swap', 'Profit', '']
    : tab === 'orders' ? ['Symbol', 'Ticket', 'Time', 'Type', 'Volume', 'Price', 'S/L', 'T/P', 'Expires', '']
    : ['Symbol', 'Closed', 'Type', 'Volume', 'Open', 'Close', 'Commission', 'Swap', 'Profit', 'Result (R)', 'Reason'];
  const rows = tab === 'positions' ? snap?.state.positions ?? [] : tab === 'orders' ? snap?.state.orders ?? [] : [...(snap?.state.history ?? [])].reverse();
  return <div className="overflow-x-auto" role="tabpanel" data-testid={`engine-${tab}`}>
    {tab === 'positions' && snap && <WeekendBanner engine={engine} now={now} />}
    {tab === 'positions' && snap && <BulkClose snapshot={snap} engine={engine} now={now} />}
    {tab === 'history' && snap && <StatementBar accountId={snap.state.accountId} deals={[...snap.state.history, ...archive.pages.flatMap(p => p.deals)]} archivedNotLoaded={Math.max(0, (snap.state.archived?.deals ?? 0) - archive.shown)} />}
    <table className="term-table w-full text-xs"><thead className="bg-secondary/40 text-muted-foreground"><tr>{headers.map((h, i) => <th key={h || i} scope="col" className={head}>{h}</th>)}</tr></thead>
      <tbody>
        {tab === 'positions' && snap?.state.positions.map(p => { const q = snap.quotes[p.symbol]; const cur = q ? (p.side === 'buy' ? q.bid : q.ask) : undefined; const conditionsPr = livePositionProfit(p, snap.quotes, engine.status?.instruments); const pr = Number.isFinite(conditionsPr) ? conditionsPr : floatingUsd(p.symbol, p.side, p.lots, p.entryPrice, cur, snap.quotes) + (p.swap ?? 0); return <Fragment key={p.id}><tr className="border-b border-border/60">
          <td className={`${cell} term-head font-semibold`}>{p.symbol}<span className={`lg:hidden ${p.side === 'buy' ? 'text-blue-500' : 'text-red-500'}`}>{p.side} {p.lots.toFixed(2)}</span></td><td data-label="Ticket" className={cell}>{p.id}</td><td data-label="Opened" className={cell}>{time(p.openedAt)}</td><td data-label="Type" className={`${cell} term-hide-sm ${p.side === 'buy' ? 'text-blue-500' : 'text-red-500'}`}>{p.side}</td><td data-label="Volume" className={`${cell} term-hide-sm`}>{p.lots.toFixed(2)}</td><td data-label="Open price" className={cell}>{px(p.symbol, p.entryPrice)}</td><td data-label="S/L" className={cell}>{px(p.symbol, p.stopLoss)}{p.trailingStop && <span className="ml-1 rounded bg-primary/10 px-1 text-[10px] text-primary" title={`Trailing stop ${p.trailingStop.pips} pips: the stop follows the price and only moves towards profit`}>trail {p.trailingStop.pips}p</span>}{p.breakEven && <span data-testid={`be-${p.id}`} className="ml-1 rounded bg-primary/10 px-1 text-[10px] text-primary" title={`Automatic break-even: once the price is ${p.breakEven.pips} pips in profit, the stop loss moves to the entry${p.breakEven.lockPips ? ` + ${p.breakEven.lockPips} pips` : ''}`}>BE +{p.breakEven.pips}p</span>}</td><td data-label="T/P" className={cell}>{px(p.symbol, p.takeProfit)}{p.partialTake && <span className="ml-1 rounded bg-primary/10 px-1 text-[10px] text-primary" title={`Partial take profit: closes ${p.partialTake.lots.toFixed(2)} lots at ${px(p.symbol, p.partialTake.price)}${p.partialTake.breakEven ? ', then the stop moves to break-even' : ''}`}>part {p.partialTake.lots.toFixed(2)} @ {px(p.symbol, p.partialTake.price)}</span>}</td><td data-label="Current" className={cell}>{px(p.symbol, cur)}</td><td data-label="Swap" className={cell}>{money(p.swap ?? 0)}</td>
          <td data-label="Profit" className={`${cell} font-semibold ${pr < 0 ? 'text-red-500' : pr > 0 ? 'text-emerald-500' : ''}`}>{Number.isFinite(pr) ? money(pr) : '—'}</td>
          <td className="term-actions whitespace-nowrap px-3 py-1"><button type="button" aria-expanded={editing === p.id} onClick={() => { setNotice(''); setEditing(editing === p.id ? null : p.id); }} className="mr-1 rounded border px-2 py-0.5 hover:bg-secondary" aria-label={`Edit stop loss, take profit or volume of ${p.symbol} position ${p.id}`}><Pencil size={12} className="inline" /><span className="ml-1 lg:hidden">Edit</span></button>{(() => { const m = pairMarket(engine.status, p.symbol, now); return <button type="button" disabled={engine.busy || !m.open} title={m.open ? undefined : closedSentence(p.symbol, m, now)} onClick={() => accountId && void engine.run(g => g.closePosition(accountId, p.id))} className="rounded border px-2 py-0.5 hover:bg-secondary disabled:opacity-40" aria-label={m.open ? `Close ${p.symbol} position ${p.id}` : `Close ${p.symbol} position ${p.id} (market closed)`}><X size={12} className="inline" /><span className="ml-1 lg:hidden">Close</span></button>; })()}</td>
        </tr>{editing === p.id && <tr className="border-b border-border/60"><td colSpan={headers.length} className="term-full p-0"><PositionEditor position={p} snapshot={snap} engine={engine} hours={pairMarket(engine.status, p.symbol, now)} now={now} onDone={m => { setEditing(null); setNotice(m); }} /></td></tr>}</Fragment>; })}
        {tab === 'orders' && snap?.state.orders.map(o => <Fragment key={o.id}><tr className="border-b border-border/60">
          <td className={`${cell} term-head font-semibold`}>{o.symbol}</td><td data-label="Ticket" className={cell}>{o.id}</td><td data-label="Placed" className={cell}>{time(o.createdAt)}</td><td data-label="Type" className={cell}>{o.side} {o.type}{(() => { const h = pendingHold(engine.status, o.symbol, now) ?? hedgeHold(engine.snapshot, o); return h ? <span data-testid={`held-${o.id}`} className="ml-1 rounded bg-amber-500/15 px-1 font-sans text-[10px] text-amber-700 dark:text-amber-400" title={h.text}>{h.label}</span> : null; })()}{o.ocoWith !== undefined && <span data-testid={`oco-${o.id}`} className="ml-1 rounded bg-amber-500/15 px-1 font-sans text-[10px] text-amber-700 dark:text-amber-400" title={`One cancels the other: linked with order ${o.ocoWith}. If either fills, the other is cancelled.`}>OCO {o.ocoWith}</span>}</td><td data-label="Volume" className={cell}>{o.lots.toFixed(2)}</td><td data-label="Price" className={cell}>{px(o.symbol, o.price)}</td><td data-label="S/L" className={cell}>{px(o.symbol, o.stopLoss)}{o.trailingPips !== undefined && <span className="ml-1 rounded bg-primary/10 px-1 text-[10px] text-primary" title={`The position gets a ${o.trailingPips}-pip trailing stop when this order fills`}>trail {o.trailingPips}p</span>}{o.breakEven && <span data-testid={`order-be-${o.id}`} className="ml-1 rounded bg-primary/10 px-1 text-[10px] text-primary" title={`When this order fills, the position gets an automatic break-even: once ${o.breakEven.pips} pips in profit, the stop loss moves to the entry${o.breakEven.lockPips ? ` + ${o.breakEven.lockPips} pips` : ''}`}>BE +{o.breakEven.pips}p</span>}</td><td data-label="T/P" className={cell}>{px(o.symbol, o.takeProfit)}{o.partialTake && <span data-testid={`order-partial-${o.id}`} className="ml-1 rounded bg-primary/10 px-1 text-[10px] text-primary" title={`When this order fills, the position closes ${o.partialTake.lots.toFixed(2)} lots at ${px(o.symbol, o.partialTake.price)}${o.partialTake.breakEven ? ', then the stop moves to break-even' : ''}`}>part {o.partialTake.lots.toFixed(2)} @ {px(o.symbol, o.partialTake.price)}</span>}</td><td data-label="Expires" className={`${cell} font-sans`} data-testid={`expires-${o.id}`}>{o.expiresAt === undefined ? <span className="text-muted-foreground" title="Good till cancelled">GTC</span> : <span title={expiryLabel(o.expiresAt, now)}>{time(o.expiresAt)} <span className="text-muted-foreground">{o.expiresAt > now ? `in ${untilLabel(o.expiresAt - now)}` : 'due now'}</span></span>}</td>
          <td className="term-actions whitespace-nowrap px-3 py-1"><button type="button" aria-expanded={editing === o.id} onClick={() => { setNotice(''); setEditing(editing === o.id ? null : o.id); }} className="mr-1 rounded border px-2 py-0.5 hover:bg-secondary" aria-label={`Edit price, stop loss, take profit, trailing stop or expiry of ${o.symbol} order ${o.id}`}><Pencil size={12} /></button><button type="button" disabled={engine.busy} onClick={() => accountId && void engine.run(g => g.cancelOrder(accountId, o.id))} className="rounded border px-2 py-0.5 hover:bg-secondary" aria-label={`Cancel ${o.symbol} order ${o.id}`}><X size={12} className="inline" /><span className="ml-1 lg:hidden">Cancel</span></button></td>
        </tr>{editing === o.id && <tr className="border-b border-border/60"><td colSpan={headers.length} className="term-full p-0"><OrderEditor order={o} snapshot={snap} engine={engine} hours={pairMarket(engine.status, o.symbol, now)} now={now} onDone={m => { setEditing(null); setNotice(m); }} /></td></tr>}</Fragment>)}
        {tab === 'history' && [...(snap?.state.history ?? [])].reverse().map(d => <DealRow key={d.id} d={d} cell={cell} />)}
      </tbody>
      {tab === 'history' && archive.pages.map(page => <tbody key={page.index} data-testid={`archive-page-${page.index}`}>
        <tr className="border-b border-border/60 bg-secondary/30"><th scope="rowgroup" colSpan={headers.length} className="term-full px-3 py-1 text-left font-medium text-muted-foreground">Archived · {time(page.firstClosedAt)} – {time(page.lastClosedAt)} · {page.deals.length} trade{page.deals.length === 1 ? '' : 's'} · net {money(page.deals.reduce((t, d) => t + d.netProfit, 0))}</th></tr>
        {[...page.deals].reverse().map(d => <DealRow key={d.id} d={d} cell={cell} />)}
      </tbody>)}
    </table>
    {tab === 'history' && snap?.state.archived && snap.state.archived.deals > 0 && <p data-testid="history-archived" className="border-t px-4 py-2 text-xs text-muted-foreground">
      Showing the latest {snap.state.history.length} closed trade{snap.state.history.length === 1 ? '' : 's'}. {snap.state.archived.deals} older trade{snap.state.archived.deals === 1 ? '' : 's'} ({time(snap.state.archived.firstClosedAt)} – {time(snap.state.archived.lastClosedAt)}, net {money(snap.state.archived.netProfit)}) {snap.state.archived.deals === 1 ? 'is' : 'are'} kept in the account archive and still count toward your balance, best day and progress.
      <span className="mt-1.5 flex flex-wrap items-center gap-2">
        {archive.next !== null
          ? <button type="button" data-testid="archive-more" disabled={archive.loading} onClick={() => void archive.loadMore()} className="rounded border px-2 py-1 font-medium text-foreground hover:bg-secondary disabled:opacity-50">{archive.loading ? 'Loading…' : archive.pages.length ? 'Show earlier trades' : 'Show older trades'}</button>
          : <span role="status">All {snap.state.archived.deals} archived trade{snap.state.archived.deals === 1 ? '' : 's'} shown.</span>}
        {archive.pages.length > 0 && <span>{archive.shown} of {snap.state.archived.deals} archived shown</span>}
      </span>
      {archive.error && <span role="alert" className="mt-1 block text-red-500">{archive.error}</span>}
    </p>}
    {!rows.length && (tab === 'positions' ? empty('No open positions.') : tab === 'orders' ? empty('No pending orders.') : snap?.state.archived?.deals ? null : <div className="p-4 text-sm"><p className="text-muted-foreground">No closed trades on this account yet.</p><Link className="mt-2 inline-block text-sm underline" to={challengeId ? `/dashboard/trades?account=${encodeURIComponent(challengeId)}` : "/dashboard/trades"}>Open your full trade journal</Link></div>)}
    {tab === 'orders' && !!snap?.state.expiredOrders?.length && <section data-testid="expired-orders" aria-labelledby="expired-orders-title" className="border-t px-4 py-3 text-xs">
      <h3 id="expired-orders-title" className="font-medium">Expired orders</h3>
      <p className="mt-0.5 text-muted-foreground">These pending orders reached their expiry time without filling, so the trading server cancelled them. Nothing was bought or sold and no money changed.</p>
      <ul className="mt-2 space-y-1">{snap.state.expiredOrders.slice(0, 5).map(o => <li key={o.id} className="font-mono">{o.symbol} {o.side} {o.type} {o.lots.toFixed(2)} at {px(o.symbol, o.price)} <span className="font-sans text-muted-foreground">· {o.id} · expired {expiryAt(o.expiresAt)}</span></li>)}</ul>
      {snap.state.expiredOrders.length > 5 && <p className="mt-1 text-muted-foreground">and {snap.state.expiredOrders.length - 5} earlier.</p>}
    </section>}
    {tab === 'orders' && !!snap?.state.ocoCancelled?.length && <section data-testid="oco-cancelled" aria-labelledby="oco-cancelled-title" className="border-t px-4 py-3 text-xs">
      <h3 id="oco-cancelled-title" className="font-medium">Cancelled by a linked order</h3>
      <p className="mt-0.5 text-muted-foreground">Each of these orders was linked with another order (one cancels the other). The other order filled, so the trading server cancelled this one. Nothing else was bought or sold.</p>
      <ul className="mt-2 space-y-1">{snap.state.ocoCancelled.slice(0, 5).map(o => <li key={o.id} className="font-mono">{o.symbol} {o.side} {o.type} {o.lots.toFixed(2)} at {px(o.symbol, o.price)} <span className="font-sans text-muted-foreground">· {o.id} · cancelled {time(o.cancelledAt)} when order {o.ocoWith} filled (position {o.positionId})</span></li>)}</ul>
      {snap.state.ocoCancelled.length > 5 && <p className="mt-1 text-muted-foreground">and {snap.state.ocoCancelled.length - 5} earlier.</p>}
    </section>}
    {tab === 'orders' && notice && !editingOpen && <p role="status" data-testid="order-notice" className="px-4 py-2 text-xs text-emerald-600 dark:text-emerald-400">{notice}</p>}
    {tab === 'positions' && notice && !editingOpen && <p role="status" data-testid="position-notice" className="px-4 py-2 text-xs text-emerald-600 dark:text-emerald-400">{notice}</p>}
    {engine.error && <p role="alert" className="px-4 pb-3 text-xs text-red-500">{engine.error}</p>}
  </div>;
}

/** Result of a closed trade in R (net ÷ dollars the entry stop loss risked); "—" without an entry stop. */
export function dealR(d: Pick<Deal, 'netProfit' | 'entryRisk'>): string {
  if (!d.entryRisk || !(d.entryRisk.amount > 0)) return '—';
  const r = Math.round((d.netProfit / d.entryRisk.amount) * 100) / 100;
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(2)}R`;
}

function DealRow({ d, cell }: { d: Deal; cell: string }) {
  return <tr className="border-b border-border/60">
    <td className={`${cell} term-head font-semibold`}>{d.symbol}<span className={`lg:hidden ${d.side === 'buy' ? 'text-blue-500' : 'text-red-500'}`}>{d.side} {d.lots.toFixed(2)}</span></td><td data-label="Closed" className={cell}>{time(d.closedAt)}</td><td data-label="Type" className={`${cell} term-hide-sm`}>{d.side}</td><td data-label="Volume" className={`${cell} term-hide-sm`}>{d.lots.toFixed(2)}</td><td data-label="Open" className={cell}>{px(d.symbol, d.entryPrice)}</td><td data-label="Close" className={cell}>{px(d.symbol, d.exitPrice)}</td><td data-label="Commission" className={cell}>{money(-d.commission)}</td><td data-label="Swap" className={cell}>{money(d.swap ?? 0)}</td>
    <td data-label="Profit" className={`${cell} font-semibold ${d.netProfit < 0 ? 'text-red-500' : d.netProfit > 0 ? 'text-emerald-500' : ''}`}>{money(d.netProfit)}</td><td data-label="Result" className={cell} title={d.entryRisk ? `1R = ${money(d.entryRisk.amount)} at risk from the entry stop loss` : 'Opened without a stop loss: no R'}>{dealR(d)}</td><td data-label="Reason" className="whitespace-nowrap px-3 py-1.5">{reasonLabel(d.reason)}</td>
  </tr>;
}

/**
 * Pages through the account archive newest page first (the highest chunk
 * index), one page per click. Starts over when the account changes or the
 * server archives more trades while the list is open.
 */
function useArchivePages(engine: EngineHandle, accountId: string | undefined, chunks: number) {
  const [pages, setPages] = useState<HistoryPage[]>([]);
  const [loading, setLoading] = useState(false), [error, setError] = useState('');
  const key = `${accountId}:${chunks}`, keyRef = useRef(key);
  useEffect(() => { keyRef.current = key; setPages([]); setError(''); setLoading(false); }, [key]);
  const next = chunks - 1 - pages.length >= 0 ? chunks - 1 - pages.length : null;
  const loadMore = async () => {
    if (!accountId || next === null || loading) return;
    const asked = key;
    setLoading(true); setError('');
    try {
      const page = await engine.gateway.archivedDeals(accountId, next);
      if (keyRef.current === asked) setPages(p => p.some(x => x.index === page.index) ? p : [...p, page]);
    } catch (e) {
      if (keyRef.current === asked) setError(e instanceof Error ? e.message : 'Could not load older trades.');
    } finally { if (keyRef.current === asked) setLoading(false); }
  };
  return { pages, next, loading, error, loadMore, shown: pages.reduce((t, p) => t + p.deals.length, 0) };
}

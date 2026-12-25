import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Check, Menu, Minus, Plus, Search, X } from "lucide-react";
import EcosystemSwitch from "@/components/EcosystemSwitch";
import ThemeToggle from "@/components/ThemeToggle";
import TradeMark from "@/components/TradeMark";
import { marketingPlans } from "@/lib/challengeConfig";
import { ALL_PRODUCTS, ECOSYSTEM, FYNX_NEWS } from "@/lib/ecosystem";
import { cn } from "@/lib/utils";
import { forexMarketOpen } from "@/trade-access/instruments";
import { TRADING_CENTRES, centreStatus, formatMinutes } from "@/trade-access/sessions";
import { formatPrice, priceDigits } from "@/trade-chart/bars";
import { FOREX_MARKETS, searchMarkets, STARTER_MARKETS } from "@/trade-chart/markets";
import { ago, useNews } from "@/trade-demo/NewsPanel";
import { DEMO_LEVERAGE, DEMO_SIZES } from "@/trade-demo/specs";
import type { MarketGroup } from "@/trade-chart/types";

/**
 * Public home of FYNX Trade, in the black and white of FYNX Funded. Prices on
 * the board are real (api/market.js); when they do not arrive the board shows
 * the markets without prices, never made-up ones.
 */
const DEMO = "/trade/demo", CHARTS = "/trade/charts", FUNDED = "/trade/access";
const PARTNER_MAIL = "mailto:support@fynxfunded.com?subject=FYNX%20Trade%20partnership";
const chart = (id: string) => `${CHARTS}?m=${encodeURIComponent(id)}`;
const range = (sizes: number[]) => `$${Math.min(...sizes) / 1000}K to $${Math.max(...sizes) / 1000}K`;
const TRADED_PAIRS = FOREX_MARKETS.filter(m => !m.closeOnly).length;
const nav = [["Demo account", "#demo"], ["Platform", "#platform"], ["Markets", "#markets"], ["All of FYNX", "#fynx"], ["FAQ", "#faq"]] as const;
const ring = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const primary = `inline-flex items-center justify-center gap-2 rounded-md bg-primary px-6 py-3.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 ${ring}`;
const ghost = `inline-flex items-center justify-center gap-2 rounded-md border border-border px-6 py-3.5 text-sm font-medium transition-colors hover:bg-secondary ${ring}`;
const h2 = "text-balance text-3xl font-bold tracking-tight sm:text-5xl sm:leading-[1.08]";

const faqs = [
  { q: "Can I place trades today?", a: "Yes, on a demo account. Orders, stops and loss limits work on every market with demo money. Trading on FYNX Funded accounts is not open yet: it switches on account by account once FYNX connects its licensed price feed." },
  { q: "Is the demo free?", a: "Yes. You need a free FYNX login. Demo money has no value and cannot be paid out." },
  { q: "Do I need to download anything?", a: "No. FYNX Trade runs in your web browser on computer, tablet and phone." },
  { q: "What can I trade?", a: `${TRADED_PAIRS} forex pairs, US stocks, stock indices, gold, silver, oil and gas, hundreds of cryptocurrencies, and tokens from decentralised exchanges. ${FOREX_MARKETS.length - TRADED_PAIRS} less common forex pairs have charts with one official price a day.` },
  { q: "Does passing the practice challenge give me a funded account?", a: "No. It uses the same targets and limits as phase 1 of the 2-phase program so you can see if you are ready. A funded account comes from passing a FYNX Funded challenge." },
  { q: "Where do the prices come from?", a: "From public markets: Kraken, Hyperliquid, GeckoTerminal and the European Central Bank. Stocks, indices, commodities and crypto are contracts that follow the real market. Prices can differ from a broker's." },
  { q: "Is the money on a funded account real?", a: "FYNX Funded evaluation and funded-stage accounts are simulated. Balances are virtual. Payout eligibility depends on your accepted agreement." },
];

function useNow(ms = 1000) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const t = window.setInterval(() => setNow(new Date()), ms); return () => window.clearInterval(t); }, [ms]);
  return now;
}

export default function TradeWelcome() {
  const [menu, setMenu] = useState(false);
  return <div className="min-h-screen bg-background text-foreground antialiased">
    <a href="#trade-main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:text-primary-foreground">Skip to main content</a>
    <header className="glass sticky top-0 z-50 border-b">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <TradeMark />
        <nav className="hidden items-center gap-6 lg:flex" aria-label="FYNX Trade">{nav.map(([text, href]) => <a key={href} href={href} className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">{text}</a>)}</nav>
        <div className="flex items-center gap-1 sm:gap-2">
          <Link to={`/login?next=${encodeURIComponent(DEMO)}`} className="hidden rounded-md px-3 py-2 text-sm font-medium hover:bg-secondary lg:block">Log in</Link>
          <span className="hidden sm:block"><ThemeToggle /></span>
          <Link to={DEMO} className={cn(primary, "px-4 py-2.5")}>Free demo</Link>
          <EcosystemSwitch align="right" />
          <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label={menu ? "Close menu" : "Open menu"} className="p-2 lg:hidden">{menu ? <X size={22} /> : <Menu size={22} />}</button>
        </div>
      </div>
      {menu && <div className="border-t bg-background px-4 py-3 lg:hidden">{nav.map(([text, href]) => <a key={href} href={href} onClick={() => setMenu(false)} className="block border-b py-3.5 text-sm">{text}</a>)}<div className="flex items-center gap-5 pt-4 text-sm"><Link to={`/login?next=${encodeURIComponent(DEMO)}`} className="font-semibold">Log in</Link><Link to="/" className="text-muted-foreground">FYNX Funded</Link><span className="ml-auto sm:hidden"><ThemeToggle /></span></div></div>}
    </header>

    <main id="trade-main" tabIndex={-1} className="focus:outline-none">
      <section className="dot-grid" aria-labelledby="trade-hero-title">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 pb-16 pt-14 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-16 lg:pb-28 lg:pt-24">
          <div>
            <h1 id="trade-hero-title" className="text-[2.75rem] font-bold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">Every market. One terminal.</h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">Trade forex, stocks, indices, commodities and crypto from one chart in your browser. Start with demo money, then take the same terminal into your FYNX Funded challenge.</p>
            <div className="mt-9 flex flex-wrap gap-3"><Link to={DEMO} className={primary}>Start free demo <ArrowRight size={16} aria-hidden="true" /></Link><Link to={CHARTS} className={ghost}>Open live charts</Link></div>
            <p className="mt-5 text-sm text-muted-foreground">Demo trading is open. Trading on funded accounts opens soon.</p>
          </div>
          <MarketBoard />
        </div>
      </section>

      <Hours />

      <section id="demo" className="scroll-mt-20 border-b" aria-labelledby="demo-title">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.2fr] lg:py-28">
          <div><h2 id="demo-title" className={h2}>Practice first. Then prove it.</h2><p className="mt-5 max-w-md leading-relaxed text-muted-foreground">Create one FYNX login and choose how to start. The demo and your funded account run on the same trading engine, so what you learn carries over.</p><Link to={DEMO} className={cn(primary, "mt-8")}>Open a demo account</Link></div>
          <div><table className="w-full text-left text-sm" data-testid="demo-compare">
            <thead><tr className="border-b"><td className="py-3" /><th scope="col" className="px-2 py-3 font-semibold sm:px-4 sm:text-base">Demo account</th><th scope="col" className="px-2 py-3 font-semibold sm:px-4 sm:text-base">FYNX Funded</th></tr></thead>
            <tbody>{[["Cost", "Free", "One-time challenge fee"], ["Balance", `${range(DEMO_SIZES)} demo money`, `${range(marketingPlans.map(p => p.accountValue))} simulated account`], ["Rules", "None, or practice the challenge limits", "Target, daily loss and maximum loss"], ["Payouts", "None", "Possible at the funded stage, under your agreement"], ["Trading", "Open now", "Opens soon"]].map(([k, a, b]) => <tr key={k} className="border-b align-top"><th scope="row" className="py-4 pr-2 font-medium text-muted-foreground">{k}</th><td className="px-2 py-4 sm:px-4">{a}</td><td className="px-2 py-4 sm:px-4">{b}</td></tr>)}</tbody>
          </table></div>
        </div>
      </section>

      <section id="platform" className="scroll-mt-20 border-b" aria-labelledby="platform-title">
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:py-28">
          <h2 id="platform-title" className={cn(h2, "max-w-3xl")}>Trade from the chart, not around it.</h2>
          <figure className="mt-12"><picture><source media="(max-width: 767px)" srcSet="/images/fynx-trade-phone.webp" width="780" height="1400" /><img src="/images/fynx-trade-desktop.webp" width="1600" height="965" loading="lazy" alt="The FYNX Trade demo terminal: quotes on the left, a chart with an open trade in the middle, the order panel on the right" className="mx-auto h-auto w-full max-w-md rounded-lg border md:max-w-none" /></picture><figcaption className="mt-3 text-xs text-muted-foreground">The FYNX Trade demo terminal, shown with example prices.</figcaption></figure>
          <dl className="mt-14 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">{[
            ["Buy and sell on the chart", "Set your volume and tap. Your trade appears on the chart with its profit in dollars."],
            ["Drag your stop and target", "Move the lines with your finger or mouse. The order changes when you let go."],
            ["Think in dollars", "Type how much you are willing to lose. The terminal finds the stop price for you."],
            ["Read the market your way", "14 drawing tools, 11 indicators, 8 timeframes and a replay that plays past bars one by one."],
            ["See what is moving", "Lists of forex, stocks, indices, commodities and crypto with today's biggest moves up and down."],
            ["News next to your trade", "Headlines for the market you are looking at, from the FYNX News newsroom."],
            ["Hear about a price", "Set an alert and drag it on the chart. You are told when the market gets there."],
            ["Know when you are ready", "Your demo trades are measured against the real challenge rules, line by line."],
          ].map(([t, d]) => <div key={t} className="border-t pt-5"><dt className="font-semibold">{t}</dt><dd className="mt-2 text-sm leading-relaxed text-muted-foreground">{d}</dd></div>)}</dl>
        </div>
      </section>

      <Markets />

      <section className="border-b" aria-labelledby="engine-title">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:py-28">
          <h2 id="engine-title" className={h2}>Your limits are watched on every price.</h2>
          <ul className="divide-y border-y">{["Orders that would break a rule are refused before they open: wrong side for a stop, not enough margin, a price that is too old.", "Stops, targets and waiting orders are filled by the FYNX engine at its own bid and ask.", "The daily loss limit restarts at 22:00 UTC from your balance. Reaching a limit closes every trade."].map(t => <li key={t} className="flex gap-4 py-5 leading-relaxed"><Check size={18} className="mt-1 shrink-0" aria-hidden="true" />{t}</li>)}</ul>
        </div>
      </section>

      <Headlines />

      <section id="fynx" className="scroll-mt-20 border-b" aria-labelledby="fynx-title">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.6fr] lg:py-28">
          <div><h2 id="fynx-title" className={h2}>One FYNX, connected.</h2><p className="mt-5 max-w-md leading-relaxed text-muted-foreground">Read the news, trade the chart, review it in your journal and prove it in a challenge. Every FYNX platform is one tap away from the others.</p><a href={ALL_PRODUCTS} className={cn(ghost, "mt-8")}>All FYNX products</a></div>
          <ul className="border-t" data-testid="fynx-platforms">{ECOSYSTEM.map(p => { const cls = cn("flex items-center justify-between gap-6 border-b py-4 hover:bg-secondary/50", ring), body = <><span><span className="block font-semibold">{p.name}</span><span className="block text-sm text-muted-foreground">{p.text}</span></span>{p.id === "trade" ? <span className="text-xs text-muted-foreground">You are here</span> : <ArrowUpRight size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />}</>; return <li key={p.id}>{p.href.startsWith("/") ? <Link to={p.href} className={cls}>{body}</Link> : <a href={p.href} className={cls}>{body}</a>}</li>; })}</ul>
        </div>
      </section>

      <section id="partners" className="scroll-mt-20 border-b" aria-labelledby="partners-title">
        <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-8 px-4 py-20 sm:px-6">
          <div className="max-w-2xl"><h2 id="partners-title" className={h2}>Run your firm on FYNX Trade.</h2><p className="mt-5 leading-relaxed text-muted-foreground">We are talking to prop firms and brokers who want a modern browser terminal with evaluation rules built in. Leverage, commission and limits are set per platform.</p></div>
          <a href={PARTNER_MAIL} className={ghost}>Talk about a partnership</a>
        </div>
      </section>

      <Faq />

      <section className="bg-primary text-primary-foreground" aria-labelledby="final-title">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-8 px-4 py-16 sm:px-6 lg:py-20"><h2 id="final-title" className="max-w-xl text-3xl font-bold tracking-tight sm:text-5xl sm:leading-[1.08]">Take your first trade today.</h2><div className="flex flex-wrap gap-3"><Link to={DEMO} className={cn("inline-flex items-center gap-2 rounded-md bg-background px-6 py-3.5 text-sm font-semibold text-foreground hover:opacity-90", ring)}>Start free demo <ArrowRight size={16} aria-hidden="true" /></Link><Link to="/challenges" className={cn("inline-flex items-center rounded-md border border-current px-6 py-3.5 text-sm font-medium hover:opacity-80", ring)}>See the challenges</Link></div></div>
      </section>
    </main>

    <footer>
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div><TradeMark /><p className="mt-4 max-w-xs text-sm text-muted-foreground">The web trading platform of the FYNX ecosystem.</p></div>
        {([
          ["Trade", [["Demo account", DEMO], ["Live charts", CHARTS], ["Funded terminal", FUNDED], ["Lot size calculator", "/rules#position-size"]]],
          ["FYNX", [...ECOSYSTEM.filter(p => p.id !== "trade").map(p => [p.name, p.href] as [string, string]), ["Support", "mailto:support@fynxfunded.com"]]],
          ["Legal", [["Terms of Service", "/terms"], ["Privacy Policy", "/privacy"], ["Risk Disclosure", "/risk-disclosure"], ["Refund Policy", "/refund-policy"]]],
        ] as [string, string[][]][]).map(([head, links]) => <div key={head}><p className="text-sm font-semibold">{head}</p><ul className="mt-4 space-y-3 text-sm text-muted-foreground">{links.map(([l, to]) => <li key={l}>{/^(https?:|mailto:)/.test(to) ? <a href={to} className="hover:text-foreground">{l}</a> : <Link to={to} className="hover:text-foreground">{l}</Link>}</li>)}</ul></div>)}
      </div>
      <div className="mx-auto max-w-7xl border-t px-4 py-6 text-xs leading-relaxed text-muted-foreground sm:px-6"><p>Trading carries a high level of risk and is not suitable for everyone. Demo money has no value. FYNX Funded evaluation and funded-stage accounts are simulated and balances are virtual. Market prices come from public sources and can differ from a broker&rsquo;s. Trading on funded accounts is not open yet.</p><p className="mt-3">© {new Date().getFullYear()} FYNX. All rights reserved.</p></div>
    </footer>
  </div>;
}

interface BoardRow { id: string; symbol: string; name: string; price?: number; change?: number; line?: number[] }
const BOARD: BoardRow[] = [["HL:BTC", "BTC/USD", "Bitcoin"], ["HL:ETH", "ETH/USD", "Ethereum"], ["HL:xyz:GOLD", "GOLD", "Gold"], ["HL:xyz:SP500", "US500", "S&P 500"], ["HL:xyz:XYZ100", "US100", "US Tech 100"], ["HL:xyz:NVDA", "NVDA", "Nvidia"], ["HL:xyz:TSLA", "TSLA", "Tesla"], ["HL:xyz:CL", "WTI", "WTI crude oil"]].map(([id, symbol, name]) => ({ id, symbol, name }));

/** Real prices and their last 24 hours, refreshed every minute through this site. */
function MarketBoard() {
  const [rows, setRows] = useState<BoardRow[]>(BOARD), [time, setTime] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    const read = () => { if (document.visibilityState !== "visible") return; fetch("/api/market?src=board").then(r => (r.ok ? r.json() : Promise.reject())).then((d: { time: number; markets: BoardRow[] }) => {
      if (!active || !Array.isArray(d?.markets)) return;
      const got = new Map(d.markets.filter(m => (m?.price ?? 0) > 0 && Number.isFinite(m.change) && Array.isArray(m.line) && m.line.length > 1).map(m => [m.id, m]));
      setRows(BOARD.map(b => ({ ...b, ...(got.has(b.id) ? { price: got.get(b.id)!.price, change: got.get(b.id)!.change, line: got.get(b.id)!.line } : {}) }))); setTime(got.size ? d.time : null);
    }).catch(() => { /* the board stays without prices */ }); };
    read(); const t = window.setInterval(read, 60_000);
    return () => { active = false; window.clearInterval(t); };
  }, []);
  return <section aria-label="Markets" className="rounded-lg border bg-background" data-testid="market-board">
    <ul className="divide-y">{rows.map(r => <li key={r.id}><Link to={chart(r.id)} className={cn("flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-secondary sm:px-5", ring)}>
      <span className="w-24 shrink-0 sm:w-32"><span className="block text-sm font-semibold">{r.symbol}</span><span className="block truncate text-xs text-muted-foreground">{r.name}</span></span>
      <span className="min-w-0 flex-1">{r.line && <Spark values={r.line} />}</span>
      <span className="w-20 shrink-0 text-right">{r.price ? <><span className="block font-mono text-sm tabular-nums">{formatPrice(r.price, Math.min(4, priceDigits(r.price)))}</span><span className="block font-mono text-xs tabular-nums text-muted-foreground"><span aria-hidden="true">{(r.change ?? 0) >= 0 ? "▲ " : "▼ "}</span><span className="sr-only">{(r.change ?? 0) >= 0 ? "up " : "down "}</span>{Math.abs(r.change ?? 0).toFixed(2)}%</span></> : <span className="text-xs text-muted-foreground">Open chart</span>}</span>
    </Link></li>)}</ul>
    {time && <p className="border-t px-4 py-2.5 text-xs text-muted-foreground sm:px-5">Last 24 hours. Updated {new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.</p>}
  </section>;
}
function Spark({ values }: { values: number[] }) {
  const lo = Math.min(...values), hi = Math.max(...values), y = (v: number) => 30 - ((v - lo) / (hi - lo || 1)) * 28;
  return <svg viewBox="0 0 160 32" preserveAspectRatio="none" className="h-8 w-full" aria-hidden="true"><polyline points={values.map((v, i) => `${((i / (values.length - 1)) * 160).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>;
}

/** Which trading centres are open, from the visitor's clock. */
function Hours() {
  const now = useNow();
  return <section aria-label="Market hours" className="border-y"><ul className="mx-auto grid max-w-7xl grid-cols-2 lg:grid-cols-5" data-testid="session-strip">
    {TRADING_CENTRES.map(c => { const s = now ? centreStatus(c, now) : null; return <li key={c.id} className="border-b px-4 py-4 text-sm odd:border-r sm:px-6 lg:border-b-0 lg:border-r"><span className="flex items-center gap-2 font-medium"><span className={cn("h-2 w-2 rounded-full border border-foreground", s?.open && "bg-foreground")} aria-hidden="true" />{c.city}</span><span className="mt-1 block text-xs text-muted-foreground">{s ? <><span className="font-mono">{s.localTime}</span> · {s.open ? `closes in ${formatMinutes(s.minutesToChange!)}` : s.minutesToChange !== null ? `opens in ${formatMinutes(s.minutesToChange)}` : "closed"}</> : " "}</span></li>; })}
    <li className="col-span-2 px-4 py-4 text-sm sm:px-6 lg:col-span-1"><span className="font-medium">Forex is {now && forexMarketOpen(now) ? "open" : "closed"}</span><span className="mt-1 block text-xs text-muted-foreground">Crypto and contracts trade 24/7</span></li>
  </ul></section>;
}

/** Today's stories from FYNX News. The section stays away when they do not load. */
function Headlines() {
  const items = useNews("all")?.items.slice(0, 5) ?? [];
  if (!items.length) return null;
  return <section className="border-b" aria-labelledby="news-title"><div className="mx-auto grid max-w-7xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.6fr] lg:py-28">
    <div><h2 id="news-title" className={h2}>Today's market news</h2><p className="mt-5 max-w-md text-muted-foreground">From the FYNX News newsroom, next to your chart in the terminal.</p><a href={`${FYNX_NEWS}/news`} className={cn(ghost, "mt-8")}>Open FYNX News</a></div>
    <ul className="border-t">{items.map(i => <li key={i.id} className="border-b"><a href={i.url} className={cn("block py-4 hover:bg-secondary/50", ring)}><span className="block font-medium leading-snug">{i.title}</span><span className="mt-1 block text-xs text-muted-foreground">{i.source}, {ago(i.time)}</span></a></li>)}</ul>
  </div></section>;
}

const GROUPS: { group: MarketGroup; text: string; examples: [string, string][] }[] = [
  { group: "Forex", text: `${TRADED_PAIRS} pairs: majors and crosses`, examples: [["EUR/USD", "FX:EURUSD"], ["GBP/JPY", "FX:GBPJPY"], ["USD/CAD", "FX:USDCAD"]] },
  { group: "Stocks", text: "US companies, open around the clock", examples: [["Nvidia", "HL:xyz:NVDA"], ["Apple", "HL:xyz:AAPL"], ["Tesla", "HL:xyz:TSLA"]] },
  { group: "Indices", text: "The big stock indices", examples: [["US500", "HL:xyz:SP500"], ["US100", "HL:xyz:XYZ100"]] },
  { group: "Commodities", text: "Metals and energy", examples: [["Gold", "HL:xyz:GOLD"], ["Silver", "HL:xyz:SILVER"], ["Oil", "HL:xyz:CL"]] },
  { group: "Crypto", text: "Hundreds of coins, day and night", examples: [["Bitcoin", "HL:BTC"], ["Ethereum", "HL:ETH"], ["Solana", "HL:SOL"]] },
  { group: "Tokens", text: "New tokens on Solana, Base, Ethereum and more", examples: [["Browse tokens", ""]] },
];

function Markets() {
  const [q, setQ] = useState(""), navigate = useNavigate(), results = useMemo(() => (q.trim() ? searchMarkets([...FOREX_MARKETS, ...STARTER_MARKETS], q).slice(0, 6) : []), [q]);
  return <section id="markets" className="scroll-mt-20 border-b" aria-labelledby="markets-title">
    <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:py-28">
      <div className="flex flex-wrap items-end justify-between gap-8"><h2 id="markets-title" className={h2}>What you can trade</h2>
        <form role="search" className="relative w-full max-w-sm" onSubmit={e => { e.preventDefault(); if (results[0]) navigate(chart(results[0].id)); }}><Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} aria-label="Find a market" placeholder="Find a market: gold, Apple, yen" autoComplete="off" className="w-full rounded-md border bg-background py-3 pl-10 pr-3 text-base outline-none focus:ring-2 focus:ring-ring sm:text-sm" />
          {q.trim() && <ul className="absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-md border bg-card shadow-xl">{results.length ? results.map(m => <li key={m.id}><Link to={chart(m.id)} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-secondary"><span className="font-semibold">{m.symbol}</span><span className="truncate text-xs text-muted-foreground">{m.name}</span></Link></li>) : <li className="px-4 py-3 text-sm text-muted-foreground">Not in the quick list. <Link to={CHARTS} className="text-foreground underline">Search every market in the charts</Link></li>}</ul>}</form>
      </div>
      <ul className="mt-12 border-t" data-testid="market-groups">{GROUPS.map(g => <li key={g.group} className="grid gap-x-8 gap-y-2 border-b py-6 sm:grid-cols-[180px_1fr_auto] sm:items-baseline"><h3 className="text-xl font-semibold tracking-tight">{g.group}</h3><p className="text-muted-foreground">{g.text}. <span className="whitespace-nowrap">Demo leverage 1:{DEMO_LEVERAGE[g.group]}.</span></p><p className="flex flex-wrap gap-x-5 gap-y-2 text-sm">{g.examples.map(([l, id]) => <Link key={l} to={id ? chart(id) : CHARTS} className="inline-flex items-center gap-1 font-medium underline decoration-border underline-offset-4 hover:decoration-foreground">{l}<ArrowUpRight size={13} aria-hidden="true" /></Link>)}</p></li>)}</ul>
    </div>
  </section>;
}

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return <section id="faq" className="scroll-mt-20" aria-labelledby="trade-faq-title"><div className="mx-auto grid max-w-7xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.6fr] lg:py-28">
    <div><h2 id="trade-faq-title" className={h2}>Questions</h2><p className="mt-4 text-sm text-muted-foreground">Something else? <a href="mailto:support@fynxfunded.com" className="text-foreground underline underline-offset-4">support@fynxfunded.com</a></p></div>
    <div className="border-t">{faqs.map((f, i) => <div key={f.q} className="border-b"><h3><button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className={cn("flex w-full items-center justify-between gap-4 py-5 text-left font-medium", ring)}>{f.q}{open === i ? <Minus size={16} className="shrink-0" aria-hidden="true" /> : <Plus size={16} className="shrink-0" aria-hidden="true" />}</button></h3>{open === i && <p className="max-w-2xl pb-6 leading-relaxed text-muted-foreground">{f.a}</p>}</div>)}</div>
  </div></section>;
}

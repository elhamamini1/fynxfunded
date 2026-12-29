import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Menu, Plus, Search, X } from "lucide-react";
import EcosystemSwitch from "@/components/EcosystemSwitch";
import ThemeToggle from "@/components/ThemeToggle";
import TradeMark from "@/components/TradeMark";
import { marketingPlans } from "@/lib/challengeConfig";
import { ALL_PRODUCTS, ECOSYSTEM, FYNX_NEWS } from "@/lib/ecosystem";
import { cn } from "@/lib/utils";
import { FOREX_MARKETS, searchMarkets, STARTER_MARKETS } from "@/trade-chart/markets";
import { ago, useNews } from "@/trade-demo/NewsPanel";
import { DEMO_LEVERAGE, DEMO_SIZES } from "@/trade-demo/specs";
import type { MarketGroup } from "@/trade-chart/types";
import Hours from "./trade-welcome/Hours";
import MarketStage from "./trade-welcome/MarketStage";
import Tour from "./trade-welcome/Tour";
import { CHARTS, DEMO, FUNDED, chartOf, ghost, h2, primary, ring, wrap } from "./trade-welcome/shared";

/**
 * Public home of FYNXnews Trade, in black and white. The first screen is the
 * market itself: real prices (api/market.js) and a pretend trade on them. When
 * prices do not arrive it shows the terminal, never made-up numbers.
 */
const PARTNER_MAIL = "mailto:support@fynxfunded.com?subject=FYNXnews%20Trade%20partnership";
const range = (sizes: number[]) => `$${Math.min(...sizes) / 1000}K to $${Math.max(...sizes) / 1000}K`;
const TRADED_PAIRS = FOREX_MARKETS.filter(m => !m.closeOnly).length;
const LOGIN = `/login?next=${encodeURIComponent(DEMO)}`;
const nav = [["Platform", "#platform"], ["Demo or funded", "#demo"], ["Markets", "#markets"], ["FAQ", "#faq"], ["All of FYNX", "#fynx"]] as const;

const faqs = [
  { q: "Can I place trades today?", a: "Yes, on a demo account. Orders, stops and loss limits work on every market with demo money. Trading on FYNX Funded accounts is not open yet: it switches on account by account once FYNX connects its licensed price feed." },
  { q: "Is the demo free?", a: "Yes. You need a free FYNX login. Demo money has no value and cannot be paid out." },
  { q: "Do I need to download anything?", a: "No. FYNXnews Trade runs in your web browser on a computer, tablet or phone. Sign in with the same account and check that your portfolio has synced before switching devices." },
  { q: "What can I trade?", a: `${TRADED_PAIRS} forex pairs, US stock contracts, stock indices, gold, silver, oil and gas, hundreds of cryptocurrencies, and tokens from decentralised exchanges. ${FOREX_MARKETS.length - TRADED_PAIRS} less common forex pairs have charts with one official price a day.` },
  { q: "Does passing the practice challenge give me a funded account?", a: "No. It uses the same targets and limits as phase 1 of the 2-phase program so you can see if you are ready. A funded account comes from passing a FYNX Funded challenge." },
  { q: "Where do the prices come from?", a: "From public markets: Kraken, Hyperliquid, GeckoTerminal and the European Central Bank. Stocks, indices, commodities and crypto are contracts that follow the real market. Prices can differ from a broker's." },
  { q: "Is the money on a funded account real?", a: "FYNX Funded evaluation and funded-stage accounts are simulated. Balances are virtual. Payout eligibility depends on your accepted agreement." },
];

export default function TradeWelcome() {
  const [menu, setMenu] = useState(false);
  return <div className="trade-welcome min-h-screen bg-background text-foreground antialiased">
    <a href="#trade-main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:text-primary-foreground">Skip to main content</a>
    <header className="sticky top-0 z-50 border-b bg-background">
      <div className={cn(wrap, "flex h-16 items-center justify-between gap-1 sm:gap-4")}>
        <TradeMark />
        <nav className="hidden items-center gap-7 lg:flex" aria-label="FYNXnews Trade">{nav.map(([text, href]) => <a key={href} href={href} className={cn("py-3 text-[15px] text-muted-foreground transition-colors hover:text-foreground", ring)}>{text}</a>)}</nav>
        <div className="flex items-center gap-2">
          <Link to={LOGIN} className={cn("hidden px-3 py-3 text-[15px] font-medium hover:underline lg:block", ring)}>Log in</Link>
          <span className="hidden sm:block"><ThemeToggle /></span>
          <span className="hidden sm:block"><EcosystemSwitch align="right" /></span>
          <Link to={DEMO} className={cn(primary, "min-h-[44px] whitespace-nowrap px-2 text-[13px] sm:px-4 sm:text-sm")}>Free demo</Link>
          <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label={menu ? "Close menu" : "Open menu"} className={cn("-mr-2.5 grid h-11 w-11 place-items-center lg:hidden", ring)}>{menu ? <X size={24} /> : <Menu size={24} />}</button>
        </div>
      </div>
      {menu && <div className={cn(wrap, "max-h-[calc(100dvh-4rem)] overflow-y-auto border-t bg-background pb-6 lg:hidden")}>{nav.map(([text, href]) => <a key={href} href={href} onClick={() => setMenu(false)} className="flex min-h-[56px] items-center border-b text-lg font-medium">{text}</a>)}<div className="flex min-h-[56px] items-center gap-6 pt-3 text-[15px]"><Link to={LOGIN} className="py-3 font-semibold">Log in</Link><Link to="/" className="py-3 text-muted-foreground">FYNX Funded</Link><span className="ml-auto sm:hidden"><ThemeToggle /></span></div></div>}
    </header>

    <main id="trade-main" tabIndex={-1} className="focus:outline-none">
      <div className={cn(wrap, "grid gap-x-16 gap-y-6 pb-10 pt-10 sm:pt-14 lg:grid-cols-[1.25fr_1fr] lg:items-end lg:pb-12")}>
        <h1 className="text-[clamp(2.9rem,6.4vw,5.5rem)] font-semibold leading-[.95] tracking-[-0.055em]">Every market. <span className="block">One terminal.</span></h1>
        <div><p className="max-w-lg text-[17px] leading-relaxed text-muted-foreground">Start with $100,000 in virtual money. Practice stock contracts, crypto and forex in your browser, then follow your portfolio on iPhone or computer.</p>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:flex"><Link to={DEMO} className={cn(primary, "px-3 sm:px-6")}>Start free demo</Link><Link to={CHARTS} className={cn(ghost, "px-3 sm:px-6")}>Open live charts</Link></div>
          <p className="mt-4 text-[13px] text-muted-foreground">Free with a verified FYNX login. Funded trading is paused.</p></div>
      </div>
      <MarketStage />
      <Tour />
      <Paths />
      <Markets />
      <Hours />
      <Headlines />
      <Faq />
      <Family />
      <section className="bg-foreground text-background" aria-labelledby="final-title">
        <div className={cn(wrap, "py-16 lg:py-24")}><h2 id="final-title" className="max-w-4xl text-[clamp(2.75rem,7.5vw,6.5rem)] font-semibold leading-[.95] tracking-[-0.055em]">Take your first trade today.</h2><div className="mt-9 grid gap-3 sm:flex"><Link to={DEMO} className={cn("inline-flex min-h-[52px] items-center justify-center gap-2 bg-background px-7 text-[15px] font-semibold text-foreground hover:opacity-85", ring)}>Start free demo <ArrowRight size={17} aria-hidden="true" /></Link><Link to="/challenges" className={cn("inline-flex min-h-[52px] items-center justify-center border border-current px-7 text-[15px] font-semibold hover:opacity-75", ring)}>See the challenges</Link></div></div>
      </section>
    </main>
    <Footer />
  </div>;
}

/** Demo and funded, side by side. */
function Paths() {
  const paths = [
    { name: "Demo account", big: "Free", dark: false, cta: <Link to={DEMO} className={cn(primary, "mt-8 w-full")}>Open a demo account</Link>, rows: [["Balance", `${range(DEMO_SIZES)} demo money`], ["Rules", "None, or practice the challenge limits"], ["Payouts", "None"], ["Trading", "Open now"]] },
    { name: "FYNX Funded", big: "One-time fee", dark: true, cta: <Link to="/challenges" className={cn("mt-8 inline-flex min-h-[48px] w-full items-center justify-center border border-current px-6 text-[15px] font-semibold hover:opacity-75", ring)}>See the rules and sizes</Link>, rows: [["Balance", `${range(marketingPlans.map(p => p.accountValue))} simulated account`], ["Rules", "Target, daily loss and maximum loss"], ["Payouts", "Possible at the funded stage, under your agreement"], ["Trading", "Paused"]] },
  ];
  return <section id="demo" className="scroll-mt-16 border-b" aria-labelledby="demo-title"><div className={cn(wrap, "py-16 lg:py-24")}>
    <h2 id="demo-title" className={h2}>Practice first. Then prove it.</h2>
    <div className="mt-9 grid gap-4 lg:grid-cols-2 lg:gap-0" data-testid="demo-compare">{paths.map(p => <div key={p.name} className={cn("flex flex-col border border-foreground p-6 sm:p-10", p.dark && "bg-foreground text-background")}>
      <h3 className="text-lg font-semibold">{p.name}</h3><p className="mt-2 text-[clamp(2.5rem,5.2vw,4.5rem)] font-semibold leading-none tracking-[-0.05em]">{p.big}</p>
      <dl className="mt-8 flex-1">{p.rows.map(([k, v]) => <div key={k} className={cn("grid grid-cols-[84px_1fr] gap-4 border-t py-3.5 text-[15px]", p.dark ? "border-background/20" : "border-foreground/20")}><dt className="opacity-65">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl>{p.cta}
    </div>)}</div>
    <div className="mt-14 grid gap-8 lg:grid-cols-[1fr_2fr] lg:gap-16"><h3 className="text-2xl font-semibold leading-tight tracking-[-0.03em]">Your limits are watched on every price.</h3><ul className="grid gap-6 text-[15px] leading-relaxed text-muted-foreground sm:grid-cols-3">{["An order that would break a rule is refused before it opens.", "Stops, targets and waiting orders are filled by the FYNX engine at its own bid and ask.", "The daily loss limit restarts at 22:00 UTC. Reaching a limit closes every trade."].map(t => <li key={t}>{t}</li>)}</ul></div>
  </div></section>;
}

const GROUPS: { group: MarketGroup; text: string; examples: [string, string][] }[] = [
  { group: "Forex", text: `${TRADED_PAIRS} pairs: majors and crosses`, examples: [["EUR/USD", "FX:EURUSD"], ["GBP/JPY", "FX:GBPJPY"], ["USD/CAD", "FX:USDCAD"]] },
  { group: "Stocks", text: "Contracts linked to US companies", examples: [["Nvidia", "HL:xyz:NVDA"], ["Apple", "HL:xyz:AAPL"], ["Tesla", "HL:xyz:TSLA"]] },
  { group: "Indices", text: "The big stock indices", examples: [["US500", "HL:xyz:SP500"], ["US100", "HL:xyz:XYZ100"]] },
  { group: "Commodities", text: "Metals and energy", examples: [["Gold", "HL:xyz:GOLD"], ["Silver", "HL:xyz:SILVER"], ["Oil", "HL:xyz:CL"]] },
  { group: "Crypto", text: "Hundreds of coins, day and night", examples: [["Bitcoin", "HL:BTC"], ["Ethereum", "HL:ETH"], ["Solana", "HL:SOL"]] },
  { group: "Tokens", text: "New tokens on Solana, Base, Ethereum and more", examples: [["Browse tokens", ""]] },
];

function Markets() {
  const [q, setQ] = useState(""), navigate = useNavigate(), results = useMemo(() => (q.trim() ? searchMarkets([...FOREX_MARKETS, ...STARTER_MARKETS], q).slice(0, 6) : []), [q]);
  return <section id="markets" className="scroll-mt-16 border-b" aria-labelledby="markets-title"><div className={cn(wrap, "py-16 lg:py-24")}>
    <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-7"><h2 id="markets-title" className={h2}>What you can trade</h2>
      <form role="search" className="relative w-full max-w-md" onSubmit={e => { e.preventDefault(); if (results[0]) navigate(chartOf(results[0].id)); }}><Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} aria-label="Find a market" placeholder="Try gold, Apple or yen" autoComplete="off" className="h-[52px] w-full border border-foreground/40 bg-background pl-12 pr-4 text-base outline-none focus:border-foreground" />
        {q.trim() && <ul className="absolute inset-x-0 top-full z-20 border border-t-0 border-foreground bg-background">{results.length ? results.map(m => <li key={m.id}><Link to={chartOf(m.id)} className="flex min-h-[48px] items-center justify-between gap-3 px-4 text-[15px] hover:bg-secondary"><span className="font-semibold">{m.symbol}</span><span className="truncate text-[13px] text-muted-foreground">{m.name}</span></Link></li>) : <li className="px-4 py-3 text-[15px] text-muted-foreground">Not in the quick list. <Link to={CHARTS} className="text-foreground underline">Search every market in the charts</Link></li>}</ul>}</form>
    </div>
    <ul className="mt-10 grid border-l border-t sm:grid-cols-2 lg:grid-cols-3" data-testid="market-groups">{GROUPS.map(g => <li key={g.group} className="flex flex-col border-b border-r p-5 sm:p-7">
      <div className="flex items-baseline justify-between gap-4"><h3 className="text-[1.6rem] font-semibold tracking-[-0.035em]">{g.group}</h3><span className="text-[13px] text-muted-foreground">Leverage <b className="ml-1 text-lg font-semibold tabular-nums text-foreground">1:{DEMO_LEVERAGE[g.group]}</b></span></div>
      <p className="mt-1.5 text-[15px] text-muted-foreground">{g.text}</p>
      <p className="mt-4 flex flex-wrap gap-x-6 text-[15px]">{g.examples.map(([l, id]) => <Link key={l} to={id ? chartOf(id) : CHARTS} className={cn("inline-flex min-h-[44px] items-center font-semibold underline decoration-foreground/35 underline-offset-[6px] hover:decoration-foreground", ring)}>{l}</Link>)}</p></li>)}</ul>
    <p className="mt-4 text-[13px] text-muted-foreground">Leverage shown is for the demo. Leverage makes gains and losses larger.</p>
  </div></section>;
}

/** Today's stories from FYNX News. The section stays away when they do not load. */
function Headlines() {
  const items = useNews("all")?.items.slice(0, 4) ?? [];
  if (!items.length) return null;
  return <section className="border-b" aria-labelledby="news-title"><div className={cn(wrap, "py-16 lg:py-24")}>
    <div className="flex flex-wrap items-end justify-between gap-6"><h2 id="news-title" className={h2}>Today’s market news</h2><a href={`${FYNX_NEWS}/news`} className={cn("inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold underline decoration-foreground/40 underline-offset-[6px]", ring)}>Open FYNX News<ArrowUpRight size={16} aria-hidden="true" /></a></div>
    <ul className="mt-9 grid border-t sm:grid-cols-2 lg:grid-cols-4">{items.map(i => <li key={i.id} className="border-b lg:border-b-0 lg:border-r lg:last:border-r-0"><a href={i.url} className={cn("block h-full py-5 hover:underline sm:pr-6 lg:px-6 lg:first:pl-0", ring)}><span className="block text-[17px] font-semibold leading-snug tracking-[-0.015em]">{i.title}</span><span className="mt-3 block text-[13px] text-muted-foreground">{i.source}, {ago(i.time)}</span></a></li>)}</ul>
  </div></section>;
}

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return <section id="faq" className="scroll-mt-16 border-b" aria-labelledby="trade-faq-title"><div className={cn(wrap, "grid gap-8 py-16 lg:grid-cols-[1fr_1.9fr] lg:gap-16 lg:py-24")}>
    <div><h2 id="trade-faq-title" className={h2}>Questions</h2><p className="mt-4 text-[15px] text-muted-foreground">Something else? <a href="mailto:support@fynxfunded.com" className="inline-block py-2 text-foreground underline underline-offset-4">support@fynxfunded.com</a></p></div>
    <div className="border-t">{faqs.map((f, i) => <div key={f.q} className="border-b"><h3><button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className={cn("flex min-h-[60px] w-full items-center justify-between gap-5 py-3 text-left text-[17px] font-semibold tracking-[-0.01em]", ring)}>{f.q}<Plus size={20} className={cn("shrink-0 transition-transform motion-reduce:transition-none", open === i && "rotate-45")} aria-hidden="true" /></button></h3>{open === i && <p className="max-w-2xl pb-6 text-[15px] leading-relaxed text-muted-foreground">{f.a}</p>}</div>)}</div>
  </div></section>;
}

/** Every FYNX platform, and the partner contact. */
function Family() {
  return <section id="fynx" className="scroll-mt-16" aria-labelledby="fynx-title"><div className={cn(wrap, "py-16 lg:py-24")}>
    <div className="flex flex-wrap items-end justify-between gap-6"><h2 id="fynx-title" className={h2}>One FYNX, connected.</h2><a href={ALL_PRODUCTS} className={cn("inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold underline decoration-foreground/40 underline-offset-[6px]", ring)}>All FYNX products<ArrowUpRight size={16} aria-hidden="true" /></a></div>
    <ul className="mt-9 grid border-t sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-4" data-testid="fynx-platforms">{ECOSYSTEM.filter(p => p.id !== "trade").map(p => { const cls = cn("flex min-h-[76px] flex-col justify-center border-b py-3 hover:underline", ring), body = <><span className="text-[17px] font-semibold tracking-[-0.01em]">{p.name}</span><span className="text-[13px] text-muted-foreground">{p.text}</span></>; return <li key={p.id}>{p.href.startsWith("/") ? <Link to={p.href} className={cls}>{body}</Link> : <a href={p.href} className={cls}>{body}</a>}</li>; })}</ul>
    <div id="partners" className="mt-12 flex flex-wrap items-center justify-between gap-6 border border-foreground/40 p-6 sm:p-8"><div className="max-w-2xl"><h3 className="text-2xl font-semibold tracking-[-0.03em]">Run your firm on FYNXnews Trade.</h3><p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">For prop firms and brokers who want a browser terminal with evaluation rules built in.</p></div><a href={PARTNER_MAIL} className={cn(ghost, "w-full sm:w-auto")}>Talk about a partnership</a></div>
  </div></section>;
}

function Footer() {
  const columns: [string, string[][]][] = [
    ["Trade", [["Demo account", DEMO], ["Live charts", CHARTS], ["Funded terminal", FUNDED], ["Lot size calculator", "/rules#position-size"]]],
    ["Legal", [["Terms of Service", "/terms"], ["Privacy Policy", "/privacy"], ["Risk Disclosure", "/risk-disclosure"], ["Refund Policy", "/refund-policy"]]],
  ];
  return <footer><div className={cn(wrap, "py-12")}>
    <div className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-[2fr_1fr_1fr]"><div className="col-span-2 lg:col-span-1"><TradeMark /><p className="mt-3 max-w-xs text-[15px] text-muted-foreground">The web trading platform of FYNX.</p><a href="mailto:support@fynxfunded.com" className="mt-2 inline-flex min-h-[44px] items-center text-[15px] underline underline-offset-4">support@fynxfunded.com</a></div>
      {columns.map(([head, links]) => <div key={head}><p className="text-[15px] font-semibold">{head}</p><ul className="mt-2 text-[15px] text-muted-foreground">{links.map(([l, to]) => <li key={l}><Link to={to} className="inline-flex min-h-[44px] items-center hover:text-foreground hover:underline">{l}</Link></li>)}</ul></div>)}</div>
    <div className="mt-10 border-t pt-6 text-[13px] leading-relaxed text-muted-foreground"><p className="max-w-4xl">Trading carries a high level of risk and is not suitable for everyone. Demo money has no value. FYNX Funded evaluation and funded-stage accounts are simulated and balances are virtual. Market prices come from public sources and can differ from a broker’s. Trading on funded accounts is not open yet.</p><p className="mt-3">© {new Date().getFullYear()} FYNX. All rights reserved.</p></div>
  </div></footer>;
}

import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Menu, Plus, Search, X } from "lucide-react";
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
import { DRAWN } from "./trade-welcome/facts";
import Field from "./trade-welcome/Field";
import Hours from "./trade-welcome/Hours";
import MarketStage from "./trade-welcome/MarketStage";
import Tour from "./trade-welcome/Tour";
import { CHARTS, DEMO, FUNDED, chartOf, ghost, h2, pad, primary, ring, section, under, wrap } from "./trade-welcome/shared";
import { useBoard } from "./trade-welcome/useBoard";

/**
 * Public home of FYNXnews Trade, in the look of FYNX Data. Prices are real
 * (api/market.js); when they do not arrive the page shows none, never made-up
 * numbers. The small terminal says that its prices are an example.
 */
const PARTNER_MAIL = "mailto:support@fynxfunded.com?subject=FYNXnews%20Trade%20partnership";
const range = (sizes: number[]) => `$${Math.min(...sizes) / 1000}K to $${Math.max(...sizes) / 1000}K`;
const TRADED_PAIRS = FOREX_MARKETS.filter(m => !m.closeOnly).length;
const LOGIN = `/login?next=${encodeURIComponent(DEMO)}`;
const nav = [["Platform", "#platform"], ["Demo or funded", "#demo"], ["Markets", "#markets"], ["FAQ", "#faq"]] as const;
/** The same row stands at the top of the other FYNX sites. */
const PLATFORMS = [["FYNX", "https://www.fynxfinanceworld.com/"], ["Trade", "/trade"], ["Data", "https://data.fynxfinanceworld.com/"], ["API", "https://www.fynxfinanceworld.com/api/"], ["Enterprise", "https://www.fynxfinanceworld.com/enterprise/"], ["Terminal", `${FYNX_NEWS}/terminal`]] as const;

const faqs = [
  { q: "Can I place trades today?", a: "Yes, on a demo account. Orders, stops and loss limits work on every market with demo money. Trading on FYNX Funded accounts is not open yet: it switches on account by account once FYNX connects its licensed price feed." },
  { q: "Is the demo free?", a: "Yes. You need a free FYNX login. Demo money has no value and cannot be paid out." },
  { q: "Do I need to download anything?", a: "No. FYNXnews Trade runs in your web browser on a computer, tablet or phone. Sign in with the same account and check that your portfolio has synced before switching devices." },
  { q: "What is inside the terminal?", a: DRAWN },
  { q: "What can I trade?", a: `${TRADED_PAIRS} forex pairs, US stock contracts, stock indices, gold, silver, oil and gas, hundreds of cryptocurrencies, and tokens from decentralised exchanges. ${FOREX_MARKETS.length - TRADED_PAIRS} less common forex pairs have charts with one official price a day.` },
  { q: "Does passing the practice challenge give me a funded account?", a: "No. It uses the same targets and limits as the 1-, 2- and 3-phase programs so you can see if you are ready. A funded account comes from passing a FYNX Funded challenge." },
  { q: "Where do the prices come from?", a: "From public markets: Kraken, Hyperliquid, GeckoTerminal and the European Central Bank. Stocks, indices, commodities and crypto are contracts that follow the real market. Prices can differ from a broker's." },
  { q: "Is the money on a funded account real?", a: "FYNX Funded evaluation and funded-stage accounts are simulated. Balances are virtual. Payout eligibility depends on your accepted agreement." },
];

export default function TradeWelcome() {
  const [menu, setMenu] = useState(false), board = useBoard(), bitcoin = board.rows.find(r => r.id === "HL:BTC" && r.line);
  return <div className="trade-welcome min-h-screen bg-background text-foreground antialiased">
    <a href="#trade-main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:text-primary-foreground">Skip to main content</a>
    <header className="sticky top-0 z-50 border-b bg-background">
      <div className={cn(wrap, "flex h-[60px] items-center gap-4 lg:gap-7")}>
        <TradeMark />
        <nav className="hidden items-center gap-6 lg:flex" aria-label="FYNXnews Trade">{nav.map(([text, href]) => <a key={href} href={href} className={cn("py-3 text-sm text-muted-foreground transition-colors hover:text-foreground", ring)}>{text}</a>)}</nav>
        <div className="ml-auto flex items-center gap-2">
          <Link to={LOGIN} className={cn("hidden px-3 py-3 text-sm font-medium hover:underline lg:block", ring)}>Log in</Link>
          <span className="hidden sm:block"><ThemeToggle /></span>
          <span className="hidden sm:block"><EcosystemSwitch align="right" /></span>
          <Link to={DEMO} className={cn(primary, "min-h-[44px] whitespace-nowrap px-4 text-sm")}>Free demo</Link>
          <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label={menu ? "Close menu" : "Open menu"} className={cn("-mr-2.5 grid h-11 w-11 place-items-center lg:hidden", ring)}>{menu ? <X size={24} /> : <Menu size={24} />}</button>
        </div>
      </div>
      {menu && <div className={cn(wrap, "max-h-[calc(100dvh-4rem)] overflow-y-auto border-t bg-background pb-6 lg:hidden")}>{nav.map(([text, href]) => <a key={href} href={href} onClick={() => setMenu(false)} className="flex min-h-[56px] items-center border-b text-lg font-medium">{text}</a>)}<div className="flex min-h-[56px] items-center gap-6 pt-3 text-[15px]"><Link to={LOGIN} className="py-3 font-semibold">Log in</Link><Link to="/" className="py-3 text-muted-foreground">FYNX Funded</Link><span className="ml-auto sm:hidden"><ThemeToggle /></span></div></div>}
    </header>
    <nav aria-label="FYNX platforms" className="border-b"><div className={cn(wrap, "flex h-[45px] items-stretch gap-7 overflow-x-auto whitespace-nowrap text-[13px] [scrollbar-width:none]")}>{PLATFORMS.map(([name, href]) => href === "/trade" ? <Link key={name} to={href} aria-current="page" className={cn("flex items-center font-medium shadow-[inset_0_-2px_0_var(--mint)]", ring)}>{name}</Link> : <a key={name} href={href} className={cn("flex items-center text-muted-foreground hover:text-foreground", ring)}>{name}</a>)}<a href={ALL_PRODUCTS} className={cn("ml-auto flex items-center text-muted-foreground hover:text-foreground", ring)}>Products</a></div></nav>

    <main id="trade-main" tabIndex={-1} className="focus:outline-none">
      <div className={cn(wrap, "grid items-center gap-x-14 gap-y-8 pb-10 pt-5 lg:grid-cols-[1fr_1.35fr] lg:pb-14 lg:pt-14")}>
        <div className="order-2 lg:order-1">
          <h1 className="text-[clamp(40px,4.6vw,66px)] font-medium leading-[1.05] tracking-[-0.037em]">Every market. <span className="block">One terminal.</span></h1>
          <p className="mt-6 max-w-[480px] text-pretty text-[17px] leading-relaxed text-muted-foreground">Practice stock contracts, crypto and forex with up to $200,000 in virtual money. Real prices, pro charts, and short lessons along the way.</p>
          <div className="mt-6 flex flex-wrap gap-3"><Link to={DEMO} className={primary}>Start free demo</Link><Link to={CHARTS} className={ghost}>Open live charts</Link></div>
          <p className="mt-5 text-sm text-muted-foreground">Free with a verified FYNX login. Funded trading is paused.</p></div>
        <div className="order-1 min-w-0 lg:order-2"><Field row={bitcoin} /></div>
      </div>
      <MarketStage rows={board.rows} time={board.time} />
      <Tour rows={board.rows} />
      <Paths />
      <Markets />
      <Hours />
      <Headlines />
      <Faq />
      <Family />
      <section className="border-t" aria-labelledby="final-title"><div className={cn(wrap, "flex flex-wrap items-end justify-between gap-8 py-[clamp(72px,9vw,136px)]")}>
        <h2 id="final-title" className="text-[clamp(40px,5.6vw,80px)] font-medium leading-[1.03] tracking-[-0.042em]">Take your first <span className="block">trade today.</span></h2>
        <div className="flex flex-wrap gap-3"><Link to={DEMO} className={primary}>Start free demo</Link><Link to="/challenges" className={ghost}>See the challenges</Link></div>
      </div></section>
    </main>
    <Footer />
  </div>;
}

/** Demo and funded, side by side. */
function Paths() {
  const rows = [
    ["Balance", `${range(DEMO_SIZES)} demo money`, `${range(marketingPlans.map(p => p.accountValue))} simulated account`],
    ["Phases", "None, or practice 1, 2 or 3", "1, 2 or 3"],
    ["Rules", "None, or practice the challenge limits", "Target, daily loss and maximum loss"],
    ["Payouts", "None", "Possible at the funded stage, under your agreement"],
  ], cell = "border-t py-4 pr-3 align-top font-normal sm:pr-6";
  return <section id="demo" className={section} aria-labelledby="demo-title"><div className={pad}>
    <h2 id="demo-title" className={h2}>Practice first. Then prove it.</h2>
    <table className="mt-7 w-full table-fixed text-left leading-snug" data-testid="demo-compare"><thead><tr><td className="w-[22%]" />{[["Demo account", "Free"], ["FYNX Funded", "One-time fee"]].map(([name, big]) => <th key={name} scope="col" className="pb-5 pr-3 align-top font-normal sm:pr-6"><span className="block text-[15px] text-muted-foreground">{name}</span><span className="block text-[clamp(22px,2.6vw,36px)] font-medium leading-tight tracking-[-0.028em]">{big}</span></th>)}</tr></thead>
      <tbody>{rows.map(([k, a, b]) => <tr key={k}><th scope="row" className={cn(cell, "text-muted-foreground")}>{k}</th><td className={cell}>{a}</td><td className={cell}>{b}</td></tr>)}
        <tr><th scope="row" className={cn(cell, "text-muted-foreground")}>Trading</th><td className={cn(cell, "text-[var(--mint)]")}>Open now</td><td className={cn(cell, "text-[#8a5f00] dark:text-[#e9b65c]")}>Paused</td></tr></tbody></table>
    <div className="mt-5 flex flex-wrap gap-3"><Link to={DEMO} className={primary}>Open a demo account</Link><Link to="/challenges" className={ghost}>See the rules and sizes</Link></div>
    <div className="mt-14 rounded-2xl bg-secondary/60 p-6 sm:p-9"><h3 className="text-[22px] font-medium tracking-[-0.02em]">Your limits are watched on every price.</h3><ul className="mt-5 grid gap-x-10 gap-y-4 text-muted-foreground sm:grid-cols-3">{["An order that would break a rule is refused before it opens.", "Stops, targets and waiting orders are filled by the FYNX engine at its own bid and ask.", "The daily loss limit restarts at 22:00 UTC. Reaching a limit closes every trade."].map(t => <li key={t} className="text-pretty">{t}</li>)}</ul></div>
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
  return <section id="markets" className={section} aria-labelledby="markets-title"><div className={pad}>
    <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-7"><h2 id="markets-title" className={h2}>What you can trade</h2>
      <form role="search" className="relative w-full max-w-md" onSubmit={e => { e.preventDefault(); if (results[0]) navigate(chartOf(results[0].id)); }}><Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} aria-label="Find a market" placeholder="Try gold, Apple or yen" autoComplete="off" className="h-[52px] w-full rounded-xl border bg-card pl-12 pr-4 text-base outline-none focus:border-[var(--mint)]" />
        {q.trim() && <ul className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border bg-card shadow-xl">{results.length ? results.map(m => <li key={m.id}><Link to={chartOf(m.id)} className="flex min-h-[48px] items-center justify-between gap-3 px-4 text-[15px] hover:bg-secondary"><span className="font-semibold">{m.symbol}</span><span className="truncate text-[13px] text-muted-foreground">{m.name}</span></Link></li>) : <li className="px-4 py-3 text-[15px] text-muted-foreground">Not in the quick list. <Link to={CHARTS} className="text-foreground underline">Search every market in the charts</Link></li>}</ul>}</form>
    </div>
    <ul className="mt-7" data-testid="market-groups">{GROUPS.map(g => <li key={g.group} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-2.5 border-t py-5 lg:grid-cols-[5fr_5fr_130px]">
      <div><h3 className="text-[19px] font-medium tracking-[-0.02em]">{g.group}</h3><p className="mt-0.5 text-[15px] text-muted-foreground">{g.text}</p></div>
      <span className="whitespace-nowrap text-right text-[15px] lg:order-3"><span className="text-muted-foreground">Leverage</span> <span className="tabular-nums">1:{DEMO_LEVERAGE[g.group]}</span></span>
      <p className="col-span-2 flex flex-wrap gap-x-6 gap-y-2 text-[15px] lg:order-2 lg:col-span-1">{g.examples.map(([l, id]) => <Link key={l} to={id ? chartOf(id) : CHARTS} className={under}>{l}</Link>)}</p></li>)}</ul>
    <p className="border-t pt-4 text-sm text-muted-foreground">Leverage shown is for the demo. Leverage makes gains and losses larger.</p>
  </div></section>;
}

/** Today's stories from FYNX News. The section stays away when they do not load. */
function Headlines() {
  const items = useNews("all")?.items.slice(0, 4) ?? [];
  if (!items.length) return null;
  return <section className={section} aria-labelledby="news-title"><div className={pad}>
    <div className="flex flex-wrap items-end justify-between gap-6"><h2 id="news-title" className={h2}>Today’s market news</h2><a href={`${FYNX_NEWS}/news`} className={cn(under, "text-[15px]")}>Open FYNX News</a></div>
    <ul className="mt-9 grid border-t sm:grid-cols-2 lg:grid-cols-4">{items.map(i => <li key={i.id} className="border-b lg:border-b-0 lg:border-r lg:px-6 lg:first:pl-0 lg:last:border-r-0"><a href={i.url} className={cn("block h-full py-5 hover:underline", ring)}><span className="block text-[17px] font-medium leading-snug tracking-[-0.015em]">{i.title}</span><span className="mt-3 block text-[13px] text-muted-foreground">{i.source}, {ago(i.time)}</span></a></li>)}</ul>
  </div></section>;
}

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return <section id="faq" className={section} aria-labelledby="trade-faq-title"><div className={cn(pad, "grid gap-9 lg:grid-cols-[1fr_2.1fr] lg:gap-16")}>
    <div><h2 id="trade-faq-title" className={h2}>Questions</h2><p className="mt-4 text-[15px] text-muted-foreground">Something else? <a href="mailto:support@fynxfunded.com" className="inline-block py-2 text-foreground underline underline-offset-4">support@fynxfunded.com</a></p></div>
    <div className="border-t">{faqs.map((f, i) => <div key={f.q} className="border-b"><h3><button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className={cn("flex min-h-[60px] w-full items-center justify-between gap-5 py-3 text-left text-[17px] font-medium", ring)}>{f.q}<Plus size={20} className={cn("shrink-0 transition-transform motion-reduce:transition-none", open === i && "rotate-45")} aria-hidden="true" /></button></h3>{open === i && <p className="max-w-2xl pb-6 text-[15px] leading-relaxed text-muted-foreground">{f.a}</p>}</div>)}</div>
  </div></section>;
}

/** Every FYNX platform, and the partner contact. */
function Family() {
  return <section id="fynx" className={section} aria-labelledby="fynx-title"><div className={pad}>
    <div className="flex flex-wrap items-end justify-between gap-6"><h2 id="fynx-title" className={h2}>One FYNX, connected.</h2><a href={ALL_PRODUCTS} className={cn(under, "text-[15px]")}>All FYNX products</a></div>
    <ul className="mt-7 grid grid-cols-2 gap-x-5 lg:grid-cols-4 lg:gap-x-8" data-testid="fynx-platforms">{ECOSYSTEM.filter(p => p.id !== "trade").map(p => { const cls = cn("block h-full border-t pb-5 pt-4 transition-colors hover:border-[var(--mint)]", ring), body = <><span className="block text-[17px] font-medium">{p.name}</span><span className="mt-0.5 block text-[15px] leading-snug text-muted-foreground">{p.text}</span></>; return <li key={p.id}>{p.href.startsWith("/") ? <Link to={p.href} className={cls}>{body}</Link> : <a href={p.href} className={cls}>{body}</a>}</li>; })}</ul>
    <div id="partners" className="mt-8 flex flex-wrap items-center justify-between gap-6 rounded-2xl bg-secondary/60 p-6 sm:p-9"><div className="max-w-2xl"><h3 className="text-[22px] font-medium tracking-[-0.02em]">Run your firm on FYNXnews Trade.</h3><p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">For prop firms and brokers who want a browser terminal with evaluation rules built in.</p></div><a href={PARTNER_MAIL} className={cn(ghost, "w-full sm:w-auto")}>Talk about a partnership</a></div>
  </div></section>;
}

function Footer() {
  const columns: [string, string[][]][] = [
    ["Trade", [["Demo account", DEMO], ["Live charts", CHARTS], ["Funded terminal", FUNDED], ["Lot size calculator", "/rules#position-size"]]],
    ["Legal", [["Terms of Service", "/terms"], ["Privacy Policy", "/privacy"], ["Risk Disclosure", "/risk-disclosure"], ["Refund Policy", "/refund-policy"]]],
  ];
  return <footer className="border-t"><div className={cn(wrap, "py-12")}>
    <div className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-[2fr_1fr_1fr]"><div className="col-span-2 lg:col-span-1"><TradeMark /><p className="mt-3 max-w-xs text-[15px] text-muted-foreground">The web trading platform of FYNX.</p><a href="mailto:support@fynxfunded.com" className="mt-2 inline-flex min-h-[44px] items-center text-[15px] underline underline-offset-4">support@fynxfunded.com</a></div>
      {columns.map(([head, links]) => <div key={head}><p className="text-[15px] font-semibold">{head}</p><ul className="mt-2 text-[15px] text-muted-foreground">{links.map(([l, to]) => <li key={l}><Link to={to} className="inline-flex min-h-[44px] items-center hover:text-foreground hover:underline">{l}</Link></li>)}</ul></div>)}</div>
    <div className="mt-10 border-t pt-6 text-[13px] leading-relaxed text-muted-foreground"><p className="max-w-4xl">Trading carries a high level of risk and is not suitable for everyone. Demo money has no value. FYNX Funded evaluation and funded-stage accounts are simulated and balances are virtual. Market prices come from public sources and can differ from a broker’s. Trading on funded accounts is not open yet.</p><p className="mt-3">© {new Date().getFullYear()} FYNX. All rights reserved.</p></div>
  </div></footer>;
}

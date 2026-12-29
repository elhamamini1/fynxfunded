import { useEffect, useState } from "react";
import { ArrowUpRight, ArrowRight, Check, Circle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FYNX_NEWS } from "@/lib/ecosystem";
import { cn } from "@/lib/utils";
import { loadBars } from "@/trade-chart/feeds";
import { marketFromId } from "@/trade-chart/markets";
import { TF_SECONDS, type Candle, type Market, type MarketGroup, type Timeframe } from "@/trade-chart/types";
import type { Position } from "@/engine/types";
import { money, signed, tone } from "./format";
import type { DemoDesk, DeskView } from "./desk";
import { DAY, interval, matchedBenchmark, performance, type Point } from "./performance";
import { historyFigures } from "./ticket";

const periods = [[7, "1W"], [30, "1M"], [90, "3M"], [180, "6M"], [365, "1Y"], [0, "All"]] as const;
const percent = (v: number) => (v * 100).toFixed(2) + "%";
const label = (t: number) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const topics: Record<MarketGroup, string> = { Stocks: "stocks", Forex: "forex", Crypto: "crypto", Tokens: "crypto", Indices: "indices", Commodities: "futures" };
const action = "flex min-h-11 items-center justify-between gap-2 rounded-md border px-3 text-sm font-medium hover:bg-secondary";
const stats = "font-mono text-sm font-semibold tabular-nums sm:text-base";

export function NewsLinks({ market }: { market: Market }) {
  const topic = topics[market.group];
  return <nav aria-label="Research and practice" className="grid gap-2 sm:grid-cols-3">
    {[
      ["Research", "/research"],
      [`Learn ${topic}`, `/learn/${topic}-howto`],
      ["Games", "/trade#games"],
    ].map(([text, route]) => <a key={route} href={FYNX_NEWS + route} target="_blank" rel="noopener noreferrer" className={action}>{text}<ArrowUpRight size={15} aria-hidden /></a>)}
  </nav>;
}

function PerformanceChart({ data, tf, from, until }: { data: ReturnType<typeof performance>; tf: Timeframe; from: number; until: number }) {
  const [compare, setCompare] = useState(false);
  const [loaded, setLoaded] = useState<{ tf: Timeframe; bars: Candle[] }>();
  useEffect(() => {
    if (!compare) return;
    let active = true;
    const read = () => loadBars(marketFromId("HL:xyz:SP500")!, tf)
      .then(({ bars }) => { if (active) setLoaded({ tf, bars }); })
      .catch(() => { if (active) setLoaded({ tf, bars: [] }); });
    void read();
    const t = setInterval(read, TF_SECONDS[tf] * 1000);
    return () => { active = false; clearInterval(t); };
  }, [compare, tf]);
  const ref = compare && loaded?.tf === tf ? matchedBenchmark(loaded.bars, TF_SECONDS[tf], from, until, data.start) : [];
  const values = [...data.points, ...ref].map(p => p.value);
  const lo = Math.min(...values), hi = Math.max(...values);
  const x = (time: number) => 1 + 618 * (time - from) / Math.max(1, until - from);
  const y = (value: number) => hi === lo ? 72 : 132 - 120 * (value - lo) / (hi - lo);
  const path = (points: Point[], step: boolean) => points.map((p, i) => i && step
    ? `H${x(p.time)}V${y(p.value)}` : `${i ? "L" : "M"}${x(p.time)},${y(p.value)}`).join("");
  return <figure className="space-y-2">
    <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <span>Closed trades · {money(data.start)} to {money(data.start + data.net)}</span>
      <label className="inline-flex min-h-8 cursor-pointer items-center gap-2">
        <input type="checkbox" checked={compare} onChange={e => setCompare(e.target.checked)} />Compare US500 contract
      </label>
    </figcaption>
    <svg viewBox="0 0 620 144" preserveAspectRatio="none" role="img" aria-label={`Balance changed by ${signed(data.net)} across ${data.closes.length} closed trades`} className="h-32 w-full rounded-md bg-secondary/45 sm:h-40">
      {[12, 42, 72, 102, 132].map(top => <line key={top} x1="0" x2="620" y1={top} y2={top} stroke="currentColor" strokeOpacity=".07" />)}
      <path d={path(data.points, true)} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" className={tone(data.net)} />
      {ref.length > 0 && <path d={path(ref, false)} fill="none" stroke="currentColor" strokeOpacity=".62" strokeWidth="1.5" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
    </svg>
    <div className="flex justify-between gap-3 text-xs text-muted-foreground"><span>{label(from)}</span><span>{label(until)}</span></div>
    {compare && <p className="text-xs text-muted-foreground">{loaded?.tf !== tf ? "Loading benchmark…" : !ref.length
      ? "A complete series of US500 contract prices is unavailable for this interval."
      : `Dashed line · ${percent(ref.at(-1)!.value / data.start - 1)} on the Hyperliquid US500 contract using completed ${tf} candles through ${label(ref.at(-1)!.time)}. Rebased to the same balance, without leverage or fees.`}</p>}
  </figure>;
}

function Performance({ save }: { save: NonNullable<DeskView["save"]> }) {
  const [days, setDays] = useState(30);
  const now = Date.now(), { state } = save;
  const first = state.archived?.deals ? state.history[0]?.closedAt : save.openedAt ?? Math.min(...state.history.map(d => d.openedAt), ...state.positions.map(p => p.openedAt), now);
  const from = Math.max(first ?? now, days ? now - days * DAY : 0);
  const data = performance(state.balance, state.history, from, now);
  const figures = historyFigures(data.closes);
  return <section aria-label="Balance history" className="space-y-3 rounded-lg border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-semibold">Balance history</h3>
      <div role="group" aria-label="Time range" className="flex gap-1">
        {periods.map(([count, text]) => <button key={text} type="button" aria-pressed={days === count} onClick={() => setDays(count)} className={cn("min-h-9 rounded px-2 text-xs font-semibold sm:px-3", days === count ? "bg-primary text-primary-foreground" : "hover:bg-secondary")}>{text}</button>)}
      </div>
    </div>
    {!data.closes.length ? <p className="py-5 text-sm text-muted-foreground">No trades closed during this period. Your balance chart begins with the first close.</p> : <>
      <PerformanceChart data={data} tf={interval(now - from)} from={from} until={now} />
      <dl className="grid grid-cols-2 gap-3 border-t pt-3 sm:grid-cols-4">
        {[
          ["Net result", signed(data.net)], ["Balance return", data.change == null ? "—" : percent(data.change)],
          ["Max drawdown", percent(data.drawdown)], ["Win rate", figures.winRate == null ? "—" : `${figures.winRate.toFixed(1)}%`],
        ].map(([key, value]) => <div key={key}><dt className="text-xs text-muted-foreground">{key}</dt><dd className={stats}>{value}</dd></div>)}
      </dl>
    </>}
    {!!state.archived?.deals && <p className="text-xs text-muted-foreground">{state.archived.deals} earlier closes are included in your starting balance. Statistics cover the available history.</p>}
  </section>;
}

interface PortfolioProps {
  desk: DemoDesk; view: DeskView; market: Market;
  profitOf: (position: Position) => number | null;
  onDismiss: () => void; onMarket: (market: Market) => void; onHistory: () => void;
}
export default function PortfolioDialog({ desk, view, market, profitOf, onDismiss, onMarket, onHistory }: PortfolioProps) {
  const save = view.save!, { state, plan } = save;
  const completed = state.history.length + (state.archived?.deals || 0);
  const metrics = view.snapshot?.metrics;
  const partial = metrics?.unpriced?.length || metrics?.marginUnpriced?.length || state.positions.some(p => profitOf(p) === null);
  const equity = partial || !metrics ? null : metrics.equity;
  const total = equity === null ? null : equity - plan.size;
  const milestones = [
    ["Place a practice trade", !!(state.positions.length || completed)],
    ["Use a stop", [...state.positions, ...state.history].some(p => p.stopLoss != null)],
    ["Close and review", completed > 0],
  ] as const;
  const [filter, setFilter] = useState("All");
  const groups = Array.from(new Set(state.positions.map(p => desk.marketOf(p.symbol)?.group).filter(Boolean))) as string[];
  const selected = groups.includes(filter) || filter === "Shorts" ? filter : "All";
  const holdings = state.positions.filter(p => selected === "All" || (selected === "Shorts" ? p.side === "sell" : desk.marketOf(p.symbol)?.group === selected));
  return <Dialog open onOpenChange={on => { if (!on) onDismiss(); }}>
    <DialogContent className="fynx-terminal block max-h-[94dvh] max-w-4xl space-y-5 overflow-y-auto overscroll-contain p-4 pb-8 sm:p-7">
      <header className="pr-8"><DialogTitle className="text-2xl">Your portfolio</DialogTitle>
        <DialogDescription className="mt-1">FYNXnews Trade · {money(plan.size)} virtual {plan.mode === "challenge" ? "challenge" : "practice"} account</DialogDescription>
      </header>
      <dl className="grid grid-cols-2 gap-x-2 gap-y-4 sm:grid-cols-4">
        {[
          ["Equity", equity === null ? "—" : money(equity)],
          ["Total return", total === null ? "—" : percent(total / plan.size)],
          ["Day P/L · closed", signed(state.balance - state.dayStartBalance)],
          ["Free margin", !metrics || partial ? "—" : money(metrics.freeMargin)],
        ].map(([title, value]) => <div key={title}><dt className="text-xs text-muted-foreground">{title}</dt><dd className={stats}>{value}</dd></div>)}
      </dl>
      {!!partial && <p role="status" className="text-sm text-muted-foreground">Waiting for fresh prices for all positions. Incomplete totals are hidden.</p>}
      <Performance save={save} />
      <section aria-label="Open positions">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Positions · {state.positions.length}</h3>
          <button className="min-h-10 text-sm font-medium underline underline-offset-4" type="button" onClick={onHistory}>View history ({completed})</button></div>
        {!!state.positions.length && <div className="mb-2 flex flex-wrap gap-2">{["All", ...groups, "Shorts"].map(g => <button type="button" key={g} aria-pressed={g === selected} onClick={() => setFilter(g)} className={cn("rounded-md border px-3 py-2 text-xs", g === selected && "bg-primary text-primary-foreground")}>{g}</button>)}</div>}
        <ul className="divide-y border-y">
          {holdings.map(p => {
            const m = desk.marketOf(p.symbol), pl = profitOf(p);
            return <li key={p.id}>
              <button type="button" className="grid w-full grid-cols-[1fr_auto_auto] items-center gap-2 py-3 text-left hover:bg-secondary sm:gap-6" disabled={!m} onClick={() => m && onMarket(m)}>
                <span className="truncate text-sm font-semibold">{m?.symbol ?? p.symbol}<span className="block text-xs font-normal text-muted-foreground">{p.side === "sell" ? "Short" : "Long"} · {p.lots} lots @ {p.entryPrice}</span></span>
                <span className={cn(stats, pl === null ? "" : tone(pl))}>{pl === null ? "—" : signed(pl)}</span>
                <ArrowRight size={16} aria-hidden />
              </button>
            </li>;
          })}
          {!holdings.length && <li className="py-4 text-sm text-muted-foreground">{state.positions.length ? "No positions in this group." : "You have no open positions. Select a market to open its chart."}</li>}
        </ul>
      </section>
      <section aria-label="Practice plan" className="space-y-3">
        <h3 className="font-semibold">Your practice plan</h3>
        <ul className="grid gap-2 sm:grid-cols-3">{milestones.map(([label, done]) => <li key={label} className="flex items-center gap-2 text-sm">{done ? <Check size={16} className="rounded-full bg-foreground p-0.5 text-background" aria-label="Done" /> : <Circle size={14} aria-label="To do" />}{label}</li>)}</ul>
        <div className="flex flex-wrap gap-2">{Array.from(new Set([market.id, "HL:xyz:NVDA", "HL:BTC", "FX:EURUSD", ...save.watch])).slice(0, 6).map(id => {
          const target = marketFromId(id);
          return target && <button key={id} type="button" onClick={() => onMarket(target)} className={action}>{target.symbol}<ArrowRight size={14} aria-hidden /></button>;
        })}</div>
      </section>
      <NewsLinks market={market} />
      <p className="text-xs leading-relaxed text-muted-foreground">Demo only. Stock and crypto contracts track underlying markets without giving ownership. The trading day resets at 22:00 UTC. The balance chart excludes open gains or losses.</p>
    </DialogContent>
  </Dialog>;
}

import { useRef, useState, type PointerEvent } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { formatPrice, priceDigits } from "@/trade-chart/bars";
import { timeAt, whatIf, type BoardRow, type Side } from "./stage";
import { chartOf, h2, pad, pill, ring, section, under, wrap } from "./shared";

const AMOUNTS = [100, 1000, 10_000] as const;
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const money = (v: number) => `${v < 0 ? "−" : "+"}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const digits = (p: number) => Math.min(4, priceDigits(p));

/** Real prices of the last 24 hours. Tap the line to open a pretend trade at that moment. */
export default function MarketStage({ rows, time }: { rows: BoardRow[]; time: number | null }) {
  const [id, setId] = useState(rows[0].id), [at, setAt] = useState<number | null>(null), row = rows.find(r => r.id === id && r.line) ?? rows.find(r => r.line);
  return <div data-testid="market-board">
    <section aria-label="Markets today" className={cn(wrap, "pb-16 pt-4")}><ul className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 lg:grid-cols-8">{rows.map(r => {
      const on = !!time && r.id === row?.id, up = (r.change ?? 0) >= 0, cls = cn("block w-full rounded-lg py-2 text-left", ring);
      const body = <><span className={cn("block text-sm", on ? "text-foreground" : "text-muted-foreground")}>{r.symbol}<span className="sr-only"> {r.name}</span></span>{r.price ? <span className={cn("mt-0.5 block text-2xl tracking-[-0.02em] tabular-nums", up && "text-[var(--mint)]")}><span aria-hidden="true">{up ? "+" : "−"}</span><span className="sr-only">{up ? "up " : "down "}</span>{Math.abs(r.change ?? 0).toFixed(2)}%</span> : <span className="mt-0.5 block text-sm text-muted-foreground underline underline-offset-4">Open chart</span>}{r.line && <span className={cn("mt-2 block h-0.5 w-8 rounded-full", on ? "bg-[var(--mint)]" : "bg-transparent")} />}</>;
      return <li key={r.id}>{r.line ? <button type="button" aria-pressed={on} onClick={() => { setId(r.id); setAt(null); }} className={cls}>{body}</button> : <Link to={chartOf(r.id)} className={cls}>{body}</Link>}</li>;
    })}</ul></section>
    {row?.line && time && <Chart row={row} line={row.line} time={time} at={at} setAt={setAt} />}
  </div>;
}

function Chart({ row, line, time, at, setAt }: { row: BoardRow; line: number[]; time: number; at: number | null; setAt: (i: number) => void }) {
  const [side, setSide] = useState<Side>("buy"), [amount, setAmount] = useState<number>(1000), box = useRef<HTMLDivElement>(null), n = line.length, i = Math.min(n - 2, Math.max(0, at ?? Math.round(n * .3)));
  const lo = Math.min(...line), hi = Math.max(...line), d = digits(row.price!), x = (k: number) => k / (n - 1) * 100, y = (v: number) => 92 - (v - lo) / (hi - lo || 1) * 84;
  const t = whatIf(line, i, side, amount), path = (from: number) => line.slice(from).map((v, k) => `${x(from + k).toFixed(2)},${y(v).toFixed(2)}`).join(" "), tone = t.result >= 0 ? "text-[var(--mint)]" : "text-[#b04c13] dark:text-[#f2a679]";
  const pick = (e: PointerEvent) => { const r = box.current?.getBoundingClientRect(); if (r?.width) setAt(Math.max(0, Math.min(n - 2, Math.round((e.clientX - r.left) / r.width * (n - 1))))); };
  const levels = [0, .25, .5, .75, 1].map(k => lo + (hi - lo) * k), hours = [0, .25, .5, .75, 1].map(k => clock(timeAt(time, n, k * (n - 1))));
  return <section className={section} aria-labelledby="pick-title"><div className={cn(pad, "grid gap-10 lg:grid-cols-[1fr_2.1fr] lg:gap-16")}>
    <div className="flex flex-col gap-6">
      <div><h2 id="pick-title" className={h2}>Pick a moment.<br />See the trade.</h2><p className="mt-3.5 max-w-sm text-balance text-muted-foreground">{row.name} over 24 hours. Touch the chart to choose when you got in.</p></div>
      <div className="flex flex-wrap gap-x-4 gap-y-2"><fieldset className="flex gap-2"><legend className="sr-only">Your pretend trade</legend>{(["buy", "sell"] as const).map(s => <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={cn(pill(side === s), "capitalize")}>{s}</button>)}</fieldset>
        <div className="flex gap-2" role="group" aria-label="Amount">{AMOUNTS.map(a => <button key={a} type="button" aria-pressed={amount === a} onClick={() => setAmount(a)} className={pill(amount === a)}>${a.toLocaleString("en-US")}</button>)}</div></div>
      <div data-testid="what-if"><strong className={cn("block text-[clamp(52px,5.4vw,76px)] font-medium leading-none tracking-[-0.045em] tabular-nums", tone)}>{money(t.result)}</strong><p className="mt-3.5 text-muted-foreground">A ${amount.toLocaleString("en-US")} {side} at {clock(timeAt(time, n, i))}, price {formatPrice(t.entry, d)}, checked at <span className="whitespace-nowrap">{formatPrice(row.price!, d)}</span>.</p></div>
      <Link to={chartOf(row.id)} className={cn(under, "mt-auto self-start text-[15px]")}>Open {row.symbol} chart</Link>
    </div>
    <div className="min-w-0">
      <div ref={box} onPointerDown={pick} onPointerMove={e => { if (e.buttons) pick(e); }} className="relative mr-16 h-[clamp(260px,29vw,400px)] cursor-crosshair touch-pan-y select-none">
        {levels.map(v => <div key={v} className="absolute inset-x-0 border-t border-border/50" style={{ top: `${y(v)}%` }}><span className="absolute left-full -top-2.5 ml-2.5 text-[13px] tabular-nums text-muted-foreground">{formatPrice(v, d > 2 ? d : v > 1000 ? 0 : d)}</span></div>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          <line x1="0" x2="100" y1={y(t.entry)} y2={y(t.entry)} stroke="currentColor" strokeDasharray="4 5" opacity=".4" vectorEffect="non-scaling-stroke" />
          <polyline points={path(0)} fill="none" stroke="currentColor" strokeWidth="1.5" opacity=".42" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          <polyline points={path(i)} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" className={tone} />
          <line x1={x(i)} x2={x(i)} y1="0" y2="100" stroke="currentColor" opacity=".35" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-foreground bg-background" style={{ left: `${x(i)}%`, top: `${y(t.entry)}%` }} aria-hidden="true" />
      </div>
      <div className="mr-16 mt-2.5 flex justify-between text-[13px] tabular-nums text-muted-foreground" aria-hidden="true">{hours.map((h, k) => <span key={k} className={k % 2 ? "hidden sm:inline" : ""}>{h}</span>)}</div>
      <label className="mr-16 mt-3.5 block text-sm text-muted-foreground">Entry time <span className="text-foreground">{clock(timeAt(time, n, i))}</span><input type="range" min={0} max={n - 2} value={i} onChange={e => setAt(Number(e.target.value))} aria-valuetext={`${clock(timeAt(time, n, i))}, ${formatPrice(t.entry, d)}`} className="h-11 w-full cursor-pointer" style={{ accentColor: "var(--mint)" }} /></label>
      <p className="mt-1 text-[13px] text-muted-foreground">No leverage, spread or fees. Updated {clock(time)}.</p>
    </div>
  </div></section>;
}

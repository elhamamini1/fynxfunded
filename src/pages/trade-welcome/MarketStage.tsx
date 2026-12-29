import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatPrice, priceDigits } from "@/trade-chart/bars";
import { BOARD, mergeBoard, timeAt, whatIf, type BoardRow, type Side } from "./stage";
import { chartOf, ring, wrap } from "./shared";

const AMOUNT = 1000;
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const money = (v: number) => `${v < 0 ? "−" : "+"}$${Math.abs(v).toFixed(2)}`;
const digits = (p: number) => Math.min(4, priceDigits(p));

/** Real prices of the last 24 hours, refreshed every minute. Tap the line to open a pretend trade at that moment. */
export default function MarketStage() {
  const [rows, setRows] = useState<BoardRow[]>(BOARD), [time, setTime] = useState<number | null>(null), [id, setId] = useState(BOARD[0].id), [at, setAt] = useState<number | null>(null), [side, setSide] = useState<Side>("buy");
  useEffect(() => {
    let active = true;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/market?src=board").then(r => (r.ok ? r.json() : Promise.reject())).then((d: { time: number; markets: BoardRow[] }) => {
        if (!active || !Array.isArray(d?.markets)) return;
        const next = mergeBoard(d.markets); setRows(next.rows); setTime(next.priced ? d.time : null);
      }).catch(() => { /* markets stay without prices */ });
    };
    read(); const t = window.setInterval(read, 60_000);
    return () => { active = false; window.clearInterval(t); };
  }, []);
  const row = rows.find(r => r.id === id && r.line) ?? rows.find(r => r.line);
  return <section aria-label="Markets" data-testid="market-board">
    {row?.line && time ? <Chart row={row} line={row.line} time={time} at={at} setAt={setAt} side={side} setSide={setSide} /> : <Still />}
    <div className="border-t"><ul className="mx-auto grid max-w-[1360px] grid-cols-2 border-l sm:grid-cols-4 lg:grid-cols-8">{rows.map(r => {
      const on = r.id === row?.id, up = (r.change ?? 0) >= 0, cls = cn("flex min-h-[76px] w-full flex-col justify-center px-5 text-left transition-colors", on ? "bg-foreground text-background" : "hover:bg-secondary", ring, "focus-visible:ring-inset focus-visible:ring-offset-0");
      const body = <><span className="text-[15px] font-semibold">{r.symbol}<span className="sr-only"> {r.name}</span></span>{r.price ? <span className={cn("mt-0.5 text-[13px] tabular-nums", on ? "opacity-80" : "text-muted-foreground")}><span aria-hidden="true">{up ? "▲" : "▼"} </span><span className="sr-only">{up ? "up " : "down "}</span>{Math.abs(r.change ?? 0).toFixed(2)}%</span> : <span className="mt-0.5 text-[13px] text-muted-foreground">Open chart</span>}</>;
      return <li key={r.id} className="border-b border-r">{r.line ? <button type="button" aria-pressed={on} onClick={() => { setId(r.id); setAt(null); }} className={cls}>{body}</button> : <Link to={chartOf(r.id)} className={cls}>{body}</Link>}</li>;
    })}</ul></div>
  </section>;
}

/** Without prices the page shows the terminal itself, never made-up numbers. */
function Still() {
  return <figure className={cn(wrap, "pb-10")}><picture><source media="(max-width: 767px)" srcSet="/images/fynx-trade-phone.webp" width="780" height="1400" /><img src="/images/fynx-trade-desktop.webp" width="1600" height="965" alt="The FYNXnews Trade demo terminal with a chart, quotes and an order panel" className="h-[420px] w-full border object-cover object-top grayscale sm:h-[520px]" /></picture><figcaption className="mt-3 text-[13px] text-muted-foreground">The demo terminal, shown with example prices.</figcaption></figure>;
}

function Chart({ row, line, time, at, setAt, side, setSide }: { row: BoardRow; line: number[]; time: number; at: number | null; setAt: (i: number) => void; side: Side; setSide: (s: Side) => void }) {
  const box = useRef<HTMLDivElement>(null), n = line.length, i = Math.min(n - 2, Math.max(0, at ?? Math.round(n * .3)));
  const lo = Math.min(...line), hi = Math.max(...line), x = (k: number) => k / (n - 1) * 100, y = (v: number) => 92 - (v - lo) / (hi - lo || 1) * 80;
  const t = whatIf(line, i, side, AMOUNT), up = (row.change ?? 0) >= 0, points = line.map((v, k) => `${x(k).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const held = line.slice(i).map((v, k) => `${x(i + k).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const pick = (e: PointerEvent) => { const r = box.current?.getBoundingClientRect(); if (r?.width) setAt(Math.max(0, Math.min(n - 2, Math.round((e.clientX - r.left) / r.width * (n - 1))))); };
  return <div>
    <div className={cn(wrap, "flex flex-wrap items-end justify-between gap-x-10 gap-y-4")}>
      <div><p className="text-[15px] text-muted-foreground">{row.name}, last 24 hours</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-4"><span className="text-[clamp(3rem,9.5vw,7.5rem)] font-semibold leading-[.95] tracking-[-0.055em] tabular-nums">{formatPrice(row.price!, digits(row.price!))}</span><span className="text-lg font-medium tabular-nums sm:text-2xl"><span aria-hidden="true">{up ? "▲" : "▼"} </span>{Math.abs(row.change ?? 0).toFixed(2)}%</span></p></div>
      <Link to={chartOf(row.id)} className={cn("inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold underline decoration-foreground/40 underline-offset-[6px] hover:decoration-foreground", ring)}>Open {row.symbol} chart<ArrowUpRight size={16} aria-hidden="true" /></Link>
    </div>
    <div ref={box} onPointerDown={pick} onPointerMove={e => { if (e.pointerType === "mouse" || e.buttons) pick(e); }} className="relative mt-4 h-[230px] w-full cursor-crosshair touch-pan-y select-none sm:h-[340px]">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <line x1="0" x2="100" y1={y(t.entry)} y2={y(t.entry)} stroke="currentColor" strokeWidth="1" strokeDasharray="4 5" opacity=".45" vectorEffect="non-scaling-stroke" />
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" opacity=".42" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        <polyline points={held} fill="none" stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        <line x1={x(i)} x2={x(i)} y1="0" y2="100" stroke="currentColor" strokeWidth="1" opacity=".45" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-background bg-foreground ring-2 ring-foreground" style={{ left: `${x(i)}%`, top: `${y(t.entry)}%` }} aria-hidden="true" />
    </div>
    <div className="border-t"><div className={cn(wrap, "grid items-center gap-x-10 gap-y-5 py-6 lg:grid-cols-[auto_1fr_auto]")}>
      <fieldset className="flex"><legend className="sr-only">Your pretend trade</legend>{(["buy", "sell"] as const).map(s => <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={cn("min-h-[48px] w-24 border border-foreground text-[15px] font-semibold capitalize first:border-r-0", side === s ? "bg-foreground text-background" : "hover:bg-secondary", ring)}>{s}</button>)}</fieldset>
      <p className="text-[17px] leading-snug" data-testid="what-if">A ${AMOUNT.toLocaleString("en-US")} {side} at {clock(timeAt(time, n, i))} would be <strong className="whitespace-nowrap text-[1.45rem] font-semibold tabular-nums tracking-[-0.02em]">{money(t.result)}</strong> now.<span className="mt-1 block text-[13px] text-muted-foreground">Tap the chart to change the time. No leverage, spread or fees. Updated {clock(time)}.</span></p>
      <label className="text-[13px] text-muted-foreground"><span className="mb-1 block">Entry time</span><input type="range" min={0} max={n - 2} value={i} onChange={e => setAt(Number(e.target.value))} aria-valuetext={`${clock(timeAt(time, n, i))}, ${formatPrice(t.entry, digits(t.entry))}`} className="h-11 w-full cursor-pointer accent-foreground lg:w-56" style={{ accentColor: "hsl(var(--foreground))" }} /></label>
    </div></div>
  </div>;
}

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { INDICATORS } from "@/trade-chart/indicators";
import { PALETTES } from "@/trade-chart/palettes";
import { TOOLS } from "@/trade-chart/drawings";
import { TIMEFRAMES } from "@/trade-chart/types";
import type { BoardRow } from "./stage";
import { DEMO, h2, pad, pill, primary, ring, section, under } from "./shared";

const STEPS = ["Place a trade", "Manage it", "Read the market", "Learn as you go"] as const;
const TOP = 90_500, SPAN = 4000, BID = 88_679.28, ASK = 88_723.64, LAST = 88_701.46, y = (p: number) => (TOP - p) / SPAN * 100;
const fmt = (n: number, d = 2) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
function rng(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

/** Example bars, always the same. They are labelled as an example on the page. */
const EXAMPLE = (() => {
  const r = rng(77), n = 52, close = [87_240], w = 92 / n, mean = (i: number) => (i < 19 ? 87_330 : i < 37 ? 87_330 + (i - 18) * 115 : 89_400 - (i - 37) * 62);
  for (let i = 1; i < n; i++) close.push(close[i - 1] + (r() - 0.5) * 420 + (mean(i) - close[i - 1]) * 0.45);
  close[n - 1] = LAST; let up = "", down = "", wick = "", volume = "";
  close.forEach((c, i) => {
    const o = i ? close[i - 1] : c - 120, x = i * w + 1, hi = Math.max(o, c) + r() * 190, lo = Math.min(o, c) - r() * 190, a = y(Math.max(o, c)), h = Math.max(0.5, y(Math.min(o, c)) - a), wide = (w * 0.66).toFixed(2), b = `M${x.toFixed(2)} ${a.toFixed(2)}h${wide}v${h.toFixed(2)}h-${wide}z`, v = 3 + r() * 11;
    if (c >= o) up += b; else down += b;
    wick += `M${(x + w * 0.33).toFixed(2)} ${y(hi).toFixed(2)}V${y(lo).toFixed(2)}`; volume += `M${x.toFixed(2)} ${100 - v}h${wide}V100h-${wide}z`;
  });
  return { up, down, wick, volume };
})();
interface Level { label: string; price: number; color: string; dash?: boolean }

/** A small terminal to try: the order panel, the limits, the movers of today and a lesson. Nothing is sent anywhere. */
export default function Tour({ rows }: { rows: BoardRow[] }) {
  const [on, setOn] = useState(0), [lots, setLots] = useState(0.07), [loss, setLoss] = useState(50), [side, setSide] = useState<"buy" | "sell">("buy"), [placed, setPlaced] = useState(""), [answer, setAnswer] = useState<number | null>(null);
  const key = (e: React.KeyboardEvent) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const next = (on + d + STEPS.length) % STEPS.length; setOn(next); document.getElementById(`tour-${next}`)?.focus(); };
  const entry = side === "buy" ? ASK : BID, dir = side === "buy" ? 1 : -1, stop = entry - dir * loss / lots, target = entry + dir * loss * 1.6 / lots, value = lots * LAST;
  const levels: Level[] = on < 2 ? [{ label: `Target +$${fmt(loss * 1.6, 0)}`, price: target, color: "var(--gain)", dash: true }, { label: `${side === "buy" ? "Buy" : "Sell"} ${lots.toFixed(2)} BTC`, price: entry, color: "hsl(var(--foreground))" }, { label: `Stop −$${loss}`, price: stop, color: "var(--loss)", dash: true }] : [];
  const movers = useMemo(() => rows.filter(r => r.price).sort((a, b) => (b.change ?? 0) - (a.change ?? 0)), [rows]);
  const grid = [90_000, 89_000, 88_000, 87_000].map(p => ({ p, free: levels.every(l => Math.abs(y(l.price) - y(p)) > 7) }));
  const place = (s: "buy" | "sell") => { setSide(s); setPlaced(`Example ${s} placed: ${lots.toFixed(2)} BTC. Look at the chart.`); };
  const text = (title: string, body: string) => <div><dt className="text-[17px] font-medium">{title}</dt><dd className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{body}</dd></div>;
  const slider = (label: string) => <div><div className="flex justify-between gap-3 text-sm"><label htmlFor="tour-loss" className="text-muted-foreground">{label}</label><span className="font-medium tabular-nums">${loss}</span></div><input id="tour-loss" type="range" min={20} max={120} step={5} value={loss} onChange={e => setLoss(Number(e.target.value))} className="h-11 w-full cursor-pointer" style={{ accentColor: "var(--mint)" }} /></div>;
  const line = (k: string, v: string) => <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{k}</dt><dd className="tabular-nums">{v}</dd></div>;

  return <section id="platform" className={section} aria-labelledby="platform-title"><div className={cn(pad, "[--gain:#0d7a54] [--loss:#b04c13] dark:[--gain:#8fe8c2] dark:[--loss:#f2a679]")}>
    <h2 id="platform-title" className={h2}>Trade from the chart, not around it.</h2>
    <div role="tablist" aria-label="What the terminal does" onKeyDown={key} className="-mx-1 mt-6 flex gap-2 overflow-x-auto p-1 [scrollbar-width:none]">{STEPS.map((s, i) => <button key={s} id={`tour-${i}`} type="button" role="tab" aria-selected={on === i} aria-controls="tour-panel" tabIndex={on === i ? 0 : -1} onClick={() => setOn(i)} className={pill(on === i)}>{s}</button>)}</div>
    <div id="tour-panel" role="tabpanel" aria-labelledby={`tour-${on}`} className="mt-4 grid overflow-hidden rounded-2xl border bg-card lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col">
        <p className="flex flex-wrap items-baseline gap-x-3.5 px-5 pb-3.5 pt-4 text-[17px]"><span className="font-medium">BTC/USD</span><span className="tabular-nums">{fmt(LAST)}</span><span className="text-sm text-muted-foreground">Example prices</span></p>
        <div className="relative mr-20 min-h-[clamp(280px,30vw,430px)] flex-1">
          {grid.map(g => <div key={g.p} className="absolute inset-x-0 border-t border-border/40" style={{ top: `${y(g.p)}%` }}>{g.free && <span className="absolute left-full -top-2.5 ml-2.5 text-[13px] tabular-nums text-muted-foreground">{fmt(g.p, 0)}</span>}</div>)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Example Bitcoin candles with a trade drawn on them" className="absolute inset-0 h-full w-full"><path d={EXAMPLE.volume} className="fill-foreground/10" /><path d={EXAMPLE.wick} className="stroke-muted-foreground" vectorEffect="non-scaling-stroke" /><path d={EXAMPLE.down} className="fill-muted-foreground/60" /><path d={EXAMPLE.up} className="fill-foreground" /></svg>
          {levels.map(l => <div key={l.label.split(" ")[0]} className="absolute inset-x-0 border-t-[1.5px] transition-[top] duration-200 motion-reduce:transition-none" style={{ top: `${Math.max(3, Math.min(97, y(l.price)))}%`, color: l.color, borderColor: l.color, borderStyle: l.dash ? "dashed" : "solid" }}><span className="absolute -top-7 left-3 whitespace-nowrap rounded-md bg-card px-2 text-[13px]">{l.label}</span><span className="absolute -top-3 left-full ml-1 rounded-[5px] px-1.5 py-px text-[13px] font-medium tabular-nums" style={{ background: l.color }}><span className="text-background">{fmt(l.price, 0)}</span></span></div>)}
        </div>
        <div className="mr-20 flex justify-between px-5 pb-4 pt-2.5 text-[13px] tabular-nums text-muted-foreground" aria-hidden="true">{["12:00", "15:00", "18:00", "21:00"].map(h => <span key={h}>{h}</span>)}</div>
      </div>
      <div className="flex flex-col gap-6 border-t p-5 lg:min-h-[540px] lg:border-l lg:border-t-0">
        {on === 0 && <div className="space-y-4">
          <div><p className="mb-2 text-sm text-muted-foreground">Volume, BTC</p><div className="grid grid-cols-[48px_1fr_48px] gap-2">{([[-0.01, "Less volume", Minus], [0.01, "More volume", Plus]] as const).map(([d, l, Icon]) => <button key={l} type="button" aria-label={l} onClick={() => setLots(v => Math.min(0.2, Math.max(0.05, Math.round((v + d) * 100) / 100)))} className={cn("grid h-[46px] place-items-center rounded-[10px] border bg-background", d > 0 && "order-3", ring)}><Icon size={17} /></button>)}<span className="order-2 grid h-[46px] place-items-center rounded-[10px] border text-[17px] font-medium tabular-nums">{lots.toFixed(2)}</span></div></div>
          {slider("The most you can lose")}
          <dl className="space-y-2 border-t pt-3.5 text-sm">{line("Stop price", fmt(stop))}{line("Trade value", `$${fmt(value)}`)}{line("Margin needed (1:5)", `$${fmt(value / 5)}`)}</dl>
          <div className="grid grid-cols-2 gap-2">{(["sell", "buy"] as const).map(s => <button key={s} type="button" onClick={() => place(s)} className={cn("h-[62px] rounded-[10px] leading-tight", s === "buy" ? "bg-primary text-primary-foreground" : "border border-foreground/30 bg-background", ring)}><span className="block font-medium capitalize">{s}</span><span className="text-[13px] tabular-nums opacity-80">{fmt(s === "buy" ? ASK : BID)}</span></button>)}</div>
          <p role="status" className="min-h-5 text-sm text-[var(--gain)]">{placed}</p></div>}
        {on === 1 && <><div>{slider("Move your stop")}</div><div className="space-y-4 border-t pt-5">{([["Profit target", 34, "reached", "var(--gain)"], ["Daily loss", 18, "used", "var(--loss)"], ["Maximum loss", 9, "used", "var(--loss)"]] as const).map(([k, v, w, c]) => <div key={k}><p className="flex justify-between text-sm"><span>{k}</span><span className="text-muted-foreground">{v}% {w}</span></p><div className="mt-2 h-1 rounded-full bg-secondary"><div className="h-1 rounded-full" style={{ width: `${v}%`, background: c }} /></div></div>)}</div></>}
        {on === 2 && (movers.length ? <div><p className="mb-1 text-sm text-muted-foreground">Moving today</p><ul>{movers.slice(0, 6).map(m => <li key={m.id} className="flex justify-between border-t py-2.5 text-[15px]"><span>{m.name}</span><span className={cn("tabular-nums", (m.change ?? 0) >= 0 && "text-[var(--gain)]")}>{(m.change ?? 0) >= 0 ? "+" : "−"}{Math.abs(m.change ?? 0).toFixed(2)}%</span></li>)}</ul></div>
          : <ul className="space-y-1 text-[15px]">{["Candles, Heikin Ashi, lines and areas", "Volume profile and VWAP", "Live order book and trades", "Two or four charts side by side"].map(t => <li key={t} className="border-t py-2.5">{t}</li>)}</ul>)}
        {on === 3 && <div><p className="text-sm text-muted-foreground">One question</p><p className="mt-1.5 text-[17px] font-medium">Your account is $50,000. How much is a 1% risk?</p><div className="mt-3 space-y-2">{["$50", "$500", "$5,000"].map((a, i) => <button key={a} type="button" onClick={() => setAnswer(i)} aria-pressed={answer === i} className={cn("flex min-h-12 w-full items-center rounded-[10px] border px-4 text-left", answer !== null && i === 1 ? "border-[var(--mint)] bg-secondary" : answer === i && "border-foreground/50", ring)}>{a}</button>)}</div><p role="status" className="mt-3 min-h-10 text-sm text-muted-foreground">{answer !== null && "$500. The order panel works out the size for you."}</p></div>}
        <dl className="mt-auto space-y-4">
          {on === 0 && text("Start from what you can lose", "Choose an amount in dollars. The terminal finds the stop price for you.")}
          {on === 1 && <>{text("Drag your stop and target", "Move the lines with your finger or mouse. The order changes when you let go.")}{text("Your limits are checked", "Practice the challenge and see each rule measured line by line.")}</>}
          {on === 2 && <>{text("Draw, measure, replay", `${TOOLS.length} drawing tools, ${INDICATORS.length} indicators, ${TIMEFRAMES.length} timeframes, and a replay that plays past bars one by one.`)}{text("Make it yours", `${PALETTES.length} color themes, or your own colors for every part of the candles.`)}</>}
          {on === 3 && <>{text("Short lessons, real charts", "Swipe through one idea at a time, or play a round on a real chart from the past.")}{text("A journal that talks back", "Notes, a calendar and plain sentences about your habits.")}</>}
        </dl>
      </div>
    </div>
    <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3"><Link to={DEMO} className={primary}>Try it with demo money</Link><Link to="/rules#position-size" className={cn(under, "text-[15px]")}>Lot size calculator</Link></div>
  </div></section>;
}

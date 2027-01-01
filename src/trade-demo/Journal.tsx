import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { Deal } from "@/engine/types";
import { cn } from "@/lib/utils";
import { money, signed, time, tone } from "./format";
import { byDay, duration, figures, monthGrid, monthOf, takeaways } from "./insights";
import { MOODS, TAGS, type Learning, type TradeNote } from "./learning";
import { tradingDay } from "./results";

const short = (n: number) => { const a = Math.abs(n), s = n > 0 ? "+" : n < 0 ? "−" : ""; return `${s}$${a >= 10_000 ? `${(a / 1000).toFixed(0)}K` : a >= 1000 ? `${(a / 1000).toFixed(1)}K` : a.toFixed(0)}`; };

/** Every trading day of a month with its result. */
export function Calendar({ deals, onDay, day }: { deals: readonly Deal[]; day: number | null; onDay: (day: number | null) => void }) {
  const results = byDay(deals), today = tradingDay(Date.now()), [month, setMonth] = useState(() => monthOf(deals.length ? tradingDay(deals[deals.length - 1].closedAt) : today)), weeks = monthGrid(month), inMonth = [...results.values()].filter(r => monthOf(r.day) === month), most = Math.max(1, ...inMonth.map(r => Math.abs(r.net))), net = inMonth.reduce((t, r) => t + r.net, 0);
  const title = new Date(Date.UTC(Math.floor(month / 12), month % 12, 1)).toLocaleDateString([], { month: "long", year: "numeric", timeZone: "UTC" });
  return <section aria-label="Calendar" className="border-b p-3 sm:p-4">
    <div className="mb-3 flex items-center justify-between"><button type="button" aria-label="Month before" onClick={() => setMonth(m => m - 1)} className="grid h-11 w-11 place-items-center rounded-lg hover:bg-secondary"><ChevronLeft size={18} /></button><h3 className="text-center text-sm font-medium">{title}<span className={cn("block font-mono text-xs", tone(net))}>{inMonth.length ? signed(net) : "No trades"}</span></h3><button type="button" aria-label="Month after" disabled={month >= monthOf(today)} onClick={() => setMonth(m => m + 1)} className="grid h-11 w-11 place-items-center rounded-lg hover:bg-secondary disabled:opacity-30"><ChevronRight size={18} /></button></div>
    <div className="mx-auto grid max-w-2xl grid-cols-7 gap-1 text-center text-[11px] text-muted-foreground" aria-hidden="true">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => <span key={d}>{d}</span>)}</div>
    <div className="mx-auto mt-1 grid max-w-2xl grid-cols-7 gap-1">{weeks.flat().map((d, i) => { if (d === null) return <span key={`e${i}`} />; const r = results.get(d), n = new Date(d * 86_400_000).getUTCDate(); return <button key={d} type="button" disabled={!r} aria-pressed={day === d} aria-label={`${n}${r ? `, ${signed(r.net)}, ${r.trades} trades` : ", no trades"}`} onClick={() => onDay(day === d ? null : d)} className={cn("relative flex min-h-[52px] flex-col justify-between overflow-hidden rounded-md border px-1 py-1.5 text-left sm:px-1.5", day === d && "border-foreground", d === today && !r && "border-foreground/40")}>
      {r && <span aria-hidden="true" className={cn("absolute inset-0", r.net >= 0 ? "bg-trade-gain" : "bg-trade-loss")} style={{ opacity: 0.1 + 0.28 * Math.abs(r.net) / most }} />}<span className="relative text-[11px] text-muted-foreground">{n}</span>{r && <span className="relative whitespace-nowrap text-[10px] font-semibold tabular-nums tracking-tight sm:text-[11px]">{short(r.net)}</span>}</button>; })}</div>
    <p className="mt-3 text-[11px] text-muted-foreground">A trading day starts at 22:00 UTC. Tap a day to see its trades.</p>
  </section>;
}

export function Insights({ deals, notes, name }: { deals: readonly Deal[]; notes: Learning["notes"]; name: (s: string) => string }) {
  const f = figures(deals), lines = takeaways(deals, notes, name, money), rows: [string, string, string?][] = [["Average trade", f.expectancy === null ? "—" : signed(f.expectancy), tone(f.expectancy ?? 0)], ["Average win", f.averageWin === null ? "—" : signed(f.averageWin), "trade-gain"], ["Average loss", f.averageLoss === null ? "—" : signed(f.averageLoss), "trade-loss"], ["Average result in R", f.averageR === null ? "Needs stops" : `${f.averageR > 0 ? "+" : f.averageR < 0 ? "−" : ""}${Math.abs(f.averageR).toFixed(2)}R`], ["Winners held", f.holdWin === null ? "—" : duration(f.holdWin)], ["Losers held", f.holdLoss === null ? "—" : duration(f.holdLoss)]];
  return <section aria-label="Insights" className="border-b"><dl className="grid grid-cols-2 gap-px border-b bg-border sm:grid-cols-3">{rows.map(([k, v, t]) => <div key={k} className="bg-card px-4 py-3"><dt className="text-xs text-muted-foreground">{k}</dt><dd className={cn("mt-0.5 font-mono text-sm font-semibold tabular-nums", t)}>{v}</dd></div>)}</dl>
    <div className="p-4"><h3 className="text-sm font-medium">What your trades say</h3>{lines.length ? <ul className="mt-3 max-w-2xl space-y-3 text-[15px] leading-relaxed">{lines.map(l => <li key={l}>{l}</li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">{deals.length < 5 ? `Close ${5 - deals.length} more ${deals.length === 4 ? "trade" : "trades"} and your habits show up here.` : "Nothing stands out yet. Keep writing notes."}</p>}</div></section>;
}

/** One closed trade: why it was opened and how it was handled. */
export function NoteEditor({ deal, name, note, onSave }: { deal: Deal; name: string; note?: TradeNote; onSave: (n: TradeNote) => void }) {
  const [text, setText] = useState(note?.text ?? ""), [tags, setTags] = useState<string[]>(note?.tags ?? []), [mood, setMood] = useState(note?.mood);
  const pill = (on: boolean) => cn("min-h-10 rounded-full border px-3.5 text-sm", on ? "border-[var(--mint)] bg-secondary" : "text-muted-foreground hover:border-foreground/40");
  return <form className="space-y-5" onSubmit={e => { e.preventDefault(); onSave({ text: text.trim(), tags, ...(mood ? { mood } : {}) }); }}>
    <div><DialogTitle>{name} {deal.side} {deal.lots} <span className={cn("ml-1 font-mono", tone(deal.netProfit))}>{signed(deal.netProfit)}</span></DialogTitle><DialogDescription className="mt-1">Open for {duration(deal.closedAt - deal.openedAt)}, closed {time(deal.closedAt)}.</DialogDescription></div>
    <label className="block text-sm font-medium">Why did you take it, and did you follow your plan?<textarea value={text} maxLength={600} rows={3} onChange={e => setText(e.target.value)} placeholder="I bought because…" className="mt-2 w-full resize-y rounded-lg border bg-background px-3 py-2.5 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm" /></label>
    <fieldset><legend className="text-sm font-medium">What describes it?</legend><div className="mt-2 flex flex-wrap gap-2">{TAGS.map(t => <button key={t} type="button" aria-pressed={tags.includes(t)} onClick={() => setTags(l => (l.includes(t) ? l.filter(x => x !== t) : [...l, t]))} className={pill(tags.includes(t))}>{t}</button>)}</div></fieldset>
    <fieldset><legend className="text-sm font-medium">How did you feel?</legend><div className="mt-2 flex flex-wrap gap-2">{MOODS.map(m => <button key={m} type="button" aria-pressed={mood === m} onClick={() => setMood(v => (v === m ? undefined : m))} className={pill(mood === m)}>{m}</button>)}</div></fieldset>
    <button type="submit" className="min-h-12 w-full rounded-lg bg-primary text-[15px] font-medium text-primary-foreground">Save note</button>
  </form>;
}

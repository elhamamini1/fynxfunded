import { useMemo, useState } from "react";
import { ArrowUpRight, Download, NotebookPen } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import type { Deal } from "@/engine/types";
import { platform } from "@/lib/ecosystem";
import { cn } from "@/lib/utils";
import { formatPrice } from "@/trade-chart/bars";
import type { DemoDesk } from "./desk";
import { money, reasonText, signed, time, tone } from "./format";
import { Calendar, Insights, NoteEditor } from "./Journal";
import { emptyLearning, writeNote } from "./learning";
import { balanceLine, byMarket, dealsCsv, tradingDay } from "./results";
import { historyFigures } from "./ticket";

const PERIODS = [[1, "24 hours"], [7, "7 days"], [30, "30 days"], [90, "3 months"], [180, "6 months"], [365, "1 year"], [0, "All"]] as const;

function BalanceChart({ line }: { line: number[] }) {
  const lo = Math.min(...line), hi = Math.max(...line), start = line[0], end = line[line.length - 1], y = (v: number) => 74 - ((v - lo) / (hi - lo || 1)) * 68;
  return <figure className="border-b px-3 pb-3 pt-2"><figcaption className="flex items-baseline justify-between text-xs text-muted-foreground"><span>Balance after each trade</span><span className="font-mono">{money(end)}</span></figcaption>
    <svg viewBox="0 0 320 80" preserveAspectRatio="none" className="mt-1 h-24 w-full" role="img" aria-label={`Balance from ${money(start)} to ${money(end)} over ${line.length - 1} trades`}>
      <line x1="0" x2="320" y1={y(start)} y2={y(start)} stroke="currentColor" strokeOpacity=".3" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      <polyline points={line.map((v, i) => `${((i / Math.max(1, line.length - 1)) * 320).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="1.75" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg></figure>;
}

export default function HistoryPanel({ desk, list, archived, startBalance }: { desk: DemoDesk; list: Deal[]; archived: number; /** Balance before the oldest listed trade. */ startBalance: number }) {
  const [days, setDays] = useState(0), [limit, setLimit] = useState(50), [view, setView] = useState<"trades" | "calendar" | "insights">("trades"), [day, setDay] = useState<number | null>(null), [noting, setNoting] = useState<Deal | null>(null), notes = (desk.view.save?.learn ?? emptyLearning()).notes, name = (s: string) => desk.marketOf(s)?.symbol ?? s;
  const shown = useMemo(() => { const from = days ? Date.now() - days * 86_400_000 : 0; return list.filter(d => d.closedAt >= from); }, [list, days]), rows = view === "calendar" && day !== null ? list.filter(d => tradingDay(d.closedAt) === day) : shown;
  const f = historyFigures(shown), before = startBalance + list.slice(0, list.length - shown.length).reduce((t, d) => t + d.netProfit, 0), markets = byMarket(shown), journal = platform("journal");
  if (!list.length) return <div className="grid min-h-[180px] place-items-center p-6 text-center"><div><p className="font-medium">No closed trades yet</p><p className="mt-1 text-sm text-muted-foreground">Your results, win rate and best markets show here after your first closed trade.</p></div></div>;
  const save = () => { const url = URL.createObjectURL(new Blob([dealsCsv(shown, name)], { type: "text/csv;charset=utf-8" })), a = document.createElement("a"); a.href = url; a.download = "fynx-demo-trades.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
  return <div>
    <div className="flex gap-1 border-b px-3 py-2" role="group" aria-label="Journal view">{([["trades", "Trades"], ["calendar", "Calendar"], ["insights", "Insights"]] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cn("min-h-9 rounded-md px-3 text-sm font-medium", view === v ? "bg-secondary" : "text-muted-foreground hover:text-foreground")}>{l}</button>)}</div>
    {view === "calendar" && <Calendar deals={list} day={day} onDay={setDay} />}
    {view === "insights" && <Insights deals={list} notes={notes} name={name} />}
    {view === "trades" && <div className="flex gap-1 overflow-x-auto border-b px-3 py-2 [scrollbar-width:none]" role="group" aria-label="Period">{PERIODS.map(([d, l]) => <button key={l} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={cn("shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium", days === d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary")}>{l}</button>)}</div>}
    {view === "insights" ? null : !rows.length ? <p className="p-6 text-center text-sm text-muted-foreground">No trades closed in this period.</p> : <>
      {view === "trades" && <><BalanceChart line={balanceLine(before, shown)} />
      <dl className="grid grid-cols-3 gap-px border-b bg-border text-xs sm:grid-cols-6">{([["Net result", signed(f.net), tone(f.net)], ["Trades", String(f.trades)], ["Win rate", f.winRate === null ? "—" : `${f.winRate.toFixed(0)}%`], ["Profit factor", f.profitFactor === null ? "—" : f.profitFactor.toFixed(2)], ["Best", signed(f.best), tone(f.best)], ["Worst", signed(f.worst), tone(f.worst)]] as [string, string, string?][]).map(([l, v, t]) => <div key={l} className="bg-card px-3 py-2"><dt className="text-muted-foreground">{l}</dt><dd className={cn("font-mono text-sm font-semibold tabular-nums", t)}>{v}</dd></div>)}</dl>
      {markets.length > 1 && <section aria-label="Results by market" className="border-b px-3 py-3"><h3 className="text-xs text-muted-foreground">By market</h3><ul className="mt-1">{markets.slice(0, 6).map(r => <li key={r.symbol} className="flex justify-between gap-3 py-1 text-sm"><span>{name(r.symbol)} <span className="text-xs text-muted-foreground">{r.wins} of {r.trades} won</span></span><span className={cn("font-mono tabular-nums", tone(r.net))}>{signed(r.net)}</span></li>)}</ul></section>}
      <div className="flex flex-wrap gap-2 border-b px-3 py-3"><button type="button" onClick={save} className="inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium hover:bg-secondary"><Download size={14} aria-hidden="true" />Download trades</button><a href={journal.href} target="_blank" rel="noopener" className="inline-flex items-center gap-1 rounded-md border px-3 py-2 text-xs font-medium hover:bg-secondary">Review in {journal.name}<ArrowUpRight size={13} aria-hidden="true" /></a></div></>}
      <ul aria-label="Closed trades">{[...rows].reverse().slice(0, limit).map(d => <li key={d.id} className="flex items-start justify-between gap-3 border-b px-3 py-2.5"><span className="min-w-0"><span className="block text-sm font-semibold">{name(d.symbol)} <span className="font-normal">{d.side} {d.lots}</span></span><span className="block font-mono text-xs text-muted-foreground">{formatPrice(d.entryPrice, desk.digitsOf(d.symbol))} → {formatPrice(d.exitPrice, desk.digitsOf(d.symbol))}</span><span className="block text-xs text-muted-foreground">{reasonText(d.reason)}, {time(d.closedAt)}</span></span><span className="flex shrink-0 items-center gap-1"><span className={cn("font-mono text-sm font-semibold tabular-nums", tone(d.netProfit))}>{signed(d.netProfit)}</span><button type="button" onClick={() => setNoting(d)} aria-label={`${notes[d.id] ? "Edit" : "Write a"} note on ${name(d.symbol)}`} title={notes[d.id]?.text || "Write a note"} className={cn("grid h-11 w-11 place-items-center rounded-md hover:bg-secondary", notes[d.id] ? "text-[var(--mint)]" : "text-muted-foreground")}><NotebookPen size={16} /></button></span></li>)}</ul>
      {rows.length > limit && <button type="button" className="w-full py-3 text-sm underline" onClick={() => setLimit(n => n + 100)}>Show more</button>}</>}
    <Dialog open={!!noting} onOpenChange={o => { if (!o) setNoting(null); }}><DialogContent className="fynx-terminal max-h-[92dvh] max-w-md overflow-y-auto">{noting && <NoteEditor key={noting.id} deal={noting} name={name(noting.symbol)} note={notes[noting.id]} onSave={n => { desk.setLearning(l => writeNote(l, noting.id, n, Date.now())); setNoting(null); }} />}</DialogContent></Dialog>
    {archived > 0 && <p className="px-3 py-3 text-xs text-muted-foreground">{archived} older trades are no longer listed. Their results are still in your balance.</p>}
  </div>;
}

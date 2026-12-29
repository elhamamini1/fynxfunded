import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, CheckCircle2, CloudOff, Minus, RotateCcw } from "lucide-react";
import { ECOSYSTEM } from "@/lib/ecosystem";
import { cn } from "@/lib/utils";
import { PRICE_SOURCES } from "@/trade-chart/LiveGate";
import type { DemoDesk, DeskView } from "./desk";
import { money, signed } from "./format";
import { toast } from "./notify";
import { readiness } from "./results";
import { demoRules } from "./specs";

export default function AccountPanel({ desk, view, onRestart }: { desk: DemoDesk; view: DeskView; onRestart: () => void }) {
  const save = view.save!, rules = demoRules(save.plan), report = view.snapshot?.report, m = view.snapshot?.metrics, challenge = save.plan.mode === "challenge", check = readiness(save.plan, save.state.history), older = !!save.state.archived?.deals;
  const [asked, setAsked] = useState<"no" | "sending" | "yes">("no");
  const ask = async () => { setAsked("sending"); try { await desk.tellMeWhenOpen(); setAsked("yes"); } catch { setAsked("no"); toast.error("That did not save. Check your connection and try again."); } };
  const Bar = ({ label, text, share, danger }: { label: string; text: string; share: number; danger?: boolean }) => { const s = Math.max(0, Math.min(1, share)) || 0; return <div><div className="flex justify-between gap-3 text-sm"><span>{label}</span><span className="font-mono text-xs tabular-nums text-muted-foreground">{text}</span></div><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s * 100)}><div className={cn("h-full rounded-full", danger ? "trade-risk-bar" : "bg-foreground")} style={{ width: `${s * 100}%` }} /></div></div>; };
  const daily = m ? save.state.dayStartBalance - m.equity : 0, dailyMax = m ? save.state.dayStartBalance - m.dailyLossFloor : 1, total = m ? rules.startingBalance - m.equity : 0, totalMax = m ? rules.startingBalance - m.maxLossFloor : 1;
  return <div className="mx-auto max-w-2xl space-y-6 p-4">
    <div><h2 className="text-lg font-semibold">{money(save.plan.size)} {challenge ? "practice challenge" : "free practice"}</h2><p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">{view.sync === "saved" ? <><CheckCircle2 size={14} aria-hidden="true" />Saved to your FYNX login</> : <><CloudOff size={14} aria-hidden="true" />{view.sync === "saving" ? "Saving changes…" : view.sync === "offline" ? "Device only · sync unavailable" : "Changes not saved"}</>}</p>
      {m && <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">{([["Balance", money(m.balance)], ["Equity", money(m.equity)], ["Used margin", money(m.margin)], ["Free margin", money(m.freeMargin)], ["Margin level", m.marginLevel ? `${m.marginLevel.toFixed(0)}%` : "—"]] as const).map(([l, v]) => <div key={l}><dt className="text-xs text-muted-foreground">{l}</dt><dd className="font-mono tabular-nums">{v}</dd></div>)}</dl>}</div>
    {challenge && m && report && <section aria-label="Practice challenge" className="space-y-4 border-t pt-5">
      {report.ready && <p className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">You met every objective of phase 1.</p>}
      <Bar label="Profit target" text={`${signed(report.profit)} of ${money(report.targetProfit ?? 0)}`} share={report.profit / (report.targetProfit || 1)} />
      <Bar label="Daily loss used" text={`${money(Math.max(0, daily))} of ${money(dailyMax)}`} share={daily / dailyMax} danger={daily / dailyMax > 0.7} />
      <Bar label="Maximum loss used" text={`${money(Math.max(0, total))} of ${money(totalMax)}`} share={total / totalMax} danger={total / totalMax > 0.7} />
      <p className="text-xs text-muted-foreground">The daily limit restarts at 22:00 UTC.</p>
    </section>}
    <section aria-labelledby="ready-title" className="border-t pt-5" data-testid="readiness">
      <h2 id="ready-title" className="font-semibold">Ready for a real challenge?</h2>
      {older ? <p className="mt-1 text-sm text-muted-foreground">This demo has too many trades to check. Start a new one to measure yourself again.</p> : <>
        <p className="mt-1 text-sm text-muted-foreground">{check.ready ? "Your closed demo trades meet every phase 1 rule." : save.state.history.length ? "Your closed demo trades against the phase 1 rules:" : "Close a few trades and see how they compare with the phase 1 rules:"}</p>
        <ul className="mt-3 divide-y border-y text-sm">{check.items.map(i => <li key={i.label} className="flex items-center gap-3 py-2.5"><span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full border", i.ok && "border-foreground bg-foreground text-background")}>{i.ok ? <Check size={12} aria-hidden="true" /> : <Minus size={11} className="text-muted-foreground" aria-hidden="true" />}<span className="sr-only">{i.ok ? "Met" : "Not met yet"}</span></span><span className="flex-1">{i.label}</span><span className="text-right"><span className="block font-mono text-xs tabular-nums">{i.now}</span><span className="block text-xs text-muted-foreground">{i.need}</span></span></li>)}</ul></>}
      <p className="mt-3 text-xs text-muted-foreground">A guide for practice. A real challenge is measured on its own account, with open trades counted too.</p>
      <div className="mt-4 flex flex-wrap gap-2">{asked === "yes" ? <p role="status" className="rounded-md bg-secondary px-4 py-2.5 text-sm">Done. We will email you when challenges open.</p> : <button type="button" disabled={asked === "sending"} onClick={() => void ask()} className="rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">Email me when challenges open</button>}<Link to="/challenges" className="rounded-md border px-4 py-2.5 text-sm font-medium hover:bg-secondary">See the challenges</Link></div>
    </section>
    <section className="flex flex-wrap gap-2 border-t pt-5"><button type="button" className="inline-flex items-center gap-2 rounded-md border px-4 py-2.5 text-sm font-medium hover:bg-secondary" onClick={onRestart}><RotateCcw size={15} aria-hidden="true" />Start a new demo</button><Link to="/account" className="rounded-md border px-4 py-2.5 text-sm font-medium hover:bg-secondary">My FYNX login</Link></section>
    <nav aria-label="More from FYNX" className="border-t pt-5"><h2 className="font-semibold">More from FYNX</h2><ul className="mt-2 divide-y border-y text-sm">{ECOSYSTEM.filter(p => p.id !== "trade").map(p => { const body = <><span className="font-medium">{p.name}</span><span className="text-right text-xs text-muted-foreground">{p.text}</span></>, cls = "flex items-center justify-between gap-4 py-3 hover:bg-secondary"; return <li key={p.id}>{p.href.startsWith("/") ? <Link to={p.href} className={cls}>{body}</Link> : <a href={p.href} target="_blank" rel="noopener" className={cls}>{body}</a>}</li>; })}</ul></nav>
    <div className="space-y-2 text-xs leading-relaxed text-muted-foreground"><p>Stops, targets, alerts and limits are checked while this page is open. When you come back after closing it, the prices you missed are played through first, except for alerts. 24 less common forex pairs have one official price a day and are for charts only.</p><p>Prices come from {PRICE_SOURCES}. They can differ from a broker's prices. Demo results do not predict real results.</p></div>
  </div>;
}

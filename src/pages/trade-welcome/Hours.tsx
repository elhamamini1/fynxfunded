import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { forexMarketOpen } from "@/trade-access/instruments";
import { TRADING_CENTRES, centreStatus, formatMinutes } from "@/trade-access/sessions";
import { openSpans } from "./open-spans";
import { h2, pad, section } from "./shared";

/** The four trading centres on the visitor's own clock. */
export default function Hours() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const t = window.setInterval(() => setNow(new Date()), 15_000); return () => window.clearInterval(t); }, []);
  const mins = now ? now.getHours() * 60 + now.getMinutes() : 0, forex = !!now && forexMarketOpen(now);
  return <section className={section} aria-labelledby="hours-title"><div className={cn(pad, "grid gap-9 lg:grid-cols-[1fr_2.1fr] lg:gap-16")}>
    <div><h2 id="hours-title" className={h2}>{forex ? "Forex is open." : "Forex is closed."}</h2><p className="mt-4 max-w-sm text-[15px] leading-relaxed text-muted-foreground">Crypto and contracts trade day and night. The bars show usual business hours in your time zone.</p></div>
    <div data-testid="session-strip"><ul className="space-y-5">{TRADING_CENTRES.map(c => {
      const s = now ? centreStatus(c, now) : null, spans = s ? openSpans(c, s.localTime, mins) : [];
      return <li key={c.id}><div className="mb-2 flex items-baseline justify-between gap-4 text-[15px]"><span>{c.city}</span><span className={cn("tabular-nums", s?.open ? "text-[var(--mint)]" : "text-muted-foreground")}>{s ? `${s.localTime}, ${s.open ? `closes in ${formatMinutes(s.minutesToChange!)}` : s.minutesToChange !== null ? `opens in ${formatMinutes(s.minutesToChange)}` : "closed"}` : " "}</span></div>
        <div className="relative h-2.5 overflow-hidden rounded-full bg-secondary" aria-hidden="true">{spans.map(([from, to]) => <i key={from} className={cn("absolute inset-y-0", s?.open ? "bg-[var(--mint)]" : "bg-foreground/30")} style={{ left: `${from / 14.4}%`, width: `${(to - from) / 14.4}%` }} />)}{now && <i className="absolute inset-y-0 w-0.5 bg-foreground ring-2 ring-background" style={{ left: `${mins / 14.4}%` }} />}</div></li>;
    })}</ul><div className="mt-3 flex justify-between text-[13px] tabular-nums text-muted-foreground" aria-hidden="true">{["00:00", "06:00", "12:00", "18:00", "24:00"].map(t => <span key={t}>{t}</span>)}</div></div>
  </div></section>;
}

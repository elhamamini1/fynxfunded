import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { ChartEngine } from "@/trade-chart/engine";
import { loadBars } from "@/trade-chart/feeds";
import { marketFromId } from "@/trade-chart/markets";
import { onLook, readLook } from "@/trade-chart/prefs";
import { TF_SECONDS, type Candle, type Market, type Timeframe } from "@/trade-chart/types";
import { judge, makeRound, readRound, REWARD, SEEN, type Choice, type Round } from "./rounds";
import { STYLES, type StyleId } from "./specs";

const POOL = ["HL:BTC", "HL:ETH", "HL:SOL", "HL:xyz:GOLD", "HL:xyz:SP500", "HL:xyz:XYZ100", "HL:xyz:NVDA", "HL:xyz:TSLA"];
const cache = new Map<string, Candle[]>();
const word = (r: number) => `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(r % 1 ? 2 : 0)}R`;

/** One chart round: 70 real bars, a choice, and then the next 40 bars play out. No money is involved. */
export default function ChartRound({ dark, style = "day", onResult }: { dark: boolean; style?: StyleId; onResult: (good: boolean, r: number) => void }) {
  const host = useRef<HTMLDivElement>(null), engine = useRef<ChartEngine | null>(null), [round, setRound] = useState<(Round & { market: Market; tf: Timeframe }) | null>(null), [state, setState] = useState<"loading" | "ask" | "playing" | "done" | "failed">("loading"), [choice, setChoice] = useState<Choice>("wait"), turn = useRef(0);
  const next = useCallback(async () => {
    const mine = ++turn.current, tf = STYLES.find(s => s.id === style)!.timeframe; setState("loading");
    for (let i = 0; i < 5; i++) {
      const market = marketFromId(POOL[Math.floor(Math.random() * POOL.length)])!, key = `${market.id}|${tf}`;
      try {
        const bars = cache.get(key) ?? (await loadBars(market, tf)).bars; if (turn.current !== mine) return; cache.set(key, bars);
        const made = makeRound(bars, Math.random());
        // The clock on the axis is neutral, so the date does not give the answer away.
        if (made) { setRound({ ...made, market, tf }); setState("ask"); return; }
      } catch { /* try another market */ }
      if (turn.current !== mine) return;
    }
    setState("failed");
  }, [style]);
  useEffect(() => { const t = turn; void next(); return () => { t.current++; }; }, [next]);
  const ready = !!round;
  useEffect(() => {
    if (!host.current || !ready) return;
    const e = new ChartEngine(host.current); engine.current = e; e.setLook({ ...readLook(), countdown: false, marks: false }); e.setZone("utc");
    const off = onLook(l => e.setLook({ ...l, countdown: false, marks: false }));
    return () => { off(); e.destroy(); engine.current = null; };
  }, [ready]);
  useEffect(() => { engine.current?.setTheme(dark); }, [dark, ready]);
  const shown = useCallback((n: number) => round!.bars.slice(0, n).map((b, i) => ({ ...b, t: 946_857_600 + i * TF_SECONDS[round!.tf] })), [round]);
  useEffect(() => { if (!round || !engine.current) return; engine.current.setLines([]); engine.current.setData(shown(SEEN), { tf: round.tf }); engine.current.showSpan(SEEN * TF_SECONDS[round.tf]); }, [round, shown]);

  const decide = (c: Choice) => {
    if (!round || state !== "ask") return; setChoice(c);
    const e = engine.current, d = c === "sell" ? -1 : 1;
    if (c !== "wait") e?.setLines([{ id: "e", price: round.entry, label: c === "buy" ? "Buy" : "Sell", tone: "entry" }, { id: "s", price: round.entry - d * round.risk, label: "Stop", tone: "stop" }, { id: "t", price: round.entry + d * round.risk * REWARD, label: "Target", tone: "target" }]);
    setState("playing");
  };
  useEffect(() => {
    if (state !== "playing" || !round) return;
    const result = judge(round, choice), end = SEEN + (result.mine?.bars ?? round.bars.length - SEEN); let n = SEEN;
    const finish = () => { clearInterval(t); setState("done"); onResult(result.good, result.r); };
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const t = setInterval(() => { n = calm ? end : n + 1; engine.current?.push(shown(n).slice(calm ? 0 : -1)); if (n >= end) finish(); }, 90);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the result is reported once per round
  }, [state]);

  const result = round && state === "done" ? judge(round, choice) : null;
  return <div className="flex h-full min-h-[460px] flex-col" data-testid="chart-round">
    <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl border">{round && <div ref={host} className="absolute inset-0" />}
      {state === "loading" && <p role="status" className="absolute inset-0 grid place-items-center bg-card text-sm text-muted-foreground">Finding a chart</p>}
      {state === "failed" && <div role="alert" className="absolute inset-0 grid place-items-center bg-card p-6 text-center text-sm"><div><p>Past prices did not load.</p><button type="button" onClick={() => void next()} className="mt-3 min-h-11 rounded-lg bg-primary px-5 font-medium text-primary-foreground">Try again</button></div></div>}</div>
    {(state === "ask" || state === "playing") && round && <div className="pt-4"><p className="text-[17px] font-medium">A real chart from the past. What would you do?</p><p className="mt-1 text-sm text-muted-foreground">Your stop is 1.5 usual bars away and your target is twice that. The market’s name comes after.</p>
      <div className="mt-4 grid grid-cols-3 gap-2">{([["sell", "Sell"], ["wait", "Wait"], ["buy", "Buy"]] as const).map(([c, text]) => <button key={c} type="button" disabled={state !== "ask"} aria-pressed={state === "playing" && choice === c} onClick={() => decide(c)} className={cn("min-h-[52px] rounded-lg text-[15px] font-medium disabled:opacity-40", c === "sell" ? "trade-sell" : c === "buy" ? "trade-buy" : "border")}>{text}</button>)}</div></div>}
    {result && round && <div className="pt-4" role="status"><p className="flex items-baseline justify-between gap-3"><span className="text-[17px] font-medium">{choice === "wait" ? (result.good ? "Waiting was fine here" : "There was a move to catch") : result.mine!.end === "target" ? "Target reached" : result.mine!.end === "stop" ? "Stopped out" : "Time ran out"}</span>{choice !== "wait" && <span className={cn("text-3xl font-medium tracking-[-0.03em]", result.r > 0 ? "trade-gain" : result.r < 0 ? "trade-loss" : "")}>{word(result.r)}</span>}</p>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">This was {round.market.name} on {round.tf} bars. {readRound(round)} A buy gave {word(result.buy.r)}, a sell {word(result.sell.r)}. One chart proves nothing: what counts is whether your reason was good.</p>
      <button type="button" onClick={() => void next()} className="mt-4 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-lg bg-primary text-[15px] font-medium text-primary-foreground">Next chart<ArrowRight size={17} aria-hidden="true" /></button></div>}
  </div>;
}

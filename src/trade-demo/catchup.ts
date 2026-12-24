import { tick } from "@/engine/core";
import type { AccountState, EngineEvent, InstrumentSpec, QuoteBook, RuleSet } from "@/engine/types";
import type { Candle } from "@/trade-chart/types";
import { halfSpread, quoteOf, symbolOf, type DemoMarket } from "./specs";

/**
 * Demo accounts run in the trader's browser, so nothing checks stops while the
 * page is closed. When the trader comes back, the missed bars are played
 * through the engine in order: stops, targets, waiting orders and loss limits
 * happen at the time and price they would have been reached.
 *
 * Inside one bar the real order of the high and low is unknown. A rising bar is
 * played open → low → high → close and a falling one open → high → low → close,
 * the usual convention.
 */
export interface MissedBars { demo: DemoMarket; bars: Candle[] }

/** Middle prices a bar passes through, with a stop at every level the account waits for. */
export function barPath(b: Candle, levels: readonly number[]): number[] {
  const turns = b.c >= b.o ? [b.o, b.l, b.h, b.c] : [b.o, b.h, b.l, b.c], out = [b.o];
  for (let i = 1; i < turns.length; i++) {
    const from = turns[i - 1], to = turns[i], up = to > from;
    const between = [...levels.filter(l => (up ? l > from && l < to : l < from && l > to)), from + (to - from) / 3, from + ((to - from) * 2) / 3];
    out.push(...between.sort((x, y) => (up ? x - y : y - x)), to);
  }
  return out;
}

/** Every price this account reacts to on one market, as middle prices (buys open at the ask and close at the bid). */
export function watchLevels(state: AccountState, demo: DemoMarket): number[] {
  const symbol = symbolOf(demo.market), out: number[] = [];
  const add = (p: number | undefined, side: 1 | -1) => { if (p !== undefined) out.push(p + side * halfSpread(demo, p)); };
  for (const p of state.positions) if (p.symbol === symbol) for (const l of [p.stopLoss, p.takeProfit]) add(l, p.side === "buy" ? 1 : -1);
  for (const o of state.orders) if (o.symbol === symbol) { add(o.price, o.side === "buy" ? -1 : 1); for (const l of [o.stopLoss, o.takeProfit]) add(l, o.side === "buy" ? 1 : -1); }
  return out;
}

export function catchUp(state: AccountState, opts: { rules: RuleSet; specs: Record<string, InstrumentSpec | undefined>; quotes: QuoteBook; missed: readonly MissedBars[]; seconds: number; until: number; newId: (prefix: string) => string }): { state: AccountState; events: EngineEvent[] } {
  // Today's prices are only used to turn yen, pounds… into dollars: they never trigger anything in the past.
  const quotes: QuoteBook = {};
  for (const [k, q] of Object.entries(opts.quotes)) if (q) quotes[k] = { ...q, time: 0 };
  const byTime = new Map<number, { demo: DemoMarket; bar: Candle }[]>();
  for (const m of opts.missed) for (const b of m.bars) byTime.set(b.t, [...(byTime.get(b.t) ?? []), { demo: m.demo, bar: b }]);
  let current = state; const events: EngineEvent[] = [];
  const step = (now: number) => {
    if (now > opts.until) return;
    const r = tick(current, { specs: opts.specs, quotes, rules: opts.rules, now, maxQuoteAgeMs: opts.seconds * 1000, newId: opts.newId });
    current = r.state; events.push(...r.events);
  };
  for (const t of [...byTime.keys()].sort((a, b) => a - b)) {
    if (!current.positions.length && !current.orders.length) break;
    const rows = byTime.get(t)!;
    for (const r of rows) quotes[symbolOf(r.demo.market)] = quoteOf(r.demo, r.bar.o, t * 1000);
    rows.forEach(r => {
      const path = barPath(r.bar, watchLevels(current, r.demo));
      path.forEach((mid, i) => { const now = t * 1000 + Math.floor((i / path.length) * opts.seconds * 1000 * 0.98); quotes[symbolOf(r.demo.market)] = quoteOf(r.demo, mid, now); for (const o of rows) { const s = symbolOf(o.demo.market), q = quotes[s]; if (q) quotes[s] = { ...q, time: Math.min(q.time, now) }; } step(now); });
    });
  }
  return { state: current, events };
}

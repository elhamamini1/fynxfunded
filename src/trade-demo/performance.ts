import type { Deal } from "@/engine/types";
import type { Candle, Timeframe } from "@/trade-chart/types";
import { roundTo } from "./specs";

export type Point = { time: number; value: number };
type Close = Pick<Deal, "closedAt" | "netProfit">;
export const DAY = 86_400_000;

/** Use actual closes, never interpolate between trades. Previously archived P/L is in the opening balance. */
export function performance(balance: number, trades: readonly Close[], since: number, now: number) {
  const closes = trades.filter(d => d.closedAt >= since && d.closedAt <= now).sort((a, b) => a.closedAt - b.closedAt);
  const net = roundTo(closes.reduce((sum, d) => sum + d.netProfit, 0), 2);
  const start = roundTo(balance - net, 2);
  let value = start, peak = start, drawdown = 0;
  const points = [{ time: since, value }];
  for (const d of closes) {
    value = roundTo(value + d.netProfit, 2);
    peak = Math.max(peak, value);
    if (peak > 0) drawdown = Math.max(drawdown, (peak - value) / peak);
    points.push({ time: d.closedAt, value });
  }
  points.push({ time: now, value: balance });
  return { closes, net, start, points, drawdown, change: start > 0 ? net / start : null };
}

export function interval(ms: number): Timeframe {
  if (ms < 20 * 3_600_000) return "1m";
  if (ms < 10 * DAY) return "15m";
  if (ms < 58 * DAY) return "1H";
  if (ms < 230 * DAY) return "4H";
  return "1D";
}

/** Use the last completed bar at the start, then completed bars up to the end.
 * Missing boundaries mean no comparison, even if some historical prices exist. */
export function matchedBenchmark(bars: readonly Candle[], seconds: number, from: number, to: number, initial: number): Point[] {
  const step = seconds * 1000;
  const completed = bars.map(b => ({ time: (b.t + seconds) * 1000, value: b.c }))
    .filter(p => p.time <= to && p.time > from - step && p.value > 0 && Number.isFinite(p.value))
    .sort((a, b) => a.time - b.time);
  if (initial <= 0 || completed.length < 2 || completed[0].time > from || completed.at(-1)!.time <= to - step) return [];
  if (completed.some((p, i) => i > 0 && p.time !== completed[i - 1].time + step)) return [];
  return completed.map(p => ({ time: Math.max(p.time, from), value: initial * p.value / completed[0].value }));
}

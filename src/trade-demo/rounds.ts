import { atr, ema } from "@/trade-chart/indicators";
import type { Candle } from "@/trade-chart/types";

/** A practice round on real past bars: look at the first part, decide, then watch what followed. Pure. */
export const SEEN = 70, HIDDEN = 40, REWARD = 2;
export type Choice = "buy" | "sell" | "wait";
export interface Round { bars: Candle[]; entry: number; /** Distance of the stop, 1.5 times a usual bar. */ risk: number }
export interface Outcome { r: number; bars: number; end: "target" | "stop" | "time" }

/** Cuts a round out of history. `random` is 0 to 1. Null when there is too little history or the bars do not move. */
export function makeRound(bars: readonly Candle[], random: number): Round | null {
  const size = SEEN + HIDDEN, room = bars.length - size; if (room < 1) return null;
  const from = Math.min(room - 1, Math.max(0, Math.floor(random * room))), part = bars.slice(from, from + size), a = atr(part.slice(0, SEEN), 14)[SEEN - 1], entry = part[SEEN - 1].c;
  return a && a > 0 && a * 3 < entry ? { bars: part, entry, risk: a * 1.5 } : null;
}
/** What a trade would have done. When one bar touches both levels, the stop counts first. */
export function play(round: Round, side: "buy" | "sell"): Outcome {
  const d = side === "buy" ? 1 : -1, stop = round.entry - d * round.risk, target = round.entry + d * round.risk * REWARD, later = round.bars.slice(SEEN);
  for (let i = 0; i < later.length; i++) {
    const b = later[i];
    if (d === 1 ? b.l <= stop : b.h >= stop) return { r: -1, bars: i + 1, end: "stop" };
    if (d === 1 ? b.h >= target : b.l <= target) return { r: REWARD, bars: i + 1, end: "target" };
  }
  return { r: Math.round(((later[later.length - 1].c - round.entry) * d / round.risk) * 100) / 100, bars: later.length, end: "time" };
}
export function judge(round: Round, choice: Choice): { mine: Outcome | null; buy: Outcome; sell: Outcome; good: boolean; r: number } {
  const buy = play(round, "buy"), sell = play(round, "sell"), mine = choice === "wait" ? null : choice === "buy" ? buy : sell;
  // Waiting is right when neither side reached its target.
  return { mine, buy, sell, r: mine?.r ?? 0, good: mine ? mine.r > 0 : Math.max(buy.r, sell.r) < REWARD };
}
/** What could be seen at the moment of the choice, in plain words. */
export function readRound(round: Round): string {
  const seen = round.bars.slice(0, SEEN), e = ema(seen.map(b => b.c), 20), now = e[SEEN - 1]!, before = e[SEEN - 11]!, slope = (now - before) / round.risk, last = seen[SEEN - 1].c, hi = Math.max(...seen.slice(-30).map(b => b.h)), lo = Math.min(...seen.slice(-30).map(b => b.l)), at = (last - lo) / (hi - lo || 1);
  const trend = slope > 0.6 ? "The 20-bar average was rising" : slope < -0.6 ? "The 20-bar average was falling" : "The 20-bar average was flat";
  const place = at > 0.8 ? "and the price was near the top of its last 30 bars" : at < 0.2 ? "and the price was near the bottom of its last 30 bars" : "and the price was in the middle of its last 30 bars";
  return `${trend}, ${place}.`;
}

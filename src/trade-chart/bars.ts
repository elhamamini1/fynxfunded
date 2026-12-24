import type { Candle } from "./types";

/** Helpers that clean, group and merge price bars. Pure, no network. */

const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);

/** One checked bar, or null when a value is missing or impossible. Prices must be above zero. */
export function bar(t: unknown, o: unknown, h: unknown, l: unknown, c: unknown, v: unknown = 0): Candle | null {
  const x = { t: Math.floor(num(t)), o: num(o), h: num(h), l: num(l), c: num(c), v: num(v) };
  if (![x.t, x.o, x.h, x.l, x.c].every(n => Number.isFinite(n) && n > 0)) return null;
  // Some venues round the open/close outside the high/low by a tick: widen instead of dropping the bar.
  x.h = Math.max(x.h, x.o, x.c); x.l = Math.min(x.l, x.o, x.c);
  if (!Number.isFinite(x.v) || x.v < 0) x.v = 0;
  return x;
}

/** Oldest first, one bar per time (the later entry wins). */
export function tidy(list: readonly (Candle | null)[]): Candle[] {
  const map = new Map<number, Candle>();
  for (const c of list) if (c) map.set(c.t, c);
  return [...map.values()].sort((a, b) => a.t - b.t);
}

/** Start of the bar a moment belongs to. Weeks start on Monday (UTC). */
export function bucketStart(t: number, seconds: number): number {
  if (seconds === 604_800) return Math.floor((t - 345_600) / 604_800) * 604_800 + 345_600;
  return Math.floor(t / seconds) * seconds;
}

/** Combines small bars into larger ones. */
export function group(list: readonly Candle[], seconds: number): Candle[] {
  const out: Candle[] = [];
  for (const c of list) {
    const t = bucketStart(c.t, seconds), last = out[out.length - 1];
    if (last && last.t === t) { last.h = Math.max(last.h, c.h); last.l = Math.min(last.l, c.l); last.c = c.c; last.v += c.v; }
    else out.push({ ...c, t });
  }
  return out;
}

/** Puts newer bars over the end of a list (same time replaces, later time is added). */
export function mergeBars(list: readonly Candle[], fresh: readonly Candle[]): Candle[] {
  if (!fresh.length) return list as Candle[];
  if (!list.length) return tidy(fresh);
  const from = fresh[0].t;
  let cut = list.length;
  while (cut > 0 && list[cut - 1].t >= from) cut--;
  return [...list.slice(0, cut), ...tidy([...list.slice(cut), ...fresh])];
}

/** Applies one trade to the newest bar, or opens the next bar. Trades older than the newest bar are ignored. */
export function applyTrade(list: readonly Candle[], seconds: number, trade: { price: number; size?: number; time: number }): Candle | null {
  const last = list[list.length - 1];
  if (!last || !(trade.price > 0)) return null;
  const t = bucketStart(trade.time, seconds), size = trade.size && trade.size > 0 ? trade.size : 0;
  if (t < last.t) return null;
  if (t === last.t) return { ...last, h: Math.max(last.h, trade.price), l: Math.min(last.l, trade.price), c: trade.price, v: last.v + size };
  return { t, o: trade.price, h: trade.price, l: trade.price, c: trade.price, v: size };
}

/** Decimals that suit a price: five meaningful figures, between 2 and 12 decimals for small prices. */
export function priceDigits(p: number): number {
  if (!(p > 0)) return 2;
  if (p >= 1000) return 2;
  return Math.max(2, Math.min(12, 4 - Math.floor(Math.log10(p))));
}

export function formatPrice(p: number, digits: number): string {
  if (!Number.isFinite(p)) return "—";
  return digits <= 3 && Math.abs(p) >= 1000 ? p.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }) : p.toFixed(digits);
}

export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(2)}K`;
  return a >= 1 || a === 0 ? n.toFixed(2) : n.toPrecision(3);
}

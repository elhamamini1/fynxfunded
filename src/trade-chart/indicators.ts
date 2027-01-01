import type { Candle, IndicatorConfig, IndicatorKind } from "./types";

/**
 * Indicator maths for the FYNX chart. Pure functions: one value per bar, `null`
 * until enough bars exist. Nothing is drawn or guessed for the warm-up bars.
 */
export type Series = (number | null)[];

export function sma(values: readonly number[], n: number): Series {
  const out: Series = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    out.push(i >= n - 1 ? sum / n : null);
  }
  return out;
}

/** Exponential average seeded with the simple average of the first `n` values. */
export function ema(values: readonly (number | null)[], n: number): Series {
  const out: Series = [];
  const k = 2 / (n + 1);
  let prev: number | null = null, sum = 0, seen = 0;
  for (const v of values) {
    if (v === null) { out.push(null); continue; }
    if (prev === null) {
      sum += v; seen++;
      if (seen === n) { prev = sum / n; out.push(prev); } else out.push(null);
    } else { prev = v * k + prev * (1 - k); out.push(prev); }
  }
  return out;
}

export function bollinger(values: readonly number[], n: number, mult: number): { mid: Series; upper: Series; lower: Series } {
  const mid = sma(values, n), upper: Series = [], lower: Series = [];
  for (let i = 0; i < values.length; i++) {
    const m = mid[i];
    if (m === null) { upper.push(null); lower.push(null); continue; }
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += (values[j] - m) ** 2;
    const sd = Math.sqrt(s / n);
    upper.push(m + mult * sd); lower.push(m - mult * sd);
  }
  return { mid, upper, lower };
}

/** Wilder's RSI. */
export function rsi(values: readonly number[], n: number): Series {
  const out: Series = values.length ? [null] : [];
  let gain = 0, loss = 0;
  for (let i = 1; i < values.length; i++) {
    const d = values[i] - values[i - 1], up = Math.max(d, 0), down = Math.max(-d, 0);
    if (i <= n) {
      gain += up; loss += down;
      if (i < n) { out.push(null); continue; }
      gain /= n; loss /= n;
    } else { gain = (gain * (n - 1) + up) / n; loss = (loss * (n - 1) + down) / n; }
    out.push(loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss));
  }
  return out;
}

export function macd(values: readonly number[], fast: number, slow: number, signal: number): { line: Series; signal: Series; hist: Series } {
  const f = ema(values, fast), s = ema(values, slow);
  const line = f.map((v, i) => { const w = s[i]; return v === null || w === null ? null : v - w; });
  const sig = ema(line, signal);
  return { line, signal: sig, hist: line.map((v, i) => { const w = sig[i]; return v === null || w === null ? null : v - w; }) };
}

/** Wilder's average true range. */
export function atr(c: readonly Candle[], n: number): Series {
  const out: Series = [];
  let prev: number | null = null, sum = 0;
  for (let i = 0; i < c.length; i++) {
    const tr = i === 0 ? c[i].h - c[i].l : Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
    if (prev === null) { sum += tr; if (i === n - 1) { prev = sum / n; out.push(prev); } else out.push(null); }
    else { prev = (prev * (n - 1) + tr) / n; out.push(prev); }
  }
  return out;
}

export function stochastic(c: readonly Candle[], n: number, smooth: number, d: number): { k: Series; d: Series } {
  const raw: Series = c.map((bar, i) => {
    if (i < n - 1) return null;
    let hi = -Infinity, lo = Infinity;
    for (let j = i - n + 1; j <= i; j++) { hi = Math.max(hi, c[j].h); lo = Math.min(lo, c[j].l); }
    return hi === lo ? 50 : ((bar.c - lo) / (hi - lo)) * 100;
  });
  const k = smaGaps(raw, smooth);
  return { k, d: smaGaps(k, d) };
}

/** Simple average over a series that starts with empty bars. */
function smaGaps(values: Series, n: number): Series {
  const first = values.findIndex(v => v !== null);
  if (first < 0) return values.map(() => null);
  return [...values.slice(0, first).map(() => null), ...sma(values.slice(first) as number[], n)];
}

/** Volume-weighted average price, restarted at every UTC day. `null` when the market reports no volume. */
export function vwap(c: readonly Candle[]): Series {
  let day = -1, pv = 0, vol = 0;
  return c.map(b => {
    const d = Math.floor(b.t / 86_400);
    if (d !== day) { day = d; pv = 0; vol = 0; }
    pv += ((b.h + b.l + b.c) / 3) * b.v; vol += b.v;
    return vol > 0 ? pv / vol : null;
  });
}

export function supertrend(c: readonly Candle[], n: number, mult: number): { value: Series; up: boolean[] } {
  const a = atr(c, n), value: Series = [], up: boolean[] = [];
  let upper = 0, lower = 0, trendUp = true, started = false;
  for (let i = 0; i < c.length; i++) {
    const r = a[i];
    if (r === null) { value.push(null); up.push(true); continue; }
    const mid = (c[i].h + c[i].l) / 2, bu = mid + mult * r, bl = mid - mult * r;
    if (!started) { upper = bu; lower = bl; trendUp = c[i].c >= mid; started = true; }
    else {
      const pc = c[i - 1].c;
      const nu = bu < upper || pc > upper ? bu : upper, nl = bl > lower || pc < lower ? bl : lower;
      if (trendUp && c[i].c < nl) trendUp = false;
      else if (!trendUp && c[i].c > nu) trendUp = true;
      upper = nu; lower = nl;
    }
    value.push(trendUp ? lower : upper); up.push(trendUp);
  }
  return { value, up };
}

/** Ichimoku lines aligned to the bar they belong to; the chart shifts the cloud `kijun` bars ahead. */
export function ichimoku(c: readonly Candle[], tenkan: number, kijun: number, senkou: number): { conv: Series; base: Series; a: Series; b: Series } {
  const mid = (n: number): Series => c.map((_, i) => {
    if (i < n - 1) return null;
    let hi = -Infinity, lo = Infinity;
    for (let j = i - n + 1; j <= i; j++) { hi = Math.max(hi, c[j].h); lo = Math.min(lo, c[j].l); }
    return (hi + lo) / 2;
  });
  const conv = mid(tenkan), base = mid(kijun);
  return { conv, base, a: conv.map((v, i) => { const w = base[i]; return v === null || w === null ? null : (v + w) / 2; }), b: mid(senkou) };
}

export function heikinAshi(c: readonly Candle[]): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < c.length; i++) {
    const b = c[i], close = (b.o + b.h + b.l + b.c) / 4;
    const open = i === 0 ? (b.o + b.c) / 2 : (out[i - 1].o + out[i - 1].c) / 2;
    out.push({ t: b.t, o: open, c: close, h: Math.max(b.h, open, close), l: Math.min(b.l, open, close), v: b.v });
  }
  return out;
}

/** Weighted average: the newest bar counts most. */
export function wma(values: readonly (number | null)[], n: number): Series {
  const sum = (n * (n + 1)) / 2;
  return values.map((_, i) => {
    if (i < n - 1) return null;
    let t = 0;
    for (let k = 0; k < n; k++) { const v = values[i - k]; if (v === null) return null; t += v * (n - k); }
    return t / sum;
  });
}
/** Hull average: smooth, with little delay. */
export function hma(values: readonly number[], n: number): Series {
  const half = wma(values, Math.max(1, Math.round(n / 2))), full = wma(values, n);
  return wma(half.map((v, i) => { const w = full[i]; return v === null || w === null ? null : 2 * v - w; }), Math.max(1, Math.round(Math.sqrt(n))));
}
export function keltner(c: readonly Candle[], n: number, mult: number): { mid: Series; upper: Series; lower: Series } {
  const mid = ema(c.map(b => b.c), n), r = atr(c, n), band = (k: number): Series => mid.map((v, i) => { const a = r[i]; return v === null || a === null ? null : v + k * a; });
  return { mid, upper: band(mult), lower: band(-mult) };
}
/** Highest high and lowest low of the last `n` bars. */
export function donchian(c: readonly Candle[], n: number): { mid: Series; upper: Series; lower: Series } {
  const upper: Series = [], lower: Series = [];
  c.forEach((_, i) => {
    if (i < n - 1) { upper.push(null); lower.push(null); return; }
    let hi = -Infinity, lo = Infinity; for (let j = i - n + 1; j <= i; j++) { hi = Math.max(hi, c[j].h); lo = Math.min(lo, c[j].l); }
    upper.push(hi); lower.push(lo);
  });
  return { upper, lower, mid: upper.map((u, i) => (u === null ? null : (u + lower[i]!) / 2)) };
}
/** Wilder's parabolic stop and reverse. */
export function psar(c: readonly Candle[], step: number, max: number): { value: Series; up: boolean[] } {
  const value: Series = [], up: boolean[] = []; if (!c.length) return { value, up };
  let rising = c.length > 1 ? c[1].c >= c[0].c : true, sar = rising ? c[0].l : c[0].h, best = rising ? c[0].h : c[0].l, af = step;
  value.push(null); up.push(rising);
  for (let i = 1; i < c.length; i++) {
    sar += af * (best - sar);
    const a = c[i - 1], b = c[Math.max(0, i - 2)];
    sar = rising ? Math.min(sar, a.l, b.l) : Math.max(sar, a.h, b.h);
    if (rising ? c[i].l < sar : c[i].h > sar) { rising = !rising; sar = best; best = rising ? c[i].h : c[i].l; af = step; }
    else if (rising ? c[i].h > best : c[i].l < best) { best = rising ? c[i].h : c[i].l; af = Math.min(max, af + step); }
    value.push(sar); up.push(rising);
  }
  return { value, up };
}
interface Day { h: number; l: number; c: number }
/** For every bar: high, low and close of the UTC day before it. */
function dayBefore(c: readonly Candle[]): (Day | null)[] {
  let day = NaN, now: Day | null = null, last: Day | null = null, first = true;
  return c.map(b => {
    const d = Math.floor(b.t / 86_400);
    // The oldest loaded day may be cut off, so its high and low are not used.
    if (d !== day) { last = first ? null : now; if (!Number.isNaN(day)) first = false; day = d; now = { h: b.h, l: b.l, c: b.c }; }
    else { now!.h = Math.max(now!.h, b.h); now!.l = Math.min(now!.l, b.l); now!.c = b.c; }
    return last;
  });
}
export function previousDay(c: readonly Candle[]): { high: Series; low: Series } { const d = dayBefore(c); return { high: d.map(x => x?.h ?? null), low: d.map(x => x?.l ?? null) }; }
/** Classic pivot levels: P, R1, S1, R2, S2. */
export function pivots(c: readonly Candle[]): Series[] {
  const d = dayBefore(c), at = (f: (x: Day, p: number) => number): Series => d.map(x => (x ? f(x, (x.h + x.l + x.c) / 3) : null));
  return [at((_, p) => p), at((x, p) => 2 * p - x.l), at((x, p) => 2 * p - x.h), at((x, p) => p + x.h - x.l), at((x, p) => p - x.h + x.l)];
}
export function adx(c: readonly Candle[], n: number): { adx: Series; plus: Series; minus: Series } {
  const out = { adx: [] as Series, plus: [] as Series, minus: [] as Series };
  let tr = 0, p = 0, m = 0, sum = 0, seen = 0, avg: number | null = null;
  c.forEach((b, i) => {
    if (!i) { out.adx.push(null); out.plus.push(null); out.minus.push(null); return; }
    const a = c[i - 1], up = b.h - a.h, dn = a.l - b.l, t = Math.max(b.h - b.l, Math.abs(b.h - a.c), Math.abs(b.l - a.c)), pd = up > dn && up > 0 ? up : 0, md = dn > up && dn > 0 ? dn : 0;
    if (i <= n) { tr += t; p += pd; m += md; } else { tr += t - tr / n; p += pd - p / n; m += md - m / n; }
    if (i < n) { out.adx.push(null); out.plus.push(null); out.minus.push(null); return; }
    const plus = tr ? (100 * p) / tr : 0, minus = tr ? (100 * m) / tr : 0, dx = plus + minus ? (100 * Math.abs(plus - minus)) / (plus + minus) : 0;
    out.plus.push(plus); out.minus.push(minus);
    if (avg === null) { sum += dx; if (++seen === n) avg = sum / n; } else avg = (avg * (n - 1) + dx) / n;
    out.adx.push(avg);
  });
  return out;
}
export function cci(c: readonly Candle[], n: number): Series {
  const tp = c.map(b => (b.h + b.l + b.c) / 3), mid = sma(tp, n);
  return mid.map((m, i) => { if (m === null) return null; let d = 0; for (let j = i - n + 1; j <= i; j++) d += Math.abs(tp[j] - m); d /= n; return d ? (tp[i] - m) / (0.015 * d) : 0; });
}
export const williams = (c: readonly Candle[], n: number): Series => stochastic(c, n, 1, 1).k.map(v => (v === null ? null : v - 100));
/** On-balance volume: volume added on up bars, taken off on down bars. */
export function obv(c: readonly Candle[]): Series { let t = 0; return c.map((b, i) => (t += i ? Math.sign(b.c - c[i - 1].c) * b.v : 0)); }
export function mfi(c: readonly Candle[], n: number): Series {
  const tp = c.map(b => (b.h + b.l + b.c) / 3);
  return c.map((_, i) => { if (i < n) return null; let up = 0, dn = 0; for (let j = i - n + 1; j <= i; j++) { const f = tp[j] * c[j].v; if (tp[j] > tp[j - 1]) up += f; else if (tp[j] < tp[j - 1]) dn += f; } return up + dn ? (100 * up) / (up + dn) : null; });
}
export const roc = (values: readonly number[], n: number): Series => values.map((v, i) => (i < n ? null : (v / values[i - n] - 1) * 100));

export interface Profile { rows: { lo: number; hi: number; v: number }[]; max: number; /** Row with the most volume. */ poc: number; /** Rows that hold 70% of the volume around it. */ area: [number, number] }
/** Volume at each price of the given bars. Each bar's volume is spread evenly from its low to its high. */
export function volumeProfile(c: readonly Candle[], count: number): Profile | null {
  let lo = Infinity, hi = -Infinity, total = 0; for (const b of c) { lo = Math.min(lo, b.l); hi = Math.max(hi, b.h); total += b.v; }
  if (!(hi > lo) || !total) return null;
  const size = (hi - lo) / count, v = new Array<number>(count).fill(0);
  for (const b of c) { const a = Math.min(count - 1, Math.floor((b.l - lo) / size)), z = Math.min(count - 1, Math.floor((b.h - lo) / size)), each = b.v / (z - a + 1); for (let i = a; i <= z; i++) v[i] += each; }
  const max = Math.max(...v), poc = v.indexOf(max); let a = poc, z = poc, sum = max;
  while (sum < total * 0.7 && (a > 0 || z < count - 1)) { const down = a > 0 ? v[a - 1] : -1, up = z < count - 1 ? v[z + 1] : -1; if (up >= down) sum += v[++z]; else sum += v[--a]; }
  return { rows: v.map((x, i) => ({ lo: lo + i * size, hi: lo + (i + 1) * size, v: x })), max, poc, area: [a, z] };
}

/** Usual hours of the three big trading sessions, in UTC. Approximate: summer time moves them by an hour. */
export const SESSIONS = [["Tokyo", 0, 9], ["London", 8, 17], ["New York", 13, 22]] as const;

export interface IndicatorSpec {
  kind: IndicatorKind; label: string; about: string; pane: "price" | "own";
  params: { label: string; value: number; min: number; max: number; step?: number }[];
  color: string;
}

export const INDICATORS: readonly IndicatorSpec[] = [
  { kind: "ema", label: "EMA", about: "Moving average that reacts faster", pane: "price", params: [{ label: "Length", value: 21, min: 1, max: 500 }], color: "#c8c8c8" },
  { kind: "sma", label: "SMA", about: "Simple moving average", pane: "price", params: [{ label: "Length", value: 50, min: 1, max: 500 }], color: "#ffffff" },
  { kind: "wma", label: "WMA", about: "Average where the newest bars count most", pane: "price", params: [{ label: "Length", value: 20, min: 1, max: 500 }], color: "#ffd166" },
  { kind: "hma", label: "Hull average", about: "Smooth average with little delay", pane: "price", params: [{ label: "Length", value: 21, min: 2, max: 300 }], color: "#4fd8e8" },
  { kind: "bb", label: "Bollinger Bands", about: "Average with volatility bands", pane: "price", params: [{ label: "Length", value: 20, min: 2, max: 200 }, { label: "Width", value: 2, min: 0.5, max: 5, step: 0.5 }], color: "#acacac" },
  { kind: "keltner", label: "Keltner Channel", about: "Average with bands from the bar size", pane: "price", params: [{ label: "Length", value: 20, min: 2, max: 200 }, { label: "Width", value: 2, min: 0.5, max: 6, step: 0.5 }], color: "#ff9f40" },
  { kind: "donchian", label: "Donchian Channel", about: "Highest high and lowest low, for breakouts", pane: "price", params: [{ label: "Length", value: 20, min: 2, max: 300 }], color: "#5ab0ff" },
  { kind: "vwap", label: "VWAP", about: "Average price by volume, per UTC day", pane: "price", params: [], color: "#e0e0e0" },
  { kind: "supertrend", label: "Supertrend", about: "Trend line that flips sides", pane: "price", params: [{ label: "ATR length", value: 10, min: 2, max: 100 }, { label: "Factor", value: 3, min: 0.5, max: 10, step: 0.5 }], color: "#f1f1f1" },
  { kind: "ichimoku", label: "Ichimoku Cloud", about: "Trend, support and resistance cloud", pane: "price", params: [{ label: "Conversion", value: 9, min: 2, max: 100 }, { label: "Base", value: 26, min: 2, max: 200 }, { label: "Span B", value: 52, min: 2, max: 300 }], color: "#ffffff" },
  { kind: "psar", label: "Parabolic SAR", about: "Dots that trail the trend", pane: "price", params: [{ label: "Step", value: 0.02, min: 0.01, max: 0.2, step: 0.01 }, { label: "Most", value: 0.2, min: 0.1, max: 1, step: 0.1 }], color: "#c4a8ff" },
  { kind: "prevday", label: "Yesterday's high and low", about: "Levels many traders watch", pane: "price", params: [], color: "#ffd166" },
  { kind: "pivots", label: "Pivot points", about: "Support and resistance from yesterday", pane: "price", params: [], color: "#c4a8ff" },
  { kind: "sessions", label: "Trading sessions", about: "Shades Tokyo, London and New York hours", pane: "price", params: [], color: "#5ab0ff" },
  { kind: "profile", label: "Volume profile", about: "How much traded at each price on screen", pane: "price", params: [{ label: "Rows", value: 48, min: 12, max: 120 }], color: "#5ab0ff" },
  { kind: "volume", label: "Volume", about: "How much traded in each bar", pane: "price", params: [], color: "#999999" },
  { kind: "rsi", label: "RSI", about: "Momentum from 0 to 100", pane: "own", params: [{ label: "Length", value: 14, min: 2, max: 100 }], color: "#ffffff" },
  { kind: "macd", label: "MACD", about: "Momentum from two averages", pane: "own", params: [{ label: "Fast", value: 12, min: 2, max: 100 }, { label: "Slow", value: 26, min: 3, max: 200 }, { label: "Signal", value: 9, min: 2, max: 50 }], color: "#c8c8c8" },
  { kind: "stoch", label: "Stochastic", about: "Close within the recent range", pane: "own", params: [{ label: "%K", value: 14, min: 2, max: 100 }, { label: "Smooth", value: 3, min: 1, max: 20 }, { label: "%D", value: 3, min: 1, max: 20 }], color: "#ffffff" },
  { kind: "atr", label: "ATR", about: "Average size of a bar", pane: "own", params: [{ label: "Length", value: 14, min: 2, max: 100 }], color: "#f1f1f1" },
  { kind: "adx", label: "ADX", about: "How strong the trend is", pane: "own", params: [{ label: "Length", value: 14, min: 2, max: 100 }], color: "#ffd166" },
  { kind: "cci", label: "CCI", about: "Distance from the average price", pane: "own", params: [{ label: "Length", value: 20, min: 2, max: 200 }], color: "#4fd8e8" },
  { kind: "willr", label: "Williams %R", about: "Close within the recent range, upside down", pane: "own", params: [{ label: "Length", value: 14, min: 2, max: 100 }], color: "#c4a8ff" },
  { kind: "obv", label: "OBV", about: "Volume added up by direction", pane: "own", params: [], color: "#8fe8c2" },
  { kind: "mfi", label: "Money Flow", about: "RSI that also counts volume", pane: "own", params: [{ label: "Length", value: 14, min: 2, max: 100 }], color: "#ff9f40" },
  { kind: "roc", label: "Rate of change", about: "Percent move over the last bars", pane: "own", params: [{ label: "Length", value: 12, min: 1, max: 200 }], color: "#5ab0ff" },
];

export const indicatorSpec = (kind: IndicatorKind) => INDICATORS.find(i => i.kind === kind)!;

export function indicatorTitle(cfg: IndicatorConfig): string {
  const spec = indicatorSpec(cfg.kind);
  return cfg.params.length ? `${spec.label} ${cfg.params.join(" ")}` : spec.label;
}

/** Reads saved indicator settings and drops anything that is not a known indicator with valid numbers. */
export function cleanIndicators(raw: unknown): IndicatorConfig[] | null {
  if (!Array.isArray(raw)) return null;
  const out: IndicatorConfig[] = [];
  for (const r of raw.slice(0, 12) as Partial<IndicatorConfig>[]) {
    const spec = INDICATORS.find(i => i.kind === r?.kind);
    if (!spec || typeof r.id !== "string" || !Array.isArray(r.params)) continue;
    const params = spec.params.map((p, i) => { const v = Number(r.params![i]); return Number.isFinite(v) && v >= p.min && v <= p.max ? v : p.value; });
    out.push({ id: r.id, kind: spec.kind, params, color: typeof r.color === "string" && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : spec.color });
  }
  return out;
}

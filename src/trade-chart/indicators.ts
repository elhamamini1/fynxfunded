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

export interface IndicatorSpec {
  kind: IndicatorKind; label: string; about: string; pane: "price" | "own";
  params: { label: string; value: number; min: number; max: number; step?: number }[];
  color: string;
}

export const INDICATORS: readonly IndicatorSpec[] = [
  { kind: "ema", label: "EMA", about: "Moving average that reacts faster", pane: "price", params: [{ label: "Length", value: 21, min: 1, max: 500 }], color: "#4c8dff" },
  { kind: "sma", label: "SMA", about: "Simple moving average", pane: "price", params: [{ label: "Length", value: 50, min: 1, max: 500 }], color: "#f5b942" },
  { kind: "bb", label: "Bollinger Bands", about: "Average with volatility bands", pane: "price", params: [{ label: "Length", value: 20, min: 2, max: 200 }, { label: "Width", value: 2, min: 0.5, max: 5, step: 0.5 }], color: "#7c9cff" },
  { kind: "vwap", label: "VWAP", about: "Average price by volume, per UTC day", pane: "price", params: [], color: "#e06cc4" },
  { kind: "supertrend", label: "Supertrend", about: "Trend line that flips sides", pane: "price", params: [{ label: "ATR length", value: 10, min: 2, max: 100 }, { label: "Factor", value: 3, min: 0.5, max: 10, step: 0.5 }], color: "#2fc08b" },
  { kind: "ichimoku", label: "Ichimoku Cloud", about: "Trend, support and resistance cloud", pane: "price", params: [{ label: "Conversion", value: 9, min: 2, max: 100 }, { label: "Base", value: 26, min: 2, max: 200 }, { label: "Span B", value: 52, min: 2, max: 300 }], color: "#5cc8d7" },
  { kind: "volume", label: "Volume", about: "How much traded in each bar", pane: "price", params: [], color: "#8794a8" },
  { kind: "rsi", label: "RSI", about: "Momentum from 0 to 100", pane: "own", params: [{ label: "Length", value: 14, min: 2, max: 100 }], color: "#a98bff" },
  { kind: "macd", label: "MACD", about: "Momentum from two averages", pane: "own", params: [{ label: "Fast", value: 12, min: 2, max: 100 }, { label: "Slow", value: 26, min: 3, max: 200 }, { label: "Signal", value: 9, min: 2, max: 50 }], color: "#4c8dff" },
  { kind: "stoch", label: "Stochastic", about: "Close within the recent range", pane: "own", params: [{ label: "%K", value: 14, min: 2, max: 100 }, { label: "Smooth", value: 3, min: 1, max: 20 }, { label: "%D", value: 3, min: 1, max: 20 }], color: "#5cc8d7" },
  { kind: "atr", label: "ATR", about: "Average size of a bar", pane: "own", params: [{ label: "Length", value: 14, min: 2, max: 100 }], color: "#f08a5d" },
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

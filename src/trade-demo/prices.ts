import { loadMids, loadPools, loadRates, type FeedDeps } from "@/trade-chart/feeds";
import { FOREX_MARKETS, isCross, KRAKEN_FX, USD_LEGS } from "@/trade-chart/markets";
import type { Market } from "@/trade-chart/types";

/**
 * Middle prices for every market the demo needs, refreshed every few seconds
 * from the same source as each market's chart, so a stop never triggers
 * because two sources disagree.
 */
export type PriceBook = Map<string, { price: number; time: number }>;

const EVERY = { mids: 5_000, rates: 10_000, pools: 25_000 } as const;
export class DemoPrices {
  readonly book: PriceBook = new Map();
  private timers: ReturnType<typeof setInterval>[] = [];
  private midsAt = 0; private ratesAt = 0;
  private mids: Record<string, number> = {}; private legs: Record<string, number> = {};
  private stopped = false;
  /** Set when a source fails, cleared when it answers again. */
  failing = new Set<string>();
  constructor(private wanted: () => readonly Market[], private onPrices: () => void, private deps: FeedDeps = {}) {}

  start() {
    const every = (ms: number, name: string, job: () => Promise<void>) => {
      const run = () => { if (typeof document !== "undefined" && document.visibilityState !== "visible") return; job().then(() => this.failing.delete(name), () => this.failing.add(name)).finally(() => { if (!this.stopped) this.onPrices(); }); };
      run(); this.timers.push(setInterval(run, ms));
    };
    every(EVERY.mids, "contracts", () => this.readMids()); every(EVERY.rates, "currencies", () => this.readRates()); every(EVERY.pools, "tokens", () => this.readPools());
  }
  stop() { this.stopped = true; this.timers.forEach(clearInterval); this.timers = []; }
  /** Asks every source once now (after coming back to the page, or when a new market is opened). */
  async refresh() { await Promise.allSettled([this.readMids(), this.readRates(), this.readPools()]); if (!this.stopped) this.onPrices(); }

  private now() { return (this.deps.now ?? Date.now)(); }
  private put(id: string, price: number | null | undefined, time = this.now()) {
    if (!price || !(price > 0) || !Number.isFinite(price)) return;
    if (!Number.isFinite(time) || time > this.now() + 1000 || time < (this.book.get(id)?.time ?? 0)) return;
    this.book.set(id, { price, time });
  }
  private async readMids() {
    const requested = this.now(), mids = await loadMids(this.deps);
    if (requested < this.midsAt) return;
    this.mids = mids; this.midsAt = requested;
    for (const m of this.wanted()) if (m.provider === "hyperliquid") this.put(m.id, this.mids[m.code], requested);
    this.crosses();
  }
  private async readRates() {
    const r = await loadRates(this.deps), usd: Record<string, number> = { USD: 1 };
    for (const [ccy, leg] of Object.entries(USD_LEGS)) { const p = r.pairs[leg.code]; if (leg.provider === "kraken" && p) { const mid = (p[0] + p[1]) / 2; usd[ccy] = leg.inverse ? 1 / mid : mid; } }
    if (r.time < this.ratesAt || r.time > this.now() + 1000) return;
    this.legs = usd; this.ratesAt = r.time;
    for (const m of FOREX_MARKETS) {
      const p = r.pairs[m.code];
      if (KRAKEN_FX.has(m.code)) this.put(m.id, p ? (p[0] + p[1]) / 2 : null, r.time);
    }
    this.crosses();
  }
  /** Pairs worked out from two dollar prices, like their charts. */
  private crosses() {
    const yen = this.mids[USD_LEGS.JPY.code], usd = { ...this.legs, ...(yen ? { JPY: 1 / yen } : {}) };
    // A fresh yen quote cannot make an old pound or euro quote current.
    const at = (ccy: string) => ccy === "USD" ? Infinity : ccy === "JPY" ? this.midsAt : this.ratesAt;
    for (const m of FOREX_MARKETS) if (isCross(m.code)) {
      const base = m.code.slice(0, 3), quote = m.code.slice(3);
      const a = usd[base] ?? (base === "USD" ? 1 : 0), b = usd[quote] ?? (quote === "USD" ? 1 : 0);
      if (a && b) this.put(m.id, a / b, Math.min(at(base), at(quote)));
    }
  }
  private async readPools() {
    const list = this.wanted().filter(m => m.provider === "gecko"); if (!list.length) return;
    for (const [id, p] of Object.entries(await loadPools(list, this.deps))) this.put(id, p);
  }
}

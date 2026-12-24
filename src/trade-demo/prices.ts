import { loadMids, loadPools, loadRates, rateOf, type FeedDeps } from "@/trade-chart/feeds";
import { FOREX_MARKETS, isCross, KRAKEN_FX, USD_LEGS } from "@/trade-chart/markets";
import type { Market } from "@/trade-chart/types";

/**
 * Middle prices for every market the demo needs, refreshed every few seconds
 * from the same source as each market's chart, so a stop never triggers
 * because two sources disagree.
 */
export type PriceBook = Map<string, { price: number; time: number }>;

const EVERY = { mids: 5_000, rates: 10_000, pools: 25_000 } as const;
/** While the chart sends live prices for a market, slower polled prices are ignored for this long. */
const CHART_WINS_MS = 20_000;

export class DemoPrices {
  readonly book: PriceBook = new Map();
  private timers: ReturnType<typeof setInterval>[] = [];
  private chartAt = new Map<string, number>();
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

  /** The live chart's own price for a market. */
  fromChart(id: string, price: number) { const now = this.now(); if (!(price > 0)) return; this.chartAt.set(id, now); this.book.set(id, { price, time: now }); this.onPrices(); }

  private now() { return (this.deps.now ?? Date.now)(); }
  private put(id: string, price: number | null | undefined) {
    if (!price || !(price > 0) || !Number.isFinite(price)) return;
    const now = this.now(); if (now - (this.chartAt.get(id) ?? -Infinity) < CHART_WINS_MS) return;
    this.book.set(id, { price, time: now });
  }
  private async readMids() {
    this.mids = await loadMids(this.deps);
    for (const m of this.wanted()) if (m.provider === "hyperliquid") this.put(m.id, this.mids[m.code]);
    this.crosses();
  }
  private async readRates() {
    const r = await loadRates(this.deps), usd: Record<string, number> = { USD: 1 };
    for (const [ccy, leg] of Object.entries(USD_LEGS)) { const p = r.pairs[leg.code]; if (leg.provider === "kraken" && p) { const mid = (p[0] + p[1]) / 2; usd[ccy] = leg.inverse ? 1 / mid : mid; } }
    this.legs = usd;
    for (const m of FOREX_MARKETS) {
      const p = r.pairs[m.code];
      if (KRAKEN_FX.has(m.code)) this.put(m.id, p ? (p[0] + p[1]) / 2 : null); else if (!isCross(m.code)) this.put(m.id, rateOf(m.code, r));
    }
    for (const m of this.wanted()) if (m.provider === "coinbase") this.put(m.id, r.usd[m.code.split("-")[0]]);
    this.crosses();
  }
  /** Pairs worked out from two dollar prices, like their charts. */
  private crosses() {
    const yen = this.mids[USD_LEGS.JPY.code], usd = { ...this.legs, ...(yen ? { JPY: 1 / yen } : {}) };
    for (const m of FOREX_MARKETS) if (isCross(m.code)) { const a = usd[m.code.slice(0, 3)] ?? (m.code.startsWith("USD") ? 1 : 0), b = usd[m.code.slice(3)] ?? (m.code.endsWith("USD") ? 1 : 0); if (a && b) this.put(m.id, a / b); }
  }
  private async readPools() {
    const list = this.wanted().filter(m => m.provider === "gecko"); if (!list.length) return;
    for (const [id, p] of Object.entries(await loadPools(list, this.deps))) this.put(id, p);
  }
}

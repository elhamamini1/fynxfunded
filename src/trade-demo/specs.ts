import { FOREX_HOURS } from "@/engine/hours";
import type { InstrumentSpec, Quote, RuleSet } from "@/engine/types";
import { CONTRACT_SIZE, findPair } from "@/trade-access/instruments";
import { priceDigits } from "@/trade-chart/bars";
import { challengeConfigs } from "@/lib/challengeConfig";
import { CONSISTENCY_LIMIT_PERCENT, DAILY_RESET_UTC_HOUR, getRulePlan, PROGRAMS, type ProgramId } from "@/lib/ruleCalculator";
import type { Market, MarketGroup } from "@/trade-chart/types";

/**
 * Demo account settings for every market the chart can show. The trading
 * itself (orders, margin, stops, loss limits) is the FYNX engine in
 * src/engine, the same code that runs funded accounts; only the prices come
 * from public sources. No real or simulated-for-payout money is involved.
 */

/** Demo leverage. FYNX Funded has not published its own leverage; these are common retail figures. */
export const DEMO_LEVERAGE: Record<MarketGroup, number> = { Forex: 100, Indices: 50, Commodities: 50, Stocks: 10, Crypto: 5, Tokens: 1 };
/** Demo spread as a share of the price (forex uses pips instead). */
const SPREAD: Record<Exclude<MarketGroup, "Forex">, number> = { Indices: 0.0002, Commodities: 0.0003, Stocks: 0.0004, Crypto: 0.0005, Tokens: 0.006 };
const FX_PIPS = { Majors: 1, Minors: 2, Exotics: 0 } as const;

/** The engine's name for a market. Its profit maths needs "base + quote currency"; every non-forex market is priced in dollars. */
export const symbolOf = (m: Pick<Market, "id">) => (m.id.startsWith("FX:") ? m.id.slice(3) : `${m.id}USD`);
export const marketIdOf = (symbol: string) => (findPair(symbol) ? `FX:${symbol}` : symbol.slice(0, -3));

/** What the demo account keeps about a market it has traded, so its contract never changes while a trade is open. */
export interface DemoMarket { market: Market; digits: number; contractSize: number }

export function demoMarket(market: Market, price: number): DemoMarket {
  const pair = market.id.startsWith("FX:") ? findPair(market.code) : undefined;
  if (pair) return { market, digits: pair.digits, contractSize: CONTRACT_SIZE };
  // One lot is one coin, share or ounce; cheap tokens trade in lots of 10, 100, 1,000… so that a lot is worth a dollar or more.
  return { market, digits: market.digits ?? priceDigits(price), contractSize: price >= 1 ? 1 : 10 ** Math.ceil(-Math.log10(price)) };
}

export function specOf(d: DemoMarket): InstrumentSpec {
  const symbol = symbolOf(d.market), tick = Number((10 ** -d.digits).toFixed(d.digits)), fx = d.market.group === "Forex" && d.market.id.startsWith("FX:");
  return {
    symbol, base: symbol.slice(0, -3), quote: symbol.slice(-3), digits: d.digits, tickSize: tick, pipSize: Number((tick * 10).toFixed(d.digits)), contractSize: d.contractSize,
    minLots: 0.01, lotStep: 0.01, maxLots: fx ? 50 : 1_000_000, leverage: fx ? DEMO_LEVERAGE.Forex : DEMO_LEVERAGE[d.market.group], commissionPerLotPerSide: 0, ...(fx ? { hours: FOREX_HOURS } : {}),
  };
}

export const roundTo = (v: number, digits: number) => Number(v.toFixed(digits));

/** Half of the demo spread in price, a whole number of ticks. */
export function halfSpread(d: DemoMarket, price: number): number {
  const tick = 10 ** -d.digits, pair = d.market.id.startsWith("FX:") ? findPair(d.market.code) : undefined;
  const pips = pair ? FX_PIPS[pair.group] : 0, full = pair ? (pips ? pips * pair.pipSize : price * 0.0004) : price * (d.market.group === "Forex" ? 0.0001 : SPREAD[d.market.group]);
  return Math.max(1, Math.round(full / 2 / tick)) * tick;
}

/** The demo's bid and ask around a public middle price. */
export function quoteOf(d: DemoMarket, mid: number, time: number): Quote {
  const half = halfSpread(d, mid), bid = roundTo(mid - half, d.digits);
  return { symbol: symbolOf(d.market), bid: Math.max(bid, 10 ** -d.digits), ask: roundTo(bid + 2 * half, d.digits), time };
}

/** A sensible first volume: about 5% of the balance in margin, rounded to one figure. */
export function startLots(spec: InstrumentSpec, price: number, usdPerQuote: number, balance: number): number {
  if (spec.contractSize === CONTRACT_SIZE && spec.hours) return Math.max(0.01, roundTo(balance / 100_000, 2));
  const raw = (balance * 0.05 * spec.leverage) / (price * usdPerQuote * spec.contractSize), step = 10 ** Math.floor(Math.log10(raw || 0.01));
  return Math.min(spec.maxLots, Math.max(0.01, roundTo(Math.floor(raw / step) * step, 2)));
}

/* ---- the account ---- */

export const DEMO_SIZES = challengeConfigs.map(c => c.accountSize);
export type DemoMode = "free" | "challenge";
/** How long the trader means to hold trades. It sets the first timeframe and the lessons, and unlocks nothing. */
export const STYLES = [
  { id: "short", name: "Short-term", about: "Minutes to an hour", timeframe: "5m" },
  { id: "day", name: "Day trading", about: "Opened and closed the same day", timeframe: "15m" },
  { id: "swing", name: "Swing", about: "Held for days or weeks", timeframe: "4H" },
] as const;
export type StyleId = (typeof STYLES)[number]["id"];
export const RISKS = [0.25, 0.5, 1, 2] as const;
export interface DemoPlan {
  size: number; mode: DemoMode;
  /** Challenge demos only. Older demos have neither and follow phase 1 of the 2-phase program. */
  program?: ProgramId; phase?: number;
  style?: StyleId; /** Percent of the balance the trader wants to risk on one trade. */ risk?: number;
}
export const programOf = (p: Pick<DemoPlan, "program">): ProgramId => p.program ?? "2-phase";
export const phaseOf = (p: Pick<DemoPlan, "phase">) => p.phase ?? 1;
export const phasesOf = (p: Pick<DemoPlan, "size" | "program">) => getRulePlan(p.size, programOf(p)).phases.length;
/** The same account with the next phase of its program, or null after the last one. */
export const nextPhase = (p: DemoPlan): DemoPlan | null => (p.mode === "challenge" && phaseOf(p) < phasesOf(p) ? { ...p, program: programOf(p), phase: phaseOf(p) + 1 } : null);

/** Free practice stops only at zero; the challenge demo uses the published limits of the chosen program and phase. */
export function demoRules({ size, mode, program, phase }: DemoPlan): RuleSet {
  const base = { startingBalance: size, resetHourUtc: DAILY_RESET_UTC_HOUR, stopOutPercent: 50 };
  if (mode === "free") return { ...base, dailyLossPercent: 100, maxLossPercent: 100, profitTargetPercent: null, minTradingDays: 0 };
  const p = getRulePlan(size, program ?? "2-phase");
  return { ...base, dailyLossPercent: p.dailyLossPercent, maxLossPercent: p.maxLossPercent, profitTargetPercent: p.phases[(phase ?? 1) - 1].targetPercent, minTradingDays: p.minDays, consistencyPercent: CONSISTENCY_LIMIT_PERCENT };
}
export const validPlan = (raw: unknown): raw is DemoPlan => {
  const p = raw as DemoPlan;
  return !!p && typeof p === "object" && DEMO_SIZES.includes(p.size) && ["free", "challenge"].includes(p.mode)
    && (p.program === undefined || PROGRAMS.includes(p.program)) && (p.phase === undefined || (Number.isInteger(p.phase) && p.phase >= 1 && p.phase <= phasesOf(p)))
    && (p.style === undefined || STYLES.some(s => s.id === p.style)) && (p.risk === undefined || (p.risk > 0 && p.risk <= 5));
};

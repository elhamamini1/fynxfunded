import type { InstrumentSpec, OrderType, Quote, Side } from "@/engine/types";
import { roundTo } from "./specs";

/** Arithmetic of the demo order ticket. Pure, so what the trader reads is what the tests check. */
export type StopUnit = "usd" | "price";
export interface TicketInput { type: OrderType; lots: number; price: number | null; stop: number | null; target: number | null; unit: StopUnit }

/** Dollars gained or lost when the price moves by one whole unit. */
export const valuePerPoint = (s: Pick<InstrumentSpec, "contractSize">, lots: number, usdPerQuote: number) => s.contractSize * lots * usdPerQuote;

export function parseAmount(text: string): number | null { const n = Number(text.trim().replace(/[\s,$]/g, "")); return text.trim() && Number.isFinite(n) && n > 0 ? n : null; }

/** Entry, stop and target prices of an order on one side. Amounts in dollars become a price distance. */
export function orderPrices(side: Side, t: TicketInput, s: InstrumentSpec, q: Quote, usdPerQuote: number): { entry: number; stopLoss?: number; takeProfit?: number } {
  const entry = t.type === "market" || t.price === null ? (side === "buy" ? q.ask : q.bid) : roundTo(t.price, s.digits), dir = side === "buy" ? 1 : -1, point = valuePerPoint(s, t.lots, usdPerQuote);
  const at = (amount: number | null, sign: number) => {
    if (amount === null) return undefined;
    if (t.unit === "price") return roundTo(amount, s.digits);
    const v = roundTo(entry + dir * sign * Math.max(amount / point, 10 ** -s.digits), s.digits); return v > 0 ? v : undefined;
  };
  const stopLoss = at(t.stop, -1), takeProfit = at(t.target, 1);
  return { entry, ...(stopLoss !== undefined ? { stopLoss } : {}), ...(takeProfit !== undefined ? { takeProfit } : {}) };
}

/** Dollars at a price for a trade opened at `entry`. */
export const resultAt = (side: Side, entry: number, price: number, s: InstrumentSpec, lots: number, usdPerQuote: number) => roundTo((price - entry) * (side === "buy" ? 1 : -1) * valuePerPoint(s, lots, usdPerQuote), 2);

/** Volume that loses `risk` dollars over `distance` in price, rounded down to the lot step. */
export function lotsForRisk(risk: number, distance: number, s: InstrumentSpec, usdPerQuote: number): number | null {
  if (!(risk > 0) || !(distance > 0)) return null;
  const lots = Math.floor((risk / (distance * s.contractSize * usdPerQuote)) * 100 + 1e-9) / 100;
  return lots < s.minLots ? null : Math.min(s.maxLots, lots);
}

/** Next volume up or down in even steps: 0.01, 0.02 … 0.10, 0.20 … 1, 2 … */
export function stepLots(lots: number, up: boolean, s: Pick<InstrumentSpec, "minLots" | "maxLots">): number {
  const scale = 10 ** Math.floor(Math.log10(up ? lots + 1e-9 : Math.max(lots - 1e-9, 0.01))), step = Math.max(0.01, scale);
  return Math.min(s.maxLots, Math.max(s.minLots, roundTo(up ? Math.floor(lots / step + 1e-6) * step + step : Math.ceil(lots / step - 1e-6) * step - step, 2)));
}

export interface HistoryFigures { trades: number; net: number; wins: number; losses: number; winRate: number | null; profitFactor: number | null; best: number; worst: number; average: number | null }
export function historyFigures(list: readonly { netProfit: number }[]): HistoryFigures {
  const wins = list.filter(d => d.netProfit > 0), losses = list.filter(d => d.netProfit < 0), sum = (l: readonly { netProfit: number }[]) => l.reduce((t, d) => t + d.netProfit, 0), won = sum(wins), lost = -sum(losses);
  return { trades: list.length, net: roundTo(sum(list), 2), wins: wins.length, losses: losses.length, winRate: wins.length + losses.length ? (wins.length / (wins.length + losses.length)) * 100 : null, profitFactor: lost > 0 ? won / lost : null, best: Math.max(0, ...wins.map(d => d.netProfit)), worst: Math.min(0, ...losses.map(d => d.netProfit)), average: list.length ? roundTo(sum(list) / list.length, 2) : null };
}

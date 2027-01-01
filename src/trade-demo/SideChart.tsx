import { useMemo } from "react";
import type { AccountState, Position } from "@/engine/types";
import FynxChart from "@/trade-chart/FynxChart";
import { marketFromId } from "@/trade-chart/markets";
import type { Market, PriceLine, TradeMark } from "@/trade-chart/types";
import { signed } from "./format";
import { symbolOf } from "./specs";
import type { PriceAlert } from "./storage";

/** Entry, stop, target, waiting orders and alerts of one market, as lines on its chart. */
export function accountLines(state: Pick<AccountState, "positions" | "orders"> | null, alerts: readonly PriceAlert[] | undefined, market: Market, profitOf: (p: Position) => number | null): PriceLine[] {
  const out: PriceLine[] = [], symbol = symbolOf(market);
  for (const p of state?.positions ?? []) {
    if (p.symbol !== symbol) continue;
    const pl = profitOf(p);
    out.push({ id: p.id, price: p.entryPrice, label: `${p.side === "buy" ? "Buy" : "Sell"} ${p.lots}${pl === null ? "" : `  ${signed(pl)}`}`, tone: "entry" });
    if (p.stopLoss !== undefined) out.push({ id: `${p.id}|sl`, price: p.stopLoss, label: p.trailingStop ? "Trailing stop" : "Stop", tone: "stop", drag: true });
    if (p.takeProfit !== undefined) out.push({ id: `${p.id}|tp`, price: p.takeProfit, label: "Target", tone: "target", drag: true });
  }
  for (const o of state?.orders ?? []) if (o.symbol === symbol) out.push({ id: `${o.id}|order`, price: o.price, label: `${o.side === "buy" ? "Buy" : "Sell"} ${o.type} ${o.lots}`, tone: "order", drag: true });
  for (const a of alerts ?? []) if (a.marketId === market.id) out.push({ id: `${a.id}|alert`, price: a.price, label: "Alert", tone: "order", drag: true });
  return out;
}
/** Arrows where trades of this market were opened and closed. */
export function tradeMarks(state: Pick<AccountState, "positions" | "history"> | null, market: Market): TradeMark[] {
  const symbol = symbolOf(market), out: TradeMark[] = [];
  for (const p of state?.positions ?? []) if (p.symbol === symbol) out.push({ id: p.id, t: p.openedAt / 1000, price: p.entryPrice, side: p.side });
  for (const d of (state?.history ?? []).slice(-120)) if (d.symbol === symbol) out.push({ id: `${d.id}-in`, t: d.openedAt / 1000, price: d.entryPrice, side: d.side }, { id: `${d.id}-out`, t: d.closedAt / 1000, price: d.exitPrice, side: d.side === "buy" ? "sell" : "buy", text: signed(d.netProfit) });
  return out;
}

/** How many charts are open beside each other on a computer, and which markets they show. */
export interface Split { count: 1 | 2 | 4; markets: [string, string, string] }
const KEY = "fynx-chart-split", FIRST: Split = { count: 1, markets: ["HL:xyz:GOLD", "FX:EURUSD", "HL:xyz:XYZ100"] };
export function readSplit(): Split {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); return { count: [1, 2, 4].includes(v?.count) ? v.count : 1, markets: FIRST.markets.map((m, i) => (marketFromId(v?.markets?.[i]) ? v.markets[i] : m)) as Split["markets"] }; } catch { return FIRST; }
}
export function saveSplit(s: Split) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } }

export default function SideChart({ id, slot, dark, state, alerts, profitOf, onMarket, onTrade, onLineMove }: {
  id: string; slot: number; dark: boolean; state: AccountState; alerts?: readonly PriceAlert[]; profitOf: (p: Position) => number | null;
  onMarket: (m: Market) => void; onTrade: (m: Market) => void; onLineMove: (id: string, price: number) => Promise<boolean>;
}) {
  const market = marketFromId(id)!;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the id decides whether this is another market
  const lines = useMemo(() => accountLines(state, alerts, market, profitOf), [state, alerts, id, profitOf]), marks = useMemo(() => tradeMarks(state, market), [state.positions, state.history, id]);
  return <FynxChart market={market} onMarket={onMarket} dark={dark} compact slot={slot} lines={lines} marks={marks} onLineMove={onLineMove}
    extra={<button type="button" onClick={() => onTrade(market)} className="ml-1 h-9 shrink-0 rounded-md border px-3 text-xs font-medium hover:bg-secondary">Trade</button>} />;
}

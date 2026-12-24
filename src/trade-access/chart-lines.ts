import type { PendingOrder, Position } from "@/engine/types";
import type { PriceLine } from "@/trade-chart/types";

/** The trader's own levels on one pair, drawn on the chart: entry, stop and target of open trades, and waiting orders. */
export function accountLines(symbol: string, positions: readonly Position[] = [], orders: readonly PendingOrder[] = []): PriceLine[] {
  const out: PriceLine[] = [];
  for (const p of positions) {
    if (p.symbol !== symbol) continue;
    const side = p.side === "buy" ? "Buy" : "Sell";
    out.push({ id: p.id, price: p.entryPrice, label: `${side} ${p.lots.toFixed(2)}`, tone: "entry" });
    if (p.stopLoss) out.push({ id: `${p.id}-sl`, price: p.stopLoss, label: "Stop loss", tone: "stop" });
    if (p.takeProfit) out.push({ id: `${p.id}-tp`, price: p.takeProfit, label: "Take profit", tone: "target" });
  }
  for (const o of orders) if (o.symbol === symbol) out.push({ id: o.id, price: o.price, label: `${o.side === "buy" ? "Buy" : "Sell"} ${o.type} ${o.lots.toFixed(2)}`, tone: "order" });
  return out;
}

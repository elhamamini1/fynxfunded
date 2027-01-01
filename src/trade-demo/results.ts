import type { Deal } from "@/engine/types";
import { demoRules, type DemoPlan } from "./specs";

/** What closed demo trades say about the trader. Pure, so the tests check the numbers people see. */
const cents = (n: number) => Math.round(n * 100) / 100;
/** The trading day restarts at 22:00 UTC, like on FYNX Funded. */
export const tradingDay = (t: number) => Math.floor((t + 2 * 3_600_000) / 86_400_000);

export function balanceLine(start: number, deals: readonly Pick<Deal, "netProfit" | "closedAt">[]): number[] {
  let b = start; return [start, ...[...deals].sort((a, z) => a.closedAt - z.closedAt).map(d => (b = cents(b + d.netProfit)))];
}
export function byMarket(deals: readonly Pick<Deal, "symbol" | "netProfit">[]): { symbol: string; trades: number; wins: number; net: number }[] {
  const map = new Map<string, { symbol: string; trades: number; wins: number; net: number }>();
  for (const d of deals) { const r = map.get(d.symbol) ?? { symbol: d.symbol, trades: 0, wins: 0, net: 0 }; r.trades++; if (d.netProfit > 0) r.wins++; r.net = cents(r.net + d.netProfit); map.set(d.symbol, r); }
  return [...map.values()].sort((a, b) => b.net - a.net);
}

export interface ReadyItem { label: string; ok: boolean; now: string; need: string }
/** The published rules of the chosen phase (phase 1 by default), held against closed trades. A guide for practice, never a result of a challenge. */
export function readiness(plan: DemoPlan, deals: readonly Pick<Deal, "netProfit" | "closedAt">[]): { items: ReadyItem[]; ready: boolean } {
  const rules = demoRules({ ...plan, mode: "challenge" }), pct = (n: number) => `${(Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, "")}%`;
  const line = balanceLine(plan.size, deals), profit = cents(line[line.length - 1] - plan.size), lowest = Math.max(0, plan.size - Math.min(...line)), days = new Map<number, number>();
  for (const d of deals) days.set(tradingDay(d.closedAt), cents((days.get(tradingDay(d.closedAt)) ?? 0) + d.netProfit));
  // Daily loss is measured from the balance at the start of each trading day.
  let balance = plan.size, worstDay = 0; for (const [, net] of [...days].sort((a, b) => a[0] - b[0])) { worstDay = Math.max(worstDay, (-net / balance) * 100); balance += net; }
  const best = Math.max(0, ...days.values()), share = profit > 0 ? (best / profit) * 100 : null, limit = rules.consistencyPercent ?? 100, target = rules.profitTargetPercent!;
  const items: ReadyItem[] = [
    { label: "Profit", ok: profit >= (plan.size * target) / 100, now: pct((profit / plan.size) * 100), need: `${target}% or more` },
    { label: "Worst day", ok: worstDay < rules.dailyLossPercent, now: pct(worstDay), need: `below ${rules.dailyLossPercent}% loss` },
    { label: "Deepest loss", ok: (lowest / plan.size) * 100 < rules.maxLossPercent, now: pct((lowest / plan.size) * 100), need: `below ${rules.maxLossPercent}%` },
    { label: "Trading days", ok: days.size >= rules.minTradingDays, now: String(days.size), need: `${rules.minTradingDays} or more` },
    { label: "Best day", ok: share !== null && share <= limit, now: share === null ? "no profit yet" : `${pct(share)} of profit`, need: `at most ${limit}%` },
  ];
  return { items, ready: deals.length > 0 && items.every(i => i.ok) };
}

/** A spreadsheet of closed trades. Text cells cannot start a formula. */
export function dealsCsv(deals: readonly Deal[], nameOf: (symbol: string) => string): string {
  const cell = (v: unknown) => { const s = typeof v === "number" ? String(v) : /^[=+\-@\t\r]/.test(String(v)) ? `'${v}` : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = deals.map(d => [nameOf(d.symbol), d.side, d.lots, new Date(d.openedAt).toISOString(), d.entryPrice, new Date(d.closedAt).toISOString(), d.exitPrice, d.netProfit, d.reason]);
  return [["Market", "Side", "Lots", "Opened", "Entry", "Closed", "Exit", "Net profit USD", "Closed by"], ...rows].map(r => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

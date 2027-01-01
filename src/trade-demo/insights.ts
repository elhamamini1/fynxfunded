import type { Deal } from "@/engine/types";
import type { Learning } from "./learning";
import { tradingDay } from "./results";

/** What closed trades say about the trader's habits. Pure, and silent when there are too few trades to say anything. */
type D = Pick<Deal, "id" | "symbol" | "side" | "netProfit" | "openedAt" | "closedAt" | "entryRisk" | "reason">;
const sum = (l: readonly D[]) => Math.round(l.reduce((t, d) => t + d.netProfit, 0) * 100) / 100, mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
export interface DayResult { /** UTC day number of the trading day. */ day: number; net: number; trades: number }

export function byDay(deals: readonly D[]): Map<number, DayResult> {
  const out = new Map<number, DayResult>();
  for (const d of deals) { const day = tradingDay(d.closedAt), r = out.get(day) ?? { day, net: 0, trades: 0 }; out.set(day, { day, net: Math.round((r.net + d.netProfit) * 100) / 100, trades: r.trades + 1 }); }
  return out;
}
/** Weeks of a month, Monday first; days outside the month are null. `month` counts months since year 0. */
export function monthGrid(month: number): (number | null)[][] {
  const y = Math.floor(month / 12), m = month % 12, first = Date.UTC(y, m, 1) / 86_400_000, count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), lead = (new Date(first * 86_400_000).getUTCDay() + 6) % 7, cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => first + i)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}
export const monthOf = (day: number) => { const d = new Date(day * 86_400_000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };

export interface Figures { expectancy: number | null; averageWin: number | null; averageLoss: number | null; averageR: number | null; holdWin: number | null; holdLoss: number | null; longestLosing: number }
export function figures(deals: readonly D[]): Figures {
  const wins = deals.filter(d => d.netProfit > 0), losses = deals.filter(d => d.netProfit < 0), rs = deals.flatMap(d => (d.entryRisk && d.entryRisk.amount > 0 ? [d.netProfit / d.entryRisk.amount] : [])), hold = (l: readonly D[]) => mean(l.map(d => d.closedAt - d.openedAt));
  let run = 0, longest = 0; for (const d of [...deals].sort((a, b) => a.closedAt - b.closedAt)) { run = d.netProfit < 0 ? run + 1 : 0; longest = Math.max(longest, run); }
  return { expectancy: mean(deals.map(d => d.netProfit)), averageWin: mean(wins.map(d => d.netProfit)), averageLoss: mean(losses.map(d => d.netProfit)), averageR: mean(rs), holdWin: hold(wins), holdLoss: hold(losses), longestLosing: longest };
}

const HOUR = 3_600_000;
export const duration = (ms: number) => (ms < 60_000 ? "under a minute" : ms < HOUR ? `${Math.round(ms / 60_000)} min` : ms < 48 * HOUR ? `${(ms / HOUR).toFixed(1)} h` : `${(ms / (24 * HOUR)).toFixed(1)} days`);
/** Plain sentences, strongest first. Each needs a fair number of trades behind it. */
export function takeaways(deals: readonly D[], notes: Learning["notes"], name: (symbol: string) => string, money: (n: number) => string): string[] {
  const out: string[] = []; if (deals.length < 5) return out;
  const f = figures(deals), groups = <K,>(key: (d: D) => K) => { const m = new Map<K, D[]>(); for (const d of deals) m.set(key(d), [...(m.get(key(d)) ?? []), d]); return [...m].filter(([, l]) => l.length >= 3).map(([k, l]) => ({ k, n: l.length, net: sum(l) })).sort((a, b) => a.net - b.net); };
  if (f.holdWin && f.holdLoss && f.holdLoss > f.holdWin * 1.5) out.push(`You hold losing trades for ${duration(f.holdLoss)} and winners for ${duration(f.holdWin)}. A stop set at the start would even that out.`);
  const bare = deals.filter(d => !d.entryRisk); if (bare.length >= 3 && bare.length / deals.length > 0.3) out.push(`${bare.length} of ${deals.length} trades had no stop when they opened. Together they ${sum(bare) < 0 ? "lost" : "made"} ${money(Math.abs(sum(bare)))}.`);
  const sides = groups(d => d.side); if (sides.length === 2 && sides[0].net < 0 && sides[1].net > 0) out.push(`Your ${sides[1].k === "buy" ? "buys" : "sells"} made ${money(sides[1].net)}. Your ${sides[0].k === "buy" ? "buys" : "sells"} lost ${money(Math.abs(sides[0].net))}.`);
  const markets = groups(d => d.symbol); if (markets.length > 1) { const a = markets[0], b = markets.at(-1)!; if (a.net < 0) out.push(`${name(a.k)} costs you the most: ${money(Math.abs(a.net))} lost over ${a.n} trades.`); if (b.net > 0) out.push(`${name(b.k)} is your best market: ${money(b.net)} over ${b.n} trades.`); }
  const ordered = [...deals].sort((a, b) => a.closedAt - b.closedAt), quick = ordered.filter((d, i) => i > 0 && ordered[i - 1].netProfit < 0 && d.openedAt >= ordered[i - 1].closedAt && d.openedAt - ordered[i - 1].closedAt < 10 * 60_000);
  if (quick.length >= 3 && sum(quick) < 0) out.push(`${quick.length} trades were opened within ten minutes of a loss. Together they lost ${money(Math.abs(sum(quick)))}.`);
  const tags = new Map<string, D[]>(); for (const d of deals) for (const t of notes[d.id]?.tags ?? []) tags.set(t, [...(tags.get(t) ?? []), d]);
  const worst = [...tags].filter(([, l]) => l.length >= 2).map(([t, l]) => ({ t, n: l.length, net: sum(l) })).sort((a, b) => a.net - b.net)[0]; if (worst && worst.net < 0) out.push(`Trades you marked “${worst.t}” lost ${money(Math.abs(worst.net))} over ${worst.n} trades.`);
  return out.slice(0, 5);
}
/** Three losses in a row inside an hour: time for a break. */
export function needsBreak(deals: readonly D[], now: number) { const last = [...deals].sort((a, b) => a.closedAt - b.closedAt).slice(-3); return last.length === 3 && last.every(d => d.netProfit < 0 && now - d.closedAt < HOUR); }

/** Numbers behind the first screen: what a demo position opened in the last 24 hours would be worth now. */
export interface BoardRow { id: string; symbol: string; name: string; price?: number; change?: number; line?: number[] }
export const BOARD: BoardRow[] = [["HL:BTC", "BTC/USD", "Bitcoin"], ["HL:ETH", "ETH/USD", "Ethereum"], ["HL:xyz:GOLD", "GOLD", "Gold"], ["HL:xyz:SP500", "US500", "S&P 500"], ["HL:xyz:XYZ100", "US100", "US Tech 100"], ["HL:xyz:NVDA", "NVDA", "Nvidia"], ["HL:xyz:TSLA", "TSLA", "Tesla"], ["HL:xyz:CL", "WTI", "WTI crude oil"]].map(([id, symbol, name]) => ({ id, symbol, name }));
export type Side = "buy" | "sell";
/** The board line is one closing price for every 30 minutes, ending at `time`. */
export const timeAt = (time: number, points: number, i: number) => time - (points - 1 - i) * 30 * 60_000;
export function whatIf(line: number[], i: number, side: Side, amount: number) {
  const entry = line[i], now = line[line.length - 1], move = (now / entry - 1) * 100 * (side === "buy" ? 1 : -1);
  return { entry, now, move, result: amount * move / 100 };
}
export function mergeBoard(markets: BoardRow[]) {
  const got = new Map(markets.filter(m => (m?.price ?? 0) > 0 && Number.isFinite(m.change) && Array.isArray(m.line) && m.line.length > 1).map(m => [m.id, m]));
  return { rows: BOARD.map(b => { const m = got.get(b.id); return m ? { ...b, price: m.price, change: m.change, line: m.line } : b; }), priced: got.size };
}
/** Joins half-hour prices into longer candles: [open, high, low, close]. Each opens where the one before closed. */
export function joined(line: readonly number[], size: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let i = 0; i + 1 < line.length; i += size) { const part = line.slice(i, i + size + 1); out.push([part[0], Math.max(...part), Math.min(...part), part[part.length - 1]]); }
  return out;
}

import { TF_SECONDS } from "./types";

/**
 * Live order book and trades of a Hyperliquid contract (stocks, indices,
 * commodities and crypto), straight from its public line. Other sources do not
 * publish a book, so those markets have none here. Display only.
 */
export interface Level { price: number; size: number; total: number }
export interface Book { bids: Level[]; asks: Level[]; time: number }
export interface Print { id: string; price: number; size: number; buy: boolean; time: number }
export interface BookHandlers { onBook: (b: Book) => void; onTrades: (t: Print[]) => void; onState: (live: boolean) => void }

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
export function readBook(d: any): Book | null {
  if (!Array.isArray(d?.levels) || d.levels.length < 2) return null;
  const side = (rows: any): Level[] => { let total = 0; return (Array.isArray(rows) ? rows : []).flatMap((r: any) => { const price = num(r?.px), size = num(r?.sz); if (!price || !size) return []; total += size; return [{ price, size, total }]; }); };
  const bids = side(d.levels[0]), asks = side(d.levels[1]);
  return bids.length && asks.length ? { bids, asks, time: Number(d.time) || 0 } : null;
}
export function readTrades(rows: any): Print[] {
  return (Array.isArray(rows) ? rows : []).flatMap((r: any, i: number) => { const price = num(r?.px), size = num(r?.sz); return price && size ? [{ id: `${r.tid ?? r.hash ?? ""}-${r.time}-${i}`, price, size, buy: r.side === "B", time: Number(r.time) || 0 }] : []; });
}
/** Dollars bought and sold at the market in the last `ms`. */
export function flow(list: readonly Print[], now: number, ms: number) { let buy = 0, sell = 0; for (const t of list) if (now - t.time <= ms) { if (t.buy) buy += t.price * t.size; else sell += t.price * t.size; } return { buy, sell, share: buy + sell ? buy / (buy + sell) : null }; }

export function subscribeBook(code: string, h: BookHandlers, Socket: typeof WebSocket | undefined = typeof WebSocket === "undefined" ? undefined : WebSocket): () => void {
  if (!Socket) { h.onState(false); return () => {}; }
  let ws: WebSocket | null = null, stopped = false, tries = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const open = () => {
    if (stopped) return;
    try { ws = new Socket("wss://api.hyperliquid.xyz/ws"); } catch { again(); return; }
    const s = ws;
    s.onopen = () => { for (const type of ["l2Book", "trades"]) s.send(JSON.stringify({ method: "subscribe", subscription: { type, coin: code } })); };
    s.onmessage = e => {
      if (stopped || ws !== s) return; let m: any; try { m = JSON.parse(e.data as string); } catch { return; }
      if (m?.channel === "l2Book" && m.data?.coin === code) { const b = readBook(m.data); if (b) { tries = 0; h.onState(true); h.onBook(b); } }
      else if (m?.channel === "trades") { const t = readTrades((m.data ?? []).filter((r: any) => r?.coin === code)); if (t.length) h.onTrades(t); }
    };
    s.onclose = () => { if (ws === s) { ws = null; h.onState(false); again(); } };
    s.onerror = () => { /* onclose follows */ };
  };
  const again = () => { if (!stopped) { clearTimeout(timer); timer = setTimeout(open, Math.min(30_000, 1000 * 2 ** ++tries)); } };
  const beat = setInterval(() => { if (ws?.readyState === 1) try { ws.send(JSON.stringify({ method: "ping" })); } catch { /* closing */ } }, TF_SECONDS["1m"] * 500);
  open();
  return () => { stopped = true; clearTimeout(timer); clearInterval(beat); const s = ws; ws = null; try { s?.close(); } catch { /* already closed */ } };
}

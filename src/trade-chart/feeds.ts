import { bar, bucketStart, compact, group, tidy } from "./bars";
import { coinbaseMarket, hyperliquidMarket, tokenMarket, USD_LEGS } from "./markets";
import { TF_SECONDS, type Candle, type Market, type Timeframe } from "./types";

/**
 * Public market data for the FYNX chart, read straight from each source by the
 * visitor's browser, nothing about the trader is sent. Two go through this site's
 * own cached price service (api/market.js):
 *
 * - Kraken: spot currency pairs (it refuses direct calls from web pages; live bars come over WebSocket)
 * - Coinbase exchange rates: today's price of the other currencies
 * - Hyperliquid: stocks, indices, commodities and crypto perpetual contracts
 * - Coinbase Exchange: spot crypto
 * - GeckoTerminal: tokens on decentralised exchanges
 * - Frankfurter: European Central Bank daily reference rates
 *
 * Display only. These prices never reach the trading engine, which fills orders
 * from its own licensed feed. The hosts are allowed in vercel.json (connect-src).
 */

export type FeedState = "connecting" | "live" | "polling" | "daily" | "retrying";
type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
export interface FeedDeps { fetcher?: Fetcher; Socket?: typeof WebSocket; now?: () => number }

const HL_INFO = "https://api.hyperliquid.xyz/info", HL_WS = "wss://api.hyperliquid.xyz/ws";
const PRICES = "/api/market", KRAKEN_WS = "wss://ws.kraken.com/v2";
const COINBASE = "https://api.exchange.coinbase.com", COINBASE_WS = "wss://ws-feed.exchange.coinbase.com";
const GECKO = "https://api.geckoterminal.com/api/v2", ECB = "https://api.frankfurter.dev/v1";

export class FeedError extends Error {}

async function json(url: string, deps: FeedDeps, init: RequestInit = {}): Promise<any> {
  const f = deps.fetcher ?? ((u: string, i?: RequestInit) => fetch(u, i));
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15_000);
  try {
    const r = await f(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: stop.signal, ...init });
    if (r.status === 429) throw new FeedError("The price source is busy. Wait a moment and try again.");
    if (r.status === 404) throw new FeedError("The price source does not list this market any more.");
    if (!r.ok) throw new FeedError("The price source did not answer. Try again.");
    return await r.json();
  } catch (e) {
    if (e instanceof FeedError) throw e;
    throw new FeedError("Prices could not load. Check your connection and try again.");
  } finally { clearTimeout(timer); }
}
const hl = (body: unknown, deps: FeedDeps) => json(HL_INFO, deps, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export interface Page { bars: Candle[]; /** false: the source has nothing older. */ more: boolean }

/** Bars a source offers itself, and the size they are combined into when it does not offer the timeframe. */
const CB_BASE: Record<Timeframe, number> = { "1m": 60, "5m": 300, "15m": 900, "30m": 900, "1H": 3600, "4H": 3600, "1D": 86_400, "1W": 86_400 };
const HL_TF: Record<Timeframe, string> = { "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1H": "1h", "4H": "4h", "1D": "1d", "1W": "1w" };
const GT_BASE: Record<Timeframe, [string, number, number]> = {
  "1m": ["minute", 1, 60], "5m": ["minute", 5, 300], "15m": ["minute", 15, 900], "30m": ["minute", 15, 900],
  "1H": ["hour", 1, 3600], "4H": ["hour", 4, 14_400], "1D": ["day", 1, 86_400], "1W": ["day", 1, 86_400],
};

/** One page of history ending before `before` (seconds), or the newest page. */
export async function loadBars(m: Market, tf: Timeframe, before: number | null = null, deps: FeedDeps = {}): Promise<Page> {
  const now = Math.floor((deps.now ?? Date.now)() / 1000), sec = TF_SECONDS[tf], end = before ?? now + sec;
  switch (m.provider) {
    case "hyperliquid": {
      const span = sec * 1500;
      const rows = await hl({ type: "candleSnapshot", req: { coin: m.code, interval: HL_TF[tf], startTime: (end - span) * 1000, endTime: end * 1000 - 1 } }, deps);
      const bars = tidy((Array.isArray(rows) ? rows : []).map((r: any) => bar(Number(r?.t) / 1000, r?.o, r?.h, r?.l, r?.c, r?.v))).filter(b => before === null || b.t < before);
      return { bars, more: bars.length > 1 };
    }
    case "kraken": {
      // Kraken keeps the newest 720 bars only.
      if (before !== null) return { bars: [], more: false };
      const d = await json(`${PRICES}?src=fx-bars&pair=${encodeURIComponent(m.code)}&interval=${sec / 60}`, deps);
      if (Array.isArray(d?.error) && d.error.length) throw new FeedError("The price source did not answer. Try again.");
      const key = Object.keys(d?.result ?? {}).find(k => k !== "last"), rows = key ? d.result[key] : [];
      return { bars: tidy((Array.isArray(rows) ? rows : []).map((r: any) => bar(r?.[0], r?.[1], r?.[2], r?.[3], r?.[4], r?.[6]))), more: false };
    }
    case "cross": {
      if (before !== null) return { bars: [], more: false };
      // Weeks start on different days at the two sources: build them from days.
      const step = tf === "1W" ? "1D" : tf;
      const leg = async (ccy: string): Promise<Candle[] | null> => {
        const l = USD_LEGS[ccy]; if (!l) return null; // the dollar itself
        const page = await loadBars({ ...m, provider: l.provider, code: l.code }, step, null, deps);
        return l.inverse ? page.bars.map(b => ({ t: b.t, o: 1 / b.o, h: 1 / b.l, l: 1 / b.h, c: 1 / b.c, v: 0 })) : page.bars;
      };
      const [a, b] = await Promise.all([leg(m.code.slice(0, 3)), leg(m.code.slice(3))]), bars = crossBars(a, b);
      return { bars: tf === "1W" ? group(bars, sec) : bars, more: false };
    }
    case "coinbase": {
      const base = CB_BASE[tf], pages = before === null ? 3 : 2;
      const parts = await Promise.all(Array.from({ length: pages }, (_, i) => {
        const to = Math.min(end, now) - i * 299 * base, from = to - 299 * base;
        return json(`${COINBASE}/products/${encodeURIComponent(m.code)}/candles?granularity=${base}&start=${new Date(from * 1000).toISOString()}&end=${new Date(to * 1000).toISOString()}`, deps);
      }));
      // Coinbase order: time, low, high, open, close, volume.
      const all = tidy(parts.flat().map((r: any) => bar(r?.[0], r?.[3], r?.[2], r?.[1], r?.[4], r?.[5])));
      return { bars: wholeGroups(all, base, sec, before), more: all.length > 1 };
    }
    case "gecko": {
      const [unit, size, base] = GT_BASE[tf], cut = m.code.indexOf(":"), net = m.code.slice(0, cut), pool = m.code.slice(cut + 1);
      const d = await json(`${GECKO}/networks/${encodeURIComponent(net)}/pools/${encodeURIComponent(pool)}/ohlcv/${unit}?aggregate=${size}&limit=1000${before === null ? "" : `&before_timestamp=${before}`}`, deps);
      const rows = d?.data?.attributes?.ohlcv_list, all = tidy((Array.isArray(rows) ? rows : []).map((r: any) => bar(r?.[0], r?.[1], r?.[2], r?.[3], r?.[4], r?.[5])));
      return { bars: wholeGroups(all, base, sec, before), more: all.length >= 900 };
    }
    case "ecb": {
      const base = m.code.slice(0, 3), quote = m.code.slice(3) === "CNH" ? "CNY" : m.code.slice(3), day = 86_400, year = 360 * day;
      const top = before === null ? now : before - day;
      const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
      const spans = before === null ? [0, 1, 2] : [0, 1];
      const parts = await Promise.all(spans.map(i => json(`${ECB}/${iso(top - (i + 1) * year)}..${iso(top - i * year)}?base=${base}&symbols=${quote}`, deps)));
      const all = tidy(parts.flatMap(d => Object.entries(d?.rates ?? {}).map(([date, r]: [string, any]) => { const p = r?.[quote]; return bar(Date.parse(`${date}T00:00:00Z`) / 1000, p, p, p, p, 0); }))).filter(b => before === null || b.t < before);
      return { bars: wholeGroups(all, day, sec, before), more: all.length > 1 };
    }
  }
}

/**
 * One currency priced in another from their dollar prices (null = the dollar itself). Open and close are exact;
 * the two highs rarely happen at the same moment, so each wick pairs one side's extreme with the other's average.
 */
export function crossBars(base: readonly Candle[] | null, quote: readonly Candle[] | null): Candle[] {
  if (!base) return tidy((quote ?? []).map(q => bar(q.t, 1 / q.o, 1 / q.l, 1 / q.h, 1 / q.c)));
  if (!quote) return tidy(base.map(b => ({ ...b, v: 0 })));
  const other = new Map(quote.map(q => [q.t, q]));
  return tidy(base.map(b => {
    const q = other.get(b.t); if (!q) return null;
    const o = b.o / q.o, c = b.c / q.c, mb = (b.o + b.c) / 2, mq = (q.o + q.c) / 2;
    return bar(b.t, o, Math.max(o, c, b.h / mq, mb / q.l), Math.min(o, c, b.l / mq, mb / q.h), c);
  }));
}

/** Combines base bars; the oldest combined bar is dropped when the page may start in the middle of it. */
function wholeGroups(list: Candle[], base: number, sec: number, before: number | null): Candle[] {
  const kept = before === null ? list : list.filter(b => b.t < before);
  if (base === sec) return kept;
  const out = group(kept, sec);
  return out.length > 1 && kept[0].t !== out[0].t ? out.slice(1) : out;
}

export interface LiveHandlers {
  /** Newest bars (already in the chart's timeframe): same time replaces, later time is added. */
  onBars: (bars: Candle[]) => void;
  /** One trade to fold into the newest bar. */
  onTrade: (t: { price: number; size: number; time: number }) => void;
  onState: (s: FeedState) => void;
}

/** Live prices for one market until the returned function is called. Reconnects by itself and refills any gap. */
export function subscribe(m: Market, tf: Timeframe, h: LiveHandlers, deps: FeedDeps = {}): () => void {
  const Socket = deps.Socket ?? (typeof WebSocket === "undefined" ? undefined : WebSocket), sec = TF_SECONDS[tf];
  let stopped = false, ws: WebSocket | null = null, tries = 0, lastMessage = 0, busy = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const now = () => (deps.now ?? Date.now)();

  const refill = async () => {
    if (stopped || busy) return;
    busy = true;
    try { const page = await loadBars(m, tf, null, deps); if (!stopped && page.bars.length) h.onBars(page.bars.slice(-300)); return true; }
    catch { return false; } finally { busy = false; }
  };

  if (m.provider === "ecb") {
    // History is one rate a day; the newest point follows today's live rate.
    h.onState("daily");
    const read = async () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const p = await loadRates(deps).then(r => rateOf(m.code, r)).catch(() => null);
      if (stopped || !p) return;
      const b = bar(bucketStart(now() / 1000, sec), p, p, p, p); if (b) { h.onBars([b]); h.onState("polling"); }
    };
    void read(); const t = setInterval(() => void read(), 20_000);
    return () => { stopped = true; clearInterval(t); };
  }
  if (m.provider === "gecko" || m.provider === "cross" || !Socket) {
    h.onState("polling");
    const t = setInterval(() => { if (typeof document === "undefined" || document.visibilityState === "visible") void refill(); }, m.provider === "gecko" ? 20_000 : 10_000);
    return () => { stopped = true; clearInterval(t); };
  }

  const url = m.provider === "hyperliquid" ? HL_WS : m.provider === "kraken" ? KRAKEN_WS : COINBASE_WS;
  const krakenPair = `${m.code.slice(0, 3)}/${m.code.slice(3)}`;
  const hello = () => m.provider === "hyperliquid" ? { method: "subscribe", subscription: { type: "candle", coin: m.code, interval: HL_TF[tf] } }
    : m.provider === "kraken" ? { method: "subscribe", params: { channel: "ohlc", symbol: [krakenPair], interval: sec / 60, snapshot: false } }
    : { type: "subscribe", product_ids: [m.code], channels: ["ticker", "heartbeat"] };

  const read = (d: any) => {
    if (m.provider === "hyperliquid") {
      if (d?.channel !== "candle") return;
      const bars = tidy((Array.isArray(d.data) ? d.data : [d.data]).filter((r: any) => r?.s === m.code && r?.i === HL_TF[tf]).map((r: any) => bar(Number(r.t) / 1000, r.o, r.h, r.l, r.c, r.v)));
      if (bars.length) h.onBars(bars);
    } else if (m.provider === "kraken") {
      if (d?.channel !== "ohlc" || !Array.isArray(d.data)) return;
      const bars = tidy(d.data.filter((r: any) => r?.symbol === krakenPair).map((r: any) => bar(Date.parse(r.interval_begin) / 1000, r.open, r.high, r.low, r.close, r.volume)));
      if (bars.length) h.onBars(bars);
    } else if (d?.type === "ticker" && d.product_id === m.code) {
      const price = Number(d.price), time = Date.parse(d.time) / 1000;
      if (price > 0 && Number.isFinite(time)) h.onTrade({ price, size: Number(d.last_size) || 0, time });
    }
  };

  const open = () => {
    if (stopped) return;
    h.onState(tries ? "retrying" : "connecting");
    let s: WebSocket;
    try { s = new Socket(url); } catch { again(); return; }
    ws = s; lastMessage = now();
    s.onopen = () => { if (ws !== s) return; s.send(JSON.stringify(hello())); if (tries) void refill(); };
    s.onmessage = e => {
      if (ws !== s || stopped) return;
      lastMessage = now();
      let d: any; try { d = JSON.parse(e.data as string); } catch { return; }
      // Quiet markets send no bars for a while: an accepted subscription already counts as live.
      const accepted = d?.channel === "subscriptionResponse" || (d?.method === "subscribe" && d.success === true) || d?.type === "subscriptions" || d?.channel === "candle" || d?.channel === "ohlc" || d?.type === "ticker";
      if (accepted) { tries = 0; h.onState("live"); }
      read(d);
    };
    s.onclose = () => { if (ws === s) { ws = null; again(); } };
    s.onerror = () => { /* onclose follows */ };
  };
  const again = () => {
    if (stopped) return;
    h.onState("retrying"); tries++;
    clearTimeout(retry); retry = setTimeout(open, Math.min(30_000, 1000 * 2 ** Math.min(tries, 5)));
  };
  const beat = setInterval(() => {
    if (!ws || ws.readyState !== 1) return;
    if (now() - lastMessage > 40_000) { const s = ws; ws = null; try { s.close(); } catch { /* already closed */ } again(); return; }
    if (m.provider !== "coinbase") try { ws.send(JSON.stringify({ method: "ping" })); } catch { /* closing */ }
  }, 15_000);
  // Phones freeze background tabs: fill the gap when the trader comes back.
  const back = () => { if (document.visibilityState === "visible") { void refill(); if (!ws) { clearTimeout(retry); tries = Math.max(tries, 1); open(); } } };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", back);
  open();
  return () => {
    stopped = true; clearInterval(beat); clearTimeout(retry);
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", back);
    const s = ws; ws = null; try { s?.close(); } catch { /* already closed */ }
  };
}

/* ---- prices right now ---- */

export interface Rates { time: number; /** Kraken bid and offer. */ pairs: Record<string, [number, number]>; /** Dollars for one unit of a currency or coin. */ usd: Record<string, number> }
export async function loadRates(deps: FeedDeps = {}): Promise<Rates> {
  const d = await json(`${PRICES}?src=fx`, deps);
  if (!d || typeof d.usd !== "object" || typeof d.pairs !== "object" || !Number.isFinite(d.time)) throw new FeedError("The price source did not answer. Try again.");
  return d;
}
/** A pair's price from the dollar rates; the offshore yuan uses the onshore rate, like its history. */
export function rateOf(symbol: string, r: Rates): number | null {
  const usd = (c: string) => (c === "USD" ? 1 : r.usd[c === "CNH" ? "CNY" : c]), a = usd(symbol.slice(0, 3)), b = usd(symbol.slice(3));
  return a > 0 && b > 0 ? a / b : null;
}
/** Middle prices of every Hyperliquid contract, by its own name. */
export async function loadMids(deps: FeedDeps = {}): Promise<Record<string, number>> {
  const parts = await Promise.allSettled([hl({ type: "allMids", dex: "xyz" }, deps), hl({ type: "allMids" }, deps)]), out: Record<string, number> = {};
  for (const p of parts) if (p.status === "fulfilled" && p.value && typeof p.value === "object") for (const [k, v] of Object.entries(p.value)) { const n = Number(v); if (n > 0) out[k] = n; }
  if (!Object.keys(out).length) throw new FeedError("The price source did not answer. Try again.");
  return out;
}
/** Dollar prices of on-chain pools, by market id. */
export async function loadPools(list: readonly Market[], deps: FeedDeps = {}): Promise<Record<string, number>> {
  const nets = new Map<string, string[]>(), out: Record<string, number> = {};
  for (const m of list) { const cut = m.code.indexOf(":"), n = m.code.slice(0, cut); nets.set(n, [...(nets.get(n) ?? []), m.code.slice(cut + 1)]); }
  await Promise.allSettled([...nets].map(async ([net, pools]) => {
    const d = await json(`${GECKO}/networks/${encodeURIComponent(net)}/pools/multi/${pools.slice(0, 30).map(encodeURIComponent).join(",")}`, deps);
    for (const p of Array.isArray(d?.data) ? d.data : []) { const n = Number(p?.attributes?.base_token_price_usd); if (n > 0) out[`DEX:${net}:${p.attributes.address}`] = n; }
  }));
  return out;
}

/* ---- live market lists ---- */

/** Stocks, indices, commodities and crypto contracts that exist right now, with price and 24-hour change. */
export async function loadHyperliquid(deps: FeedDeps = {}): Promise<Market[]> {
  const parts = await Promise.allSettled([hl({ type: "metaAndAssetCtxs", dex: "xyz" }, deps), hl({ type: "metaAndAssetCtxs" }, deps)]);
  const out: Market[] = [];
  for (const p of parts) {
    if (p.status !== "fulfilled" || !Array.isArray(p.value?.[0]?.universe)) continue;
    p.value[0].universe.forEach((u: any, i: number) => {
      if (typeof u?.name !== "string" || u.isDelisted || !/^(xyz:)?[A-Za-z0-9]{1,20}$/.test(u.name)) return;
      const x = p.value[1]?.[i], price = Number(x?.midPx ?? x?.markPx), prev = Number(x?.prevDayPx), volume = Number(x?.dayNtlVlm);
      out.push(hyperliquidMarket(u.name, { price: price > 0 ? price : undefined, prev: prev > 0 ? prev : undefined, volume: volume > 0 ? volume : undefined }));
    });
  }
  return out.sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
}

/** Every coin Coinbase trades against the dollar right now. */
export async function loadCoinbase(deps: FeedDeps = {}): Promise<Market[]> {
  const rows = await json(`${COINBASE}/products`, deps);
  return (Array.isArray(rows) ? rows : []).filter((p: any) => p?.quote_currency === "USD" && p.status === "online" && !p.trading_disabled && /^[A-Z0-9]{1,15}-USD$/.test(p.id))
    .map((p: any) => { const inc = String(p.quote_increment ?? ""), digits = /^0\.0*1$/.test(inc) ? inc.length - 2 : undefined; return coinbaseMarket(p.id, digits); });
}

/** Token pools on decentralised exchanges, by name, ticker or contract address. */
export async function searchTokens(query: string, deps: FeedDeps = {}): Promise<Market[]> {
  const q = query.trim();
  const d = await json(q ? `${GECKO}/search/pools?query=${encodeURIComponent(q.slice(0, 80))}` : `${GECKO}/networks/trending_pools`, deps);
  const out: Market[] = [];
  for (const p of Array.isArray(d?.data) ? d.data : []) {
    const a = p?.attributes, id = String(p?.id ?? ""), address = String(a?.address ?? "");
    if (!address || !id.endsWith(`_${address}`)) continue;
    const price = Number(a.base_token_price_usd), change = Number(a.price_change_percentage?.h24), liquidity = Number(a.reserve_in_usd), volume = Number(a.volume_usd?.h24);
    out.push(tokenMarket(id.slice(0, -(address.length + 1)), address, String(a.name ?? "Token").slice(0, 40), {
      price: price > 0 ? price : undefined, change: Number.isFinite(change) ? change : undefined, volume: volume > 0 ? volume : undefined,
    }));
    const m = out[out.length - 1];
    if (liquidity > 0) m.name = `${m.name} · $${compact(liquidity)} liquidity`;
  }
  return out;
}

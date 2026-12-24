/**
 * Public market prices for the FYNX chart and demo accounts, read by the FYNX
 * site itself. Needed because Kraken does not let web pages call it directly;
 * one cached answer also serves every visitor, and the price sources never see
 * the visitor. No key, no login, nothing stored, and only the fixed addresses
 * below can be reached.
 *
 *   /api/market?src=fx-bars&pair=EURUSD&interval=15   Kraken bars (its own reply)
 *   /api/market?src=fx                                currency and coin prices now
 *   /api/market?src=board                             a few headline markets with a 24-hour line
 */
export const PAIRS = ["EURUSD", "GBPUSD", "USDCHF", "USDCAD", "AUDUSD", "EURGBP", "EURCHF"];
export const INTERVALS = ["1", "5", "15", "30", "60", "240", "1440", "10080"];
export const BOARD = [
  ["CB:BTC-USD", "BTC/USD", "Bitcoin", "BTC"], ["CB:ETH-USD", "ETH/USD", "Ethereum", "ETH"], ["HL:xyz:GOLD", "GOLD", "Gold", "xyz:GOLD"], ["HL:xyz:SP500", "US500", "S&P 500", "xyz:SP500"],
  ["HL:xyz:XYZ100", "US100", "US Tech 100", "xyz:XYZ100"], ["HL:xyz:NVDA", "NVDA", "Nvidia", "xyz:NVDA"], ["HL:xyz:TSLA", "TSLA", "Tesla", "xyz:TSLA"], ["HL:xyz:CL", "WTI", "WTI crude oil", "xyz:CL"],
];
const KRAKEN = "https://api.kraken.com/0/public", HL = "https://api.hyperliquid.xyz/info";

async function read(url, init) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw Error(`source ${r.status}`);
  return r.json();
}
const ask = body => read(HL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };

export async function fxNow() {
  const [kraken, rates] = await Promise.allSettled([read(`${KRAKEN}/Ticker?pair=${PAIRS.join(",")}`), read("https://api.coinbase.com/v2/exchange-rates?currency=USD")]);
  const pairs = {}, usd = {};
  if (kraken.status === "fulfilled") for (const [key, v] of Object.entries(kraken.value?.result ?? {})) {
    // Kraken names some pairs ZEURZUSD: compare without its extra letters.
    const name = PAIRS.find(p => key === p || key === `Z${p.slice(0, 3)}Z${p.slice(3)}`), bid = num(v?.b?.[0]), offer = num(v?.a?.[0]);
    if (name && bid && offer && offer >= bid) pairs[name] = [bid, offer];
  }
  // One dollar buys this many units: turned into dollars for one unit.
  if (rates.status === "fulfilled") for (const [code, v] of Object.entries(rates.value?.data?.rates ?? {})) { const n = num(v); if (n) usd[code] = Number((1 / n).toPrecision(10)); }
  if (!Object.keys(pairs).length && !Object.keys(usd).length) throw Error("no source answered");
  return { time: Date.now(), pairs, usd };
}

export async function board() {
  const now = Date.now();
  const rows = await Promise.allSettled(BOARD.map(async ([id, symbol, name, coin]) => {
    const bars = await ask({ type: "candleSnapshot", req: { coin, interval: "30m", startTime: now - 24 * 3_600_000, endTime: now } });
    const line = (Array.isArray(bars) ? bars : []).map(b => num(b?.c)).filter(Boolean), open = num(bars?.[0]?.o), price = line[line.length - 1];
    if (!open || !price || line.length < 4) throw Error("no bars");
    return { id, symbol, name, price, change: (price / open - 1) * 100, line };
  }));
  const markets = rows.filter(r => r.status === "fulfilled").map(r => r.value);
  if (!markets.length) throw Error("no source answered");
  return { time: now, markets };
}

export default async function handler(req, res) {
  const q = new URL(req.url, "http://x").searchParams, src = q.get("src");
  const send = (status, body, cache) => { res.statusCode = status; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", cache); res.end(JSON.stringify(body)); };
  if (req.method !== "GET") return send(405, { error: "Only GET is supported." }, "no-store");
  try {
    if (src === "fx-bars") {
      const pair = q.get("pair"), interval = q.get("interval");
      if (!PAIRS.includes(pair) || !INTERVALS.includes(interval)) return send(400, { error: "Unknown pair or interval." }, "no-store");
      return send(200, await read(`${KRAKEN}/OHLC?pair=${pair}&interval=${interval}`), "public, max-age=5, s-maxage=15, stale-while-revalidate=30");
    }
    if (src === "fx") return send(200, await fxNow(), "public, max-age=2, s-maxage=8, stale-while-revalidate=20");
    if (src === "board") return send(200, await board(), "public, max-age=30, s-maxage=60, stale-while-revalidate=300");
    return send(400, { error: "Unknown source." }, "no-store");
  } catch { return send(502, { error: "The price source did not answer." }, "no-store"); }
}

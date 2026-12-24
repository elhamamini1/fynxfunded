import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyTrade, bar, bucketStart, formatPrice, group, mergeBars, priceDigits, tidy } from "@/trade-chart/bars";
import { cleanDrawings, hitDistance, indexToTime, loadDrawings, measureText, positionFigures, saveDrawings, timeToIndex } from "@/trade-chart/drawings";
import { loadBars, loadCoinbase, loadHyperliquid, searchTokens, subscribe } from "@/trade-chart/feeds";
import { bollinger, cleanIndicators, ema, heikinAshi, macd, rsi, sma, supertrend, vwap } from "@/trade-chart/indicators";
import { FOREX_MARKETS, hyperliquidMarket, marketFromId, rememberToken, searchMarkets, STARTER_MARKETS, tokenMarket } from "@/trade-chart/markets";
import { readPrefs, usableTimeframe } from "@/trade-chart/prefs";
import { TIMEFRAMES, type Candle, type Drawing } from "@/trade-chart/types";
import { accountLines } from "@/trade-access/chart-lines";

const c = (t: number, o: number, h: number, l: number, cl: number, v = 1): Candle => ({ t, o, h, l, c: cl, v });
const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response;

describe("bars", () => {
  it("drops broken bars and widens a high or low that misses the close", () => {
    expect(bar(60, "1", "3", "0.5", "2", "7")).toEqual(c(60, 1, 3, 0.5, 2, 7));
    expect(bar(60, 1, 1.5, 1, 2)).toMatchObject({ h: 2 });
    expect(bar(60, 1, 2, 0, 1)).toBeNull();
    expect(bar(60, null, 2, 1, 1)).toBeNull();
    expect(tidy([c(120, 1, 1, 1, 1), null, c(60, 1, 1, 1, 1), c(120, 2, 2, 2, 2)]).map(b => [b.t, b.c])).toEqual([[60, 1], [120, 2]]);
  });
  it("groups small bars into larger ones and starts weeks on Monday", () => {
    expect(group([c(0, 1, 2, 1, 2, 5), c(900, 2, 5, 2, 4, 5), c(1800, 4, 4, 3, 3, 1)], 1800)).toEqual([c(0, 1, 5, 1, 4, 10), c(1800, 4, 4, 3, 3, 1)]);
    expect(new Date(bucketStart(Date.parse("2026-12-24T10:00:00Z") / 1000, 604_800) * 1000).toISOString()).toBe("2026-12-21T00:00:00.000Z");
  });
  it("merges live bars over the end only", () => {
    const list = [c(0, 1, 1, 1, 1), c(60, 2, 2, 2, 2)];
    expect(mergeBars(list, [c(60, 2, 3, 2, 3), c(120, 3, 3, 3, 3)]).map(b => b.c)).toEqual([1, 3, 3]);
    expect(applyTrade(list, 60, { price: 5, size: 2, time: 90 })).toEqual(c(60, 2, 5, 2, 5, 3));
    expect(applyTrade(list, 60, { price: 5, time: 130 })).toMatchObject({ t: 120, o: 5 });
    expect(applyTrade(list, 60, { price: 5, time: 10 })).toBeNull();
  });
  it("shows a sensible number of decimals", () => {
    expect([47000, 190.5, 1.0676, 0.5, 0.00000195].map(priceDigits)).toEqual([2, 2, 4, 5, 10]);
    expect(formatPrice(47000.5, 2)).toBe("47,000.50");
  });
});

describe("indicators", () => {
  it("matches hand-worked averages", () => {
    expect(sma([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5]);
    expect(ema([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5]);
    const b = bollinger([1, 3], 2, 2); expect([b.mid[1], b.upper[1], b.lower[1]]).toEqual([2, 4, 0]);
  });
  it("matches the published 14-period RSI example", () => {
    // Wilder's method on the widely used StockCharts example series: first value 70.53, then 66.32.
    const v = [44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.614, 46.282, 46.282, 46.0028];
    const r = rsi(v, 14); expect(r[13]).toBeNull(); expect(r[14]!).toBeCloseTo(70.53, 1); expect(r[15]!).toBeCloseTo(66.32, 1);
    expect(rsi([1, 1, 1], 2)[2]).toBe(50);
  });
  it("keeps every line as long as the bars", () => {
    const bars = Array.from({ length: 80 }, (_, i) => c(i * 60, 10 + Math.sin(i / 5), 11.5 + Math.sin(i / 5), 9 + Math.sin(i / 5), 10.4 + Math.sin(i / 5)));
    const m = macd(bars.map(b => b.c), 12, 26, 9), s = supertrend(bars, 10, 3);
    for (const x of [m.line, m.signal, m.hist, s.value, vwap(bars)]) expect(x).toHaveLength(80);
    expect(m.line[24]).toBeNull(); expect(m.line[25]).not.toBeNull(); expect(m.signal[32]).toBeNull(); expect(m.signal[33]).not.toBeNull();
    expect(heikinAshi(bars)[1].o).toBeCloseTo((heikinAshi(bars)[0].o + heikinAshi(bars)[0].c) / 2);
  });
  it("restarts VWAP each UTC day and stays empty without volume", () => {
    expect(vwap([c(0, 1, 1, 1, 1, 1), c(60, 3, 3, 3, 3, 1), c(86_400, 9, 9, 9, 9, 1)])).toEqual([1, 2, 9]);
    expect(vwap([c(0, 1, 1, 1, 1, 0)])).toEqual([null]);
  });
  it("repairs saved settings", () => {
    expect(cleanIndicators([{ id: "a", kind: "ema", params: [9999], color: "red" }, { id: "b", kind: "nope", params: [] }])).toEqual([{ id: "a", kind: "ema", params: [21], color: "#4c8dff" }]);
    expect(cleanIndicators("x")).toBeNull();
  });
});

describe("drawings", () => {
  const bars = [c(100, 1, 1, 1, 1), c(200, 1, 1, 1, 1), c(500, 1, 1, 1, 1)];
  it("turns times into positions and back, past both ends and across gaps", () => {
    expect([100, 200, 350, 500, 700, 0].map(t => timeToIndex(bars, t, 100))).toEqual([0, 1, 1.5, 2, 4, -1]);
    expect([0, 2, 4, -1].map(i => indexToTime(bars, i, 100))).toEqual([100, 500, 700, 0]);
  });
  it("finds what the trader tapped", () => {
    const d = (tool: Drawing["tool"]): Drawing => ({ id: "x", tool, points: [], color: "#ffffff", width: 1 });
    const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    expect(hitDistance(d("trend"), pts, { x: 5, y: 3 }, 100, 100)).toBe(3);
    expect(hitDistance(d("trend"), pts, { x: 50, y: 0 }, 100, 100)).toBe(40);
    expect(hitDistance(d("ray"), pts, { x: 50, y: 0 }, 100, 100)).toBeCloseTo(0);
    expect(hitDistance(d("hline"), [{ x: 0, y: 7 }], { x: 90, y: 9 }, 100, 100)).toBe(2);
  });
  it("works out reward and risk for long and short positions", () => {
    const p = (tool: "long" | "short", e: number, t: number, s: number) => positionFigures({ id: "x", tool, color: "", width: 1, points: [{ t: 0, p: e }, { t: 9, p: t }, { t: 0, p: s }] });
    expect(p("long", 100, 120, 90)).toEqual({ reward: 20, risk: 10, ratio: 2, rewardPct: 20, riskPct: 10 });
    expect(p("short", 100, 80, 110)).toMatchObject({ reward: 20, risk: 10, ratio: 2 });
    expect(p("long", 100, 120, 105)!.ratio).toBeNull();
    expect(measureText({ t: 0, p: 1 }, { t: 12_600, p: 1.01 }, 14, 4, "15m")).toBe("+0.0100 (+1.00%) · 14 bars · 3h 30m");
  });
  it("saves per market and ignores damaged data", () => {
    const line: Drawing = { id: "a", tool: "hline", points: [{ t: 1, p: 2 }], color: "#ffffff", width: 2 };
    saveDrawings("CB:BTC-USD", [line]);
    expect(loadDrawings("CB:BTC-USD")).toEqual([line]); expect(loadDrawings("CB:ETH-USD")).toEqual([]);
    expect(cleanDrawings([{ ...line, tool: "trend" }, { ...line, tool: "zzz" }, null, { ...line, color: "x", width: 99 }])).toEqual([{ ...line, color: "#4c8dff", width: 6 }]);
    saveDrawings("CB:BTC-USD", []); expect(localStorage.getItem("fynx-chart-drawings:CB:BTC-USD")).toBeNull();
  });
});

describe("markets", () => {
  it("opens markets from links and refuses malformed ids", () => {
    expect(FOREX_MARKETS).toHaveLength(45);
    expect(marketFromId("FX:EURUSD")).toMatchObject({ provider: "kraken", closeOnly: false });
    expect(marketFromId("FX:GBPJPY")).toMatchObject({ provider: "cross" });
    expect(marketFromId("FX:GBPJPY")!.timeframes).toContain("1m");
    expect(marketFromId("FX:USDZAR")).toMatchObject({ provider: "ecb", closeOnly: true, timeframes: ["1D", "1W"] });
    // The picker and the help text say how many pairs only have daily history.
    expect(FOREX_MARKETS.filter(m => m.provider === "ecb")).toHaveLength(24);
    expect(marketFromId("HL:xyz:NVDA")).toMatchObject({ symbol: "NVDA", name: "Nvidia", group: "Stocks" });
    expect(marketFromId("HL:xyz:GOLD")).toMatchObject({ group: "Commodities" });
    for (const bad of ["", null, "CB:BTC/../x", "HL:a b", "DEX:solana", "DEX:sol/ana:aaaaaaaaaaaa", "FX:AAAAAA", "x"]) expect(marketFromId(bad)).toBeNull();
    const pool = tokenMarket("solana", "5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9", "Bonk / SOL");
    rememberToken(pool); expect(marketFromId(pool.id)?.symbol).toBe("Bonk / SOL");
  });
  it("finds markets by name, ticker and nickname", () => {
    const all = [...FOREX_MARKETS, ...STARTER_MARKETS], first = (q: string) => searchMarkets(all, q)[0]?.id;
    expect(first("nvidia")).toBe("HL:xyz:NVDA"); expect(first("xauusd")).toBe("HL:xyz:GOLD"); expect(first("nasdaq")).toBe("HL:xyz:XYZ100");
    expect(first("eur/usd")).toBe("FX:EURUSD"); expect(first("bitcoin")).toBe("CB:BTC-USD"); expect(searchMarkets(all, "zzzz")).toEqual([]);
  });
  it("works out the 24-hour change", () => { expect(hyperliquidMarket("BTC", { price: 110, prev: 100 }).change).toBeCloseTo(10); });
  it("uses the closest timeframe a market has", () => {
    expect(usableTimeframe("15m", ["1D", "1W"])).toBe("1D"); expect(usableTimeframe("1H", TIMEFRAMES)).toBe("1H");
    localStorage.setItem("fynx-chart-prefs", "{bad"); expect(readPrefs()).toMatchObject({ type: "candles", timeframe: "15m" }); localStorage.clear();
  });
});

describe("price sources", () => {
  const now = () => 1_800_000_000_000;
  it("reads Coinbase bars in its own column order and builds 4-hour bars from whole hours", async () => {
    const fetcher = vi.fn(async (url: string) => reply(new URL(url).searchParams.get("granularity") === "60" ? [[120, 1, 9, 2, 8, 5], [60, 1, 4, 3, 2, 5]] : []));
    const page = await loadBars(marketFromId("CB:BTC-USD")!, "1m", null, { fetcher, now });
    expect(page.bars).toEqual([c(60, 3, 4, 1, 2, 5), c(120, 2, 9, 1, 8, 5)]); expect(fetcher).toHaveBeenCalledTimes(3);
    const hours = Array.from({ length: 6 }, (_, i) => [14_400 + 7200 + i * 3600, 1, 2, 1, 2, 1]);
    const four = await loadBars(marketFromId("CB:BTC-USD")!, "4H", null, { fetcher: async () => reply(hours), now });
    expect(four.bars.map(b => [b.t, b.v])).toEqual([[28_800, 4]]); // the half bar at the start is left out
  });
  it("reads Kraken, Hyperliquid, GeckoTerminal and ECB replies", async () => {
    const k = await loadBars(marketFromId("FX:EURUSD")!, "1D", null, { now, fetcher: async () => reply({ error: [], result: { ZEURZUSD: [[60, "1.1", "1.2", "1.0", "1.15", "1.1", "9", 3]], last: 1 } }) });
    expect(k).toEqual({ bars: [c(60, 1.1, 1.2, 1, 1.15, 9)], more: false });
    let sent: any; const h = await loadBars(marketFromId("HL:xyz:NVDA")!, "1H", null, { now, fetcher: async (_u, init) => { sent = JSON.parse(String(init!.body)); return reply([{ t: 3_600_000, o: "1", h: "2", l: "1", c: "2", v: "3" }]); } });
    expect(sent).toMatchObject({ type: "candleSnapshot", req: { coin: "xyz:NVDA", interval: "1h" } }); expect(h.bars).toEqual([c(3600, 1, 2, 1, 2, 3)]);
    const g = await loadBars(marketFromId("DEX:solana:5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9")!, "15m", null, { now, fetcher: async () => reply({ data: { attributes: { ohlcv_list: [[1800, 2e-6, 2e-6, 1e-6, 1e-6, 5], [900, 1e-6, 2e-6, 1e-6, 2e-6, 5]] } } }) });
    expect(g.bars.map(b => b.t)).toEqual([900, 1800]);
    const urls: string[] = []; const e = await loadBars(marketFromId("FX:USDCNH")!, "1D", null, { now, fetcher: async u => { urls.push(u); return reply({ rates: { "2026-12-22": { CNY: 6.7 }, "2026-12-23": { CNY: 6.8 } } }); } });
    expect(urls[0]).toContain("symbols=CNY"); expect(e.bars.map(b => [b.o, b.h, b.l, b.c])).toEqual([[6.7, 6.7, 6.7, 6.7], [6.8, 6.8, 6.8, 6.8]]);
  });
  it("explains failures in plain words", async () => {
    await expect(loadBars(marketFromId("CB:BTC-USD")!, "1m", null, { now, fetcher: async () => reply({}, 429) })).rejects.toThrow(/busy/);
    await expect(loadBars(marketFromId("CB:BTC-USD")!, "1m", null, { now, fetcher: async () => { throw new TypeError("x"); } })).rejects.toThrow(/connection/);
  });
  it("builds the live lists and leaves out closed markets", async () => {
    const hl = await loadHyperliquid({ fetcher: async (_u, init) => reply(JSON.parse(String(init!.body)).dex ? [{ universe: [{ name: "xyz:TSLA" }, { name: "xyz:OLD", isDelisted: true }] }, [{ midPx: "50", prevDayPx: "40", dayNtlVlm: "9" }, {}]] : [{ universe: [{ name: "BTC" }] }, [{ markPx: "5" }]]) });
    expect(hl.map(m => [m.id, m.price, m.change])).toEqual([["HL:xyz:TSLA", 50, 25], ["HL:BTC", 5, undefined]]);
    const cb = await loadCoinbase({ fetcher: async () => reply([{ id: "ETH-USD", quote_currency: "USD", status: "online", quote_increment: "0.01" }, { id: "X-USD", quote_currency: "USD", status: "delisted" }, { id: "A-EUR", quote_currency: "EUR", status: "online" }]) });
    expect(cb).toHaveLength(1); expect(cb[0]).toMatchObject({ id: "CB:ETH-USD", digits: 2 });
    const t = await searchTokens("x", { fetcher: async () => reply({ data: [{ id: "polygon_pos_0xabcdef123456", attributes: { address: "0xabcdef123456", name: "A / B", base_token_price_usd: "1", reserve_in_usd: "2500000" } }, { id: "bad", attributes: {} }] }) });
    expect(t).toHaveLength(1); expect(t[0]).toMatchObject({ id: "DEX:polygon_pos:0xabcdef123456", name: "Polygon pool · $2.50M liquidity" });
  });

  describe("live prices", () => {
    class Socket { static all: Socket[] = []; sent: any[] = []; readyState = 1; onopen?: () => void; onmessage?: (e: { data: string }) => void; onclose?: () => void; constructor(public url: string) { Socket.all.push(this); } send(s: string) { this.sent.push(JSON.parse(s)); } close() { this.readyState = 3; this.onclose?.(); } say(d: unknown) { this.onmessage?.({ data: JSON.stringify(d) }); } }
    beforeEach(() => { vi.useFakeTimers(); Socket.all = []; }); afterEach(() => vi.useRealTimers());
    const start = (id: string, fetcher = vi.fn(async () => reply([]))) => { const h = { onBars: vi.fn(), onTrade: vi.fn(), onState: vi.fn() }; return { h, fetcher, stop: subscribe(marketFromId(id)!, "1m", h, { Socket: Socket as never, fetcher }) }; };
    it("follows Kraken and Hyperliquid bars and Coinbase trades for its own market only", () => {
      const k = start("FX:EURUSD"), s = Socket.all[0]; s.onopen!(); expect(s.sent[0].params).toMatchObject({ channel: "ohlc", symbol: ["EUR/USD"], interval: 1 });
      s.say({ channel: "ohlc", data: [{ symbol: "EUR/USD", open: 1, high: 2, low: 1, close: 2, volume: 3, interval_begin: "1970-01-01T00:01:00Z" }] }); expect(k.h.onBars).toHaveBeenCalledWith([c(60, 1, 2, 1, 2, 3)]);
      s.say({ channel: "ohlc", data: [{ symbol: "GBP/USD", open: 1, high: 2, low: 1, close: 2, volume: 3, interval_begin: "1970-01-01T00:01:00Z" }] }); expect(k.h.onBars).toHaveBeenCalledTimes(1); k.stop();
      const b = start("CB:BTC-USD"), w = Socket.all[1]; w.onopen!(); w.say({ type: "ticker", product_id: "BTC-USD", price: "5", last_size: "2", time: "1970-01-01T00:01:00Z" }); w.say({ type: "ticker", product_id: "ETH-USD", price: "9", time: "1970-01-01T00:01:00Z" });
      expect(b.h.onTrade.mock.calls).toEqual([[{ price: 5, size: 2, time: 60 }]]); expect(b.h.onState).toHaveBeenLastCalledWith("live"); b.stop();
    });
    it("reconnects, fills the gap and stops for good when closed", async () => {
      const x = start("CB:BTC-USD", vi.fn(async () => reply([[60, 1, 2, 1, 2, 1]]))); Socket.all[0].onopen!(); Socket.all[0].close();
      expect(x.h.onState).toHaveBeenLastCalledWith("retrying"); await vi.advanceTimersByTimeAsync(2100); expect(Socket.all).toHaveLength(2);
      Socket.all[1].onopen!(); await vi.advanceTimersByTimeAsync(10); expect(x.h.onBars).toHaveBeenCalledTimes(1);
      x.stop(); await vi.advanceTimersByTimeAsync(60_000); expect(Socket.all).toHaveLength(2);
    });
  });
});

describe("account levels on the chart", () => {
  it("draws only the levels of the pair on screen", () => {
    const p = (symbol: string) => ({ id: symbol, symbol, side: "buy", lots: 1, entryPrice: 1.1, stopLoss: 1.09, openedAt: 0, commission: 0 }) as never;
    expect(accountLines("EURUSD", [p("EURUSD"), p("GBPUSD")], [{ id: "o", symbol: "EURUSD", side: "sell", type: "limit", lots: 0.5, price: 1.2, createdAt: 0 } as never]).map(l => [l.label, l.price, l.tone])).toEqual([["Buy 1.00", 1.1, "entry"], ["Stop loss", 1.09, "stop"], ["Sell limit 0.50", 1.2, "order"]]);
  });
});

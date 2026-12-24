import { afterEach, describe, expect, it, vi } from "vitest";
import handler, { PAIRS } from "../../api/market.js";
import { crossBars, loadBars, loadMids, loadRates, rateOf } from "@/trade-chart/feeds";
import { marketFromId } from "@/trade-chart/markets";

afterEach(() => vi.unstubAllGlobals());
const call = async (url: string, method = "GET") => {
  const headers: Record<string, string> = {}; let text = "";
  const res = { statusCode: 0, setHeader: (k: string, v: string) => { headers[k] = v; }, end: (b: string) => { text = b; } };
  await handler({ method, url }, res); return { status: res.statusCode, headers, body: JSON.parse(text) };
};
const reply = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response;

describe("the site's price service", () => {
  it("only reaches the fixed pairs and intervals", async () => {
    const fetcher = vi.fn(async (_url: string) => reply({ error: [], result: {} })); vi.stubGlobal("fetch", fetcher);
    for (const bad of ["pair=EURUSD&interval=7", "pair=../x&interval=15", "pair=XBTUSD&interval=15", ""]) expect((await call(`/api/market?src=fx-bars&${bad}`)).status).toBe(400);
    expect((await call("/api/market?src=http://x")).status).toBe(400);
    expect((await call("/api/market?src=fx", "POST")).status).toBe(405);
    expect(fetcher).not.toHaveBeenCalled();
    const good = await call("/api/market?src=fx-bars&pair=EURUSD&interval=15");
    expect(good.status).toBe(200); expect(good.headers["Cache-Control"]).toContain("s-maxage"); expect(fetcher.mock.calls[0][0]).toBe("https://api.kraken.com/0/public/OHLC?pair=EURUSD&interval=15");
  });
  it("turns both rate sources into dollars, survives one failing and never caches a failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (u.includes("kraken") ? reply({ result: { ZEURZUSD: { a: ["1.1002"], b: ["1.1000"] }, GBPUSD: { a: ["1.2"], b: ["1.3"] } } }) : reply({ data: { rates: { ZAR: "20", BTC: "0.00001", BAD: "0" } } }))));
    const both = await call("/api/market?src=fx"); expect(both.body.pairs).toEqual({ EURUSD: [1.1, 1.1002] }); expect(both.body.usd).toEqual({ ZAR: 0.05, BTC: 100000 });
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (u.includes("kraken") ? reply({}, false) : reply({ data: { rates: { ZAR: "20" } } }))));
    expect((await call("/api/market?src=fx")).body).toMatchObject({ pairs: {}, usd: { ZAR: 0.05 } });
    vi.stubGlobal("fetch", vi.fn(async () => reply({}, false)));
    const none = await call("/api/market?src=fx"); expect(none.status).toBe(502); expect(none.headers["Cache-Control"]).toBe("no-store");
  });
  it("gives the board a day of prices per market", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, i: RequestInit) => (String(i.body).includes("xyz:GOLD") ? reply([]) : reply([100, 101, 103, 110].map(c => ({ o: "100", c: String(c) }))))));
    const b = await call("/api/market?src=board"); expect(b.body.markets).toHaveLength(7); expect(b.body.markets[0]).toMatchObject({ id: "CB:BTC-USD", price: 110, line: [100, 101, 103, 110] }); expect(b.body.markets[0].change).toBeCloseTo(10);
  });
  it("serves every pair the chart asks it for", () => { for (const p of PAIRS) expect(marketFromId(`FX:${p}`)).toMatchObject({ provider: "kraken" }); });
});

describe("calculated currency pairs", () => {
  const b = (t: number, o: number, h: number, l: number, c: number) => ({ t, o, h, l, c, v: 5 });
  it("divides two dollar prices and keeps every bar well formed", () => {
    const [x, ...rest] = crossBars([b(60, 1.1, 1.12, 1.09, 1.11), b(120, 1, 1, 1, 1)], [b(60, 0.6, 0.61, 0.59, 0.6)]);
    expect(rest).toHaveLength(0); expect(x.o).toBeCloseTo(1.1 / 0.6, 10); expect(x.c).toBeCloseTo(1.11 / 0.6, 10);
    expect(x.h).toBeGreaterThanOrEqual(Math.max(x.o, x.c)); expect(x.l).toBeLessThanOrEqual(Math.min(x.o, x.c)); expect(x.h).toBeLessThanOrEqual(1.12 / 0.59);
    expect(crossBars(null, [b(60, 0.5, 0.8, 0.4, 0.5)])[0]).toMatchObject({ o: 2, h: 2.5, l: 1.25, c: 2 });
  });
  it("draws USD/JPY from its contract without turning it upside down", async () => {
    const fetcher = async (_u: string, i?: RequestInit) => { const q = JSON.parse(String(i?.body)); expect(q.req.coin).toBe("xyz:JPY"); return reply([{ t: 900_000, o: "150", h: "151", l: "149", c: "150.5", v: "1" }]); };
    const page = await loadBars(marketFromId("FX:USDJPY")!, "15m", null, { fetcher, now: () => 1_800_000_000 });
    expect(page.bars[0].o).toBeCloseTo(150, 6); expect(page.bars[0].h).toBeCloseTo(151, 6); expect(page.bars[0].l).toBeCloseTo(149, 6); expect(page.bars[0].c).toBeCloseTo(150.5, 6);
  });
  it("prices any pair from dollar rates and refuses a broken answer", async () => {
    const r = { time: 1, pairs: {}, usd: { ZAR: 0.05, CNY: 0.14, EUR: 1.1 } };
    expect(rateOf("USDZAR", r)).toBeCloseTo(20); expect(rateOf("EURCNH", r)).toBeCloseTo(1.1 / 0.14); expect(rateOf("USDTRY", r)).toBeNull();
    await expect(loadRates({ fetcher: async () => reply("<html>") })).rejects.toThrow("price source did not answer");
    expect(await loadMids({ fetcher: async (_u, i) => reply(String(i?.body).includes("xyz") ? { "xyz:GOLD": "4000" } : { BTC: "90000", X: "0" }) })).toEqual({ "xyz:GOLD": 4000, BTC: 90000 });
  });
});

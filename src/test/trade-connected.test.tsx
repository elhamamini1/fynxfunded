import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/firebase", () => ({ db: null, auth: null }));
import handler from "../../api/market.js";
import EcosystemSwitch from "@/components/EcosystemSwitch";
import { ECOSYSTEM } from "@/lib/ecosystem";
import { loadNews, subscribe } from "@/trade-chart/feeds";
import { FOREX_MARKETS, hyperliquidMarket, marketFromId } from "@/trade-chart/markets";
import { DemoDesk } from "@/trade-demo/desk";
import { forexRows, loadMarketList, movers } from "@/trade-demo/market-list";
import NewsPanel from "@/trade-demo/NewsPanel";
import { balanceLine, byMarket, dealsCsv, readiness, tradingDay } from "@/trade-demo/results";
import { parseSave } from "@/trade-demo/storage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const reply = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response;
const call = async (url: string) => { const h: Record<string, string> = {}; let text = ""; const res = { statusCode: 0, setHeader: (k: string, v: string) => { h[k] = v; }, end: (b: string) => { text = b; } }; await handler({ method: "GET", url }, res); return { status: res.statusCode, h, body: JSON.parse(text) }; };

describe("FYNX platforms", () => {
  it("lists every platform once with a safe address", () => {
    expect(ECOSYSTEM.map(p => p.name)).toEqual(expect.arrayContaining(["FYNXnews Trade", "FYNX Funded", "FYNX News", "FYNX Terminal", "FYNX Data", "FYNX API", "FYNX Enterprise", "FYNX Journal", "FYNX App"]));
    expect(new Set(ECOSYSTEM.map(p => p.href)).size).toBe(ECOSYSTEM.length);
    for (const p of ECOSYSTEM) expect(p.href).toMatch(/^(\/[a-z]*$|https:\/\/([a-z.]+\.)?(fynxnews|fynxfinanceworld|apple)\.com)/);
  });
  it("opens the menu from FYNXnews Trade and closes it with Escape", () => {
    render(<MemoryRouter initialEntries={["/trade/demo"]}><EcosystemSwitch /></MemoryRouter>);
    const b = screen.getByRole("button", { name: "FYNX Ecosystem" }); fireEvent.click(b);
    expect(screen.getByRole("link", { name: /FYNXnews Trade/ })).toHaveTextContent("You are here"); expect(screen.getByRole("link", { name: /FYNX News/ })).toHaveAttribute("href", "https://fynxnews.com");
    fireEvent.keyDown(document, { key: "Escape" }); expect(screen.queryByRole("link")).toBeNull(); expect(b).toHaveAttribute("aria-expanded", "false");
  });
});

describe("headlines", () => {
  const id = (n: number) => String(n).repeat(64), story = (n: number, title: string, hours = 1, extra = {}) => ({ articleId: id(n), title, source: "Reuters", publishedAt: new Date(Date.now() - hours * 3_600_000).toISOString(), url: "https://evil.example", ...extra });
  it("passes on titles and FYNX News links only", async () => {
    const f = vi.fn(async (_u: string) => reply({ items: [story(1, "Dollar on track for its best year since 2015", 3), story(2, "AUD/JPY CFD Trading"), story(3, "Dollar on track for its best year since 2015"), story(4, "An old story about the euro and the pound", 200), story(5, "Yen weakens again after the central bank met", 1), story(6, "A story whose identifier is broken by someone", 1, { articleId: "../x" })] })); vi.stubGlobal("fetch", f);
    const r = await call("/api/market?src=news&topic=forex");
    expect(r.status).toBe(200); expect(r.h["Cache-Control"]).toContain("s-maxage=300"); expect(f.mock.calls[0][0]).toContain("category=forex");
    expect(r.body.items.map((i: { title: string }) => i.title)).toEqual(["Yen weakens again after the central bank met", "Dollar on track for its best year since 2015"]);
    for (const i of r.body.items) expect(i.url).toMatch(/^https:\/\/fynxnews\.com\/news\/article\?id=[a-f0-9]{64}&edition=us&category=forex$/);
    expect((await call("/api/market?src=news&topic=http://x")).status).toBe(400);
    vi.stubGlobal("fetch", vi.fn(async () => reply({ items: [] }))); expect((await call("/api/market?src=news")).status).toBe(502);
  });
  it("refuses links to other sites", async () => { expect(await loadNews("all", { fetcher: async () => reply({ items: [{ id: "a", title: "x", source: "y", time: 1, url: "https://evil.example/" }, { id: "b", title: "x", source: "y", time: 1, url: "https://fynxnews.com/news/article?id=1" }] }) })).toHaveLength(1); });
  it("starts with the topic of the market on the chart", async () => {
    const f = vi.fn(async (_u: string) => reply({ items: [{ id: "a", title: "Gold rises", source: "FT", time: Date.now() - 120_000, url: "https://fynxnews.com/news/article?id=1" }] })); vi.stubGlobal("fetch", f);
    render(<NewsPanel market={marketFromId("HL:xyz:GOLD")!} active />); expect(await screen.findByRole("link", { name: /Gold rises/ })).toHaveTextContent("FT, 2 min ago"); expect(f.mock.calls[0][0]).toContain("topic=commodities");
    fireEvent.click(screen.getByRole("button", { name: "Forex" })); await vi.waitFor(() => expect(f.mock.calls.some(c => c[0].includes("topic=forex"))).toBe(true));
    expect(screen.getByRole("link", { name: "Economic calendar" })).toHaveAttribute("href", "https://fynxnews.com/calendar");
  });
});

describe("the markets page", () => {
  const rates = { time: 1, pairs: { EURUSD: [1.0999, 1.1001] as [number, number], GBPUSD: [1.2499, 1.2501] as [number, number], USDCAD: [1.3999, 1.4001] as [number, number] }, open: { EURUSD: 1, GBPUSD: 1.25, USDCAD: 1.4 } };
  it("works out forex prices and changes, also for calculated pairs", () => {
    const rows = forexRows(rates, hyperliquidMarket("xyz:JPY", { price: 150, prev: 120 })), at = (c: string) => rows.find(m => m.code === c)!;
    expect(rows).toHaveLength(FOREX_MARKETS.filter(m => !m.closeOnly).length);
    expect(at("EURUSD").price).toBeCloseTo(1.1); expect(at("EURUSD").change).toBeCloseTo(10); expect(at("USDJPY").price).toBeCloseTo(150); expect(at("USDJPY").change).toBeCloseTo(25);
    expect(at("EURJPY").price).toBeCloseTo(165); expect(at("EURJPY").change).toBeCloseTo(37.5); expect(at("USDCHF").price).toBeUndefined(); expect(at("CADJPY").price).toBeCloseTo(150 / 1.4, 3);
  });
  it("finds the biggest moves and leaves out markets nobody trades", () => {
    const m = (code: string, change: number, volume: number) => ({ ...hyperliquidMarket(code), change, volume }), list = [m("A", 5, 2e6), m("B", 50, 100), m("C", -7, 9e6), m("D", 9, 3e6), m("E", 0, 3e6)];
    const r = movers(list); expect(r.up.map(x => x.code)).toEqual(["D", "A"]); expect(r.down.map(x => x.code)).toEqual(["C"]);
  });
  it("still lists what it can when one source fails", async () => {
    const only = (part: string) => async (u: string) => (u.includes(part) ? reply(rates) : reply({}, false));
    expect((await loadMarketList({ fetcher: only("src=fx") })).some(m => m.code === "EURUSD" && m.price)).toBe(true);
    await expect(loadMarketList({ fetcher: async () => reply({}, false) })).rejects.toThrow();
  });
});

describe("results of demo trades", () => {
  const day = (n: number) => Date.parse("2026-12-01T12:00:00Z") + n * 86_400_000, d = (netProfit: number, n: number, symbol = "HL:BTCUSD") => ({ netProfit, closedAt: day(n), symbol });
  const plan = { size: 10_000, mode: "free" } as const;
  it("draws the balance and adds up each market", () => {
    expect(balanceLine(100, [d(5, 2), d(-10, 1)])).toEqual([100, 90, 95]); expect(byMarket([d(5, 1), d(-2, 1), d(9, 1, "EURUSD")])).toEqual([{ symbol: "EURUSD", trades: 1, wins: 1, net: 9 }, { symbol: "HL:BTCUSD", trades: 2, wins: 1, net: 3 }]);
    expect(tradingDay(Date.parse("2026-12-01T21:59:00Z"))).toBe(tradingDay(Date.parse("2026-12-01T00:00:00Z"))); expect(tradingDay(Date.parse("2026-12-01T22:00:00Z"))).toBe(tradingDay(Date.parse("2026-12-02T10:00:00Z")));
  });
  it("says ready only when every phase 1 rule is met", () => {
    const steady = [200, 250, 250, 200, 250, 200].map((n, i) => d(n, i)); expect(readiness(plan, steady).items.filter(i => !i.ok)).toEqual([]); expect(readiness(plan, steady).ready).toBe(true);
    const failed = (deals: ReturnType<typeof d>[]) => readiness(plan, deals).items.filter(i => !i.ok).map(i => i.label);
    expect(readiness(plan, []).ready).toBe(false); expect(failed([d(2000, 1)])).toEqual(expect.arrayContaining(["Trading days", "Best day"]));
    expect(failed([d(-600, 0), ...[400, 400, 400, 400, 400].map((n, i) => d(n, i + 1))])).toEqual(["Worst day"]);
    expect(failed([...[-400, -400, -300].map((n, i) => d(n, i)), ...[600, 600, 600, 600].map((n, i) => d(n, i + 3))])).toContain("Deepest loss");
  });
  it("writes a spreadsheet that cannot run formulas", () => {
    const row = dealsCsv([{ ...d(-3.5, 1), side: "buy", lots: 0.1, entryPrice: 1, exitPrice: 2, openedAt: day(0), reason: "manual" } as never], () => '=HYPERLINK("x")').split("\r\n")[1];
    expect(row).toMatch(/^"'=HYPERLINK\(""x""\)",buy,0\.1,/); expect(row).toContain(",-3.5,");
  });
});

describe("price alerts and the email list", () => {
  let now = Date.parse("2026-12-23T15:00:00Z"), btc = 100_000;
  const fetcher = async (u: string, i?: RequestInit) => { const b = i?.body ? JSON.parse(String(i.body)) : null; return u.includes("src=fx") ? reply({ time: now, pairs: { EURUSD: [1.1, 1.1] } }) : b?.type === "allMids" ? reply(b.dex ? {} : { BTC: btc }) : reply([]); };
  beforeEach(() => { localStorage.clear(); btc = 100_000; });
  it("rings once when the price gets there and survives a reload", async () => {
    const interest = vi.fn(async () => {}), d = new DemoDesk("u", { fetcher, cloud: { read: async () => null, write: async () => {} }, interest, now: () => now }), m = marketFromId("HL:BTC")!, rang = vi.fn();
    d.focus(m); await d.start(); await d.begin({ size: 25_000, mode: "free" }); d.onAlert(rang);
    d.addAlert(m, 101_000); d.addAlert(m, 90_000); expect(() => d.addAlert(m, 100_000)).toThrow("price right now");
    now += 6000; btc = 100_900; await d.prices.refresh(); expect(rang).not.toHaveBeenCalled();
    now += 6000; btc = 101_200; await d.prices.refresh(); await d.prices.refresh(); expect(rang).toHaveBeenCalledTimes(1); expect(d.view.save!.alerts).toEqual([expect.objectContaining({ price: 90_000, above: false })]);
    await d.tellMeWhenOpen(); expect(interest).toHaveBeenCalledWith("u", 25_000, now);
    d.stop(); expect(parseSave(localStorage.getItem("fynx-demo:u"))!.alerts).toHaveLength(1);
  });
});

describe("live prices on a network that blocks the live line", () => {
  it("asks for bars every 15 seconds instead and goes back to live when it can", async () => {
    vi.useFakeTimers();
    class Socket { static all: Socket[] = []; readyState = 1; onopen?: () => void; onmessage?: (e: { data: string }) => void; onclose?: () => void; constructor() { Socket.all.push(this); } send() { /* */ } close() { this.readyState = 3; } }
    const h = { onBars: vi.fn(), onState: vi.fn() }, fetcher = vi.fn(async () => reply({ error: [], result: { X: [[60, "1", "2", "1", "2", "1", "1", 1]], last: 1 } })), stop = subscribe(marketFromId("FX:EURUSD")!, "1m", h, { Socket: Socket as never, fetcher });
    Socket.all[0].onclose!(); expect(h.onState).toHaveBeenLastCalledWith("retrying"); await vi.advanceTimersByTimeAsync(2100); Socket.all[1].onclose!();
    expect(h.onState).toHaveBeenLastCalledWith("polling"); await vi.advanceTimersByTimeAsync(10); const first = fetcher.mock.calls.length; expect(first).toBeGreaterThan(0); expect(h.onBars).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4200); const s = Socket.all[Socket.all.length - 1]; expect(h.onState).toHaveBeenLastCalledWith("polling");
    s.onopen!(); s.onmessage!({ data: JSON.stringify({ method: "subscribe", success: true }) }); expect(h.onState).toHaveBeenLastCalledWith("live");
    await vi.advanceTimersByTimeAsync(100); const after = fetcher.mock.calls.length; await vi.advanceTimersByTimeAsync(31_000); expect(fetcher.mock.calls.length).toBe(after); stop();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/firebase", () => ({ db: null, auth: null }));
import { newAccount, placeOrder } from "@/engine/core";
import { marketFromId, tokenMarket } from "@/trade-chart/markets";
import type { Market } from "@/trade-chart/types";
import { barPath, catchUp } from "@/trade-demo/catchup";
import { DemoDesk } from "@/trade-demo/desk";
import { demoMarket, demoRules, DEMO_SIZES, marketIdOf, quoteOf, specOf, startLots, symbolOf } from "@/trade-demo/specs";
import { parseSave, readDevice, type DemoSave } from "@/trade-demo/storage";
import { historyFigures, lotsForRisk, orderPrices, parseAmount, resultAt, stepLots } from "@/trade-demo/ticket";

const M = (id: string) => marketFromId(id)!;
const BTC = M("HL:BTC"), GOLD = M("HL:xyz:GOLD"), EURUSD = M("FX:EURUSD"), GBPJPY = M("FX:GBPJPY");
const T0 = Date.parse("2026-12-23T15:00:00Z"); // a Wednesday afternoon
let n = 0; const newId = (p: string) => `${p}_${++n}`;

describe("demo contracts", () => {
  it("gives every market a name the engine can turn into dollars", () => {
    for (const m of [BTC, GOLD, EURUSD, M("HL:ETH"), M("HL:xyz:NVDA")]) { const s = symbolOf(m); expect(marketIdOf(s)).toBe(m.id); expect(specOf(demoMarket(m, 100)).quote).toMatch(/^[A-Z]{3}$/); }
    expect(specOf(demoMarket(GBPJPY, 200))).toMatchObject({ base: "GBP", quote: "JPY", contractSize: 100_000, leverage: 100, maxLots: 50 });
    expect(specOf(demoMarket(GOLD, 4000))).toMatchObject({ quote: "USD", contractSize: 1, leverage: 50 });
  });
  it("sizes very cheap tokens so a lot is worth at least a dollar", () => {
    const t = tokenMarket("solana", "5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9", "Bonk / SOL", { price: 0.00000195 }), d = demoMarket(t, 0.00000195), s = specOf(d);
    expect(s.contractSize * 0.00000195).toBeGreaterThanOrEqual(1); expect(s.contractSize * 0.00000195).toBeLessThan(10); expect(s.leverage).toBe(1);
    const q = quoteOf(d, 0.00000195, 1); expect(q.bid).toBeGreaterThan(0); expect(q.ask).toBeGreaterThan(q.bid);
  });
  it("puts the spread around the public price", () => {
    const q = quoteOf(demoMarket(EURUSD, 1.1), 1.1, 5); expect(q).toMatchObject({ symbol: "EURUSD", time: 5 }); expect(q.ask - q.bid).toBeCloseTo(0.0001, 6); expect((q.ask + q.bid) / 2).toBeCloseTo(1.1, 4);
  });
  it("starts with a volume the account can afford on every size and market", () => {
    for (const size of DEMO_SIZES) for (const [m, price] of [[BTC, 90_000], [GOLD, 4100], [M("HL:xyz:NVDA"), 190]] as const) {
      const s = specOf(demoMarket(m, price)), lots = startLots(s, price, 1, size), margin = (lots * s.contractSize * price) / s.leverage;
      expect(lots).toBeGreaterThanOrEqual(0.01); expect(margin).toBeLessThan(size * 0.1);
    }
  });
  it("uses the published phase 1 limits in the practice challenge and none in free practice", () => {
    expect(demoRules({ size: 100_000, mode: "challenge" })).toMatchObject({ startingBalance: 100_000, dailyLossPercent: 5, maxLossPercent: 10 });
    expect(demoRules({ size: 5_000, mode: "free" })).toMatchObject({ profitTargetPercent: null, maxLossPercent: 100 });
  });
});

describe("demo order ticket", () => {
  const s = specOf(demoMarket(GOLD, 4000)), q = { symbol: "x", bid: 3999, ask: 4001, time: 1 };
  it("turns dollars at risk into prices on the right side", () => {
    const t = { type: "market" as const, lots: 2, price: null, stop: 100, target: 200, unit: "usd" as const };
    expect(orderPrices("buy", t, s, q, 1)).toEqual({ entry: 4001, stopLoss: 3951, takeProfit: 4101 });
    expect(orderPrices("sell", t, s, q, 1)).toEqual({ entry: 3999, stopLoss: 4049, takeProfit: 3899 });
    expect(resultAt("buy", 4001, 3951, s, 2, 1)).toBe(-100);
  });
  it("finds the volume for a risk without going over it", () => {
    expect(lotsForRisk(100, 30, s, 1)).toBe(3.33); expect(lotsForRisk(0.1, 30, s, 1)).toBeNull(); expect(lotsForRisk(100, 0, s, 1)).toBeNull();
  });
  it("steps the volume evenly and reads typed amounts", () => {
    expect([0.09, 0.1, 0.9, 1, 9].map(l => stepLots(l, true, s))).toEqual([0.1, 0.2, 1, 2, 10]); expect([0.01, 0.1, 0.2, 1, 10].map(l => stepLots(l, false, s))).toEqual([0.01, 0.09, 0.1, 0.9, 9]);
    expect(parseAmount("$1,250.5")).toBe(1250.5); for (const bad of ["", "-3", "abc", "0"]) expect(parseAmount(bad)).toBeNull();
  });
  it("sums up history", () => { expect(historyFigures([{ netProfit: 30 }, { netProfit: -10 }, { netProfit: 0 }])).toMatchObject({ trades: 3, net: 20, winRate: 50, profitFactor: 3, best: 30, worst: -10 }); expect(historyFigures([])).toMatchObject({ winRate: null, profitFactor: null }); });
});

describe("prices missed while the page was closed", () => {
  const demo = demoMarket(BTC, 100_000), spec = specOf(demo), symbol = spec.symbol, rules = demoRules({ size: 10_000, mode: "free" }), specs = { [symbol]: spec };
  const opened = (stopLoss?: number, takeProfit?: number) => { const q = quoteOf(demo, 100_000, T0); return placeOrder(newAccount("a", rules, T0), { symbol, side: "buy", type: "market", lots: 0.1, stopLoss, takeProfit, clientId: "c1" } as never, { specs, quotes: { [symbol]: q }, rules, now: T0, maxQuoteAgeMs: 90_000, newId } as never).state; };
  const bar = (i: number, o: number, h: number, l: number, c: number) => ({ t: T0 / 1000 + 60 * i, o, h, l, c, v: 1 });
  const run = (state: ReturnType<typeof opened>, bars: ReturnType<typeof bar>[]) => catchUp(state, { rules, specs, quotes: { [symbol]: quoteOf(demo, 105_000, T0 + 3_600_000) }, missed: [{ demo, bars }], seconds: 60, until: T0 + 3_600_000, newId });
  it("closes at the stop in the bar that reached it, not at today's price", () => {
    const r = run(opened(99_000), [bar(1, 100_000, 100_100, 99_900, 100_050), bar(2, 100_050, 100_060, 98_000, 98_500), bar(3, 98_500, 105_000, 98_400, 105_000)]);
    expect(r.state.positions).toHaveLength(0); const d = r.state.history[0]; expect(d.exitPrice).toBeGreaterThan(98_900); expect(d.exitPrice).toBeLessThanOrEqual(99_000); expect(d.netProfit).toBeLessThan(0);
    expect(d.closedAt).toBeGreaterThanOrEqual(T0 + 120_000); expect(d.closedAt).toBeLessThan(T0 + 180_000);
  });
  it("takes profit, and leaves a trade alone when no level was reached", () => {
    expect(run(opened(undefined, 101_000), [bar(1, 100_000, 102_000, 99_900, 101_500)]).state.history[0].netProfit).toBeGreaterThan(0);
    expect(run(opened(95_000, 110_000), [bar(1, 100_000, 102_000, 99_000, 101_500)]).state.positions).toHaveLength(1);
  });
  it("passes through a bar the usual way", () => { const p = barPath({ t: 0, o: 10, h: 14, l: 8, c: 12, v: 0 }, [9, 13]); expect(p[0]).toBe(10); expect(p.indexOf(9)).toBeLessThan(p.indexOf(8)); expect(p.indexOf(8)).toBeLessThan(p.indexOf(13)); expect(p.at(-1)).toBe(12); });
});

describe("the demo account", () => {
  let now = T0, mids: Record<string, number> = {}, bars: Record<string, [number, number, number, number, number][]> = {}, broken = false;
  const cloud = { saved: null as DemoSave | null, read: async () => cloud.saved, write: async (_: string, s: DemoSave) => { cloud.saved = s; } };
  const fetcher = async (u: string, i?: RequestInit) => {
    const body = i?.body ? JSON.parse(String(i.body)) : null, ok = (d: unknown) => ({ ok: true, status: 200, json: async () => d }) as Response;
    if (u.includes("src=fx")) return ok({ time: now, pairs: { EURUSD: [1.0999, 1.1001], GBPUSD: [1.2999, 1.3001] } });
    if (body?.type === "allMids") return ok(body.dex ? Object.fromEntries(Object.entries(mids).filter(([k]) => k.startsWith("xyz:"))) : Object.fromEntries(Object.entries(mids).filter(([k]) => !k.startsWith("xyz:"))));
    if (body?.type === "candleSnapshot") { if (broken) throw Error("down"); return ok((bars[body.req.coin] ?? []).map(([t, o, h, l, c]) => ({ t, o, h, l, c, v: 1 }))); }
    return ok({});
  };
  const open: DemoDesk[] = [];
  const desk = async () => { const d = new DemoDesk("u1", { fetcher, cloud, now: () => now }); open.push(d); d.focus(BTC); await d.start(); return d; };
  beforeEach(() => { localStorage.clear(); cloud.saved = null; now = T0; mids = { BTC: 100_000, "xyz:GOLD": 4000, "xyz:JPY": 160 }; bars = {}; broken = false; });
  afterEach(() => { open.splice(0).forEach(d => d.stop()); });

  it("asks for a size first, then trades crypto, gold and forex", async () => {
    const d = await desk(); expect(d.view.phase).toBe("setup");
    await d.begin({ size: 10_000, mode: "free" }); expect(d.view.phase).toBe("ready");
    for (const [m, lots] of [[BTC, 0.05], [GOLD, 1], [EURUSD, 0.1], [GBPJPY, 0.05]] as [Market, number][]) await d.place(m, { side: "buy", type: "market", lots } as never);
    const s = d.view.snapshot!; expect(s.state.positions.map(p => p.symbol)).toEqual(["BTCUSD".replace("BTC", "HL:BTC"), "HL:xyz:GOLDUSD", "EURUSD", "GBPJPY"]);
    expect(s.state.positions[3].entryPrice).toBeCloseTo(1.3 * 160, 1);
    mids.BTC = 101_000; now += 6000; await d.prices.refresh(); const before = d.view.save!.state.balance; await d.close(s.state.positions[0].id);
    expect(d.view.save!.state.balance - before).toBeGreaterThan(40); expect(d.view.save!.state.balance - before).toBeLessThan(50); // 0.05 coins × $1,000 less the spread
  });
  it("refuses a wrong stop and an order the account cannot carry, in the trader's words", async () => {
    const d = await desk(); await d.begin({ size: 5_000, mode: "free" });
    await expect(d.place(BTC, { side: "buy", type: "market", lots: 0.01, stopLoss: 120_000 } as never)).rejects.toThrow();
    await expect(d.place(BTC, { side: "buy", type: "market", lots: 5 } as never)).rejects.toThrow(/margin/i);
    await expect(d.place(M("HL:ETH"), { side: "buy", type: "market", lots: 1 } as never)).rejects.toThrow("No price for ETH/USD");
    expect(d.view.save!.state.positions).toHaveLength(0);
  });
  it("does not trade pairs that only have one official price a day", async () => {
    const zar = M("FX:USDZAR"), d = await desk(); await d.begin({ size: 5_000, mode: "free" }); d.focus(zar); d.prices.fromChart(zar.id, 16.7);
    expect(d.quote(zar)).toBeNull(); await expect(d.place(zar, { side: "buy", type: "market", lots: 0.01 } as never)).rejects.toThrow("one official price a day");
  });
  it("keeps the account on the device and in the profile, and opens the newest copy", async () => {
    const d = await desk(); await d.begin({ size: 25_000, mode: "challenge" }); await d.place(GOLD, { side: "sell", type: "market", lots: 1 } as never); d.stop(); await Promise.resolve();
    expect(cloud.saved?.state.positions).toHaveLength(1); expect(readDevice("u1")?.state.positions).toHaveLength(1); expect(readDevice("someone-else")).toBeNull();
    localStorage.clear(); const again = await desk(); expect(again.view.save?.plan).toEqual({ size: 25_000, mode: "challenge" }); expect(again.view.save?.state.positions).toHaveLength(1);
  });
  it("hits a stop that was reached while the page was closed, and waits when the missed prices do not load", async () => {
    const d = await desk(); await d.begin({ size: 10_000, mode: "free" }); await d.place(BTC, { side: "buy", type: "market", lots: 0.05, stopLoss: 99_000 } as never); d.stop(); await Promise.resolve();
    now += 30 * 60_000; mids.BTC = 103_000; bars.BTC = [[T0 + 600_000, 100_000, 100_000, 98_000, 99_000], [T0 + 660_000, 99_000, 103_000, 99_000, 103_000]];
    broken = true; const down = await desk(); expect(down.view.save!.state.positions).toHaveLength(1); const checked = down.view.save!.checkedAt; expect(checked).toBeLessThan(T0 + 60_000); down.stop();
    broken = false; const back = await desk(), away = vi.fn(); back.onEvents(away);
    expect(back.view.save!.state.positions).toHaveLength(0); expect(back.view.save!.state.history[0].exitPrice).toBeLessThanOrEqual(99_000); expect(back.view.save!.state.history[0].exitPrice).toBeGreaterThan(98_900);
  });
  it("ends a practice challenge at the daily loss limit", async () => {
    const d = await desk(); await d.begin({ size: 10_000, mode: "challenge" }); await d.place(BTC, { side: "buy", type: "market", lots: 0.2 } as never);
    mids.BTC = 97_000; now += 6000; await d.prices.refresh(); await vi.waitFor(() => expect(d.view.save!.state.status).toBe("breached"), 5000);
    expect(d.view.save!.state.positions).toHaveLength(0); await expect(d.place(BTC, { side: "buy", type: "market", lots: 0.01 } as never)).rejects.toThrow();
  });
  it("treats a damaged save as no account", () => { for (const bad of [null, "{", "{}", { v: 1 }, { v: 1, plan: { size: 7, mode: "free" } }, { v: 1, plan: { size: 5000, mode: "free" }, state: { balance: 1, positions: [{ symbol: "x" }], orders: [], history: [] }, markets: {} }]) expect(parseSave(bad)).toBeNull(); });
});

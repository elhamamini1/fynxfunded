import { afterEach, describe, expect, it, vi } from "vitest";
import { newAccount } from "@/engine/core";
import { marketFromId } from "@/trade-chart/markets";
import { DemoDesk } from "@/trade-demo/desk";
import { matchedBenchmark, performance } from "@/trade-demo/performance";
import { demoRules } from "@/trade-demo/specs";
import { DemoConflict, readDevice, writeDevice, type CloudCopy, type DemoSave } from "@/trade-demo/storage";
import { authDestinationFromSearch, loginPath, signupPath } from "@/lib/auth-destination";

vi.mock("@/lib/firebase", () => ({ db: null }));
const now = Date.parse("2026-12-23T15:00:00Z");
const plan = { size: 100_000, mode: "free" } as const;
const oldPlan = { size: 25_000, mode: "challenge" } as const;
const seed = (revision: string): DemoSave => ({
  v: 1, revision, plan: oldPlan, updatedAt: now, checkedAt: now,
  state: newAccount("demo_old", demoRules(oldPlan), now), markets: {}, watch: ["HL:BTC"],
});
const fail = async () => { throw Error("Offline"); };
const fakeFeed = async (url: string) => ({
  ok: true, json: async () => url.includes("src=fx") ? { time: now, pairs: { GBPUSD: [1.3, 1.3] } } : { BTC: 100000, "xyz:JPY": 150 },
}) as Response;
const desks: DemoDesk[] = [];
async function open(cloud: CloudCopy, time = () => now) {
  const desk = new DemoDesk("sample", { now: time, fetcher: fakeFeed, cloud });
  desks.push(desk);
  await desk.start(plan);
  return desk;
}
afterEach(() => {
  for (const desk of desks.splice(0)) desk.stop();
  localStorage.clear();
});
describe("verified portfolio", () => {
  it.each(["HL:xyz:NVDA", "HL:BTC", "FX:EURUSD"])("preserves %s through account entry", market => {
    const to = "/trade/demo?m=" + encodeURIComponent(market) + "&panel=portfolio";
    for (const gate of [signupPath, loginPath]) expect(authDestinationFromSearch(gate(to).split("?")[1])).toBe(to);
  });
  it("starts a new demo only after confirming no portfolio exists", async () => {
    const write = vi.fn(async (..._args: Parameters<CloudCopy["write"]>) => {});
    const d = await open({ read: async () => null, write });
    expect(d.view.save?.state.balance).toBe(100_000);
    expect(d.view.sync).toBe("saving");
    d.retrySync();
    await vi.waitFor(() => expect(d.view.sync).toBe("saved"));
    expect(write.mock.calls.at(-1)?.[2]).toBe("empty");
    expect(write.mock.calls.at(-1)?.[1]).not.toHaveProperty("pendingFrom");
    expect(readDevice("other")).toBeNull();
  });
  it("does not reset an existing challenge or replace a missing read with a new grant", async () => {
    const write = vi.fn(async () => {});
    const d = await open({ read: fail, write });
    expect(d.view.phase).toBe("unavailable");
    expect(d.view.save).toBeNull();
    expect(write).not.toHaveBeenCalled();
    const old = await open({ read: async () => seed("old"), write });
    expect(old.view.save?.plan).toEqual(oldPlan);
    expect(old.view.save?.state.balance).toBe(25000);
  });
  it("preserves unsent changes, retries against the original revision, then adopts a remote edit", async () => {
    let receive: ((s: DemoSave) => void) | undefined;
    const write = vi.fn().mockRejectedValueOnce(Error("Offline")).mockResolvedValue(undefined);
    const off = vi.fn();
    const d = await open({ read: async () => seed("base"), write, listen: (_, f) => { receive = f; return off; } });
    d.toggleWatch("FX:EURUSD");
    d.retrySync();
    await vi.waitFor(() => expect(d.view.sync).toBe("offline"));
    expect(readDevice("sample")?.pendingFrom).toBe("base");
    d.retrySync();
    await vi.waitFor(() => expect(d.view.sync).toBe("saved"));
    expect(write.mock.calls[1][2]).toBe("base");
    expect(readDevice("sample")?.pendingFrom).toBeUndefined();
    receive!({ ...seed("second-device"), watch: ["HL:ETH"] });
    expect(d.view.save?.watch).toEqual(["HL:ETH"]);
    d.stop();
    expect(off).toHaveBeenCalledOnce();
  });
  it("detects an overlapping account edit even with different device clocks", async () => {
    const write = vi.fn(async () => { throw new DemoConflict(); });
    writeDevice("sample", { ...seed("phone"), pendingFrom: "previous", updatedAt: now + 100_000 });
    const d = await open({ read: async () => seed("desktop"), write });
    expect(d.view.phase).toBe("conflict");
    expect(readDevice("sample")?.revision).toBe("phone");
    expect(write).not.toHaveBeenCalled();
    localStorage.clear();
    const d2 = await open({ read: async () => seed("desktop"), write });
    d2.toggleWatch("FX:EURUSD"); d2.retrySync();
    await vi.waitFor(() => expect(d2.view.phase).toBe("conflict"));
    expect(write).toHaveBeenCalledOnce();
  });
  it("refuses stale cross rates when one leg keeps updating", async () => {
    let t = now;
    const d = await open({ read: async () => null, write: async () => {} }, () => t);
    const fx = marketFromId("FX:GBPJPY")!;
    expect(d.quote(fx)).not.toBeNull();
    t += 91_000;
    await d.prices.refresh();
    expect(d.quote(fx)).toBeNull();
    expect(d.quote(marketFromId("HL:BTC")!)).not.toBeNull();
    await expect(d.place(fx, { side: "buy", type: "market", lots: 0.1 })).rejects.toThrow("No price");
  });
});

describe("portfolio performance", () => {
  it("excludes earlier trades and computes drawdown from each peak", () => {
    const points = performance(108, [
      { netProfit: -12, closedAt: 3 }, { netProfit: 20, closedAt: 2 }, { netProfit: 10, closedAt: 1 },
    ], 2, 4);
    expect(points.points.map(p => p.value)).toEqual([100, 120, 108, 108]);
    expect(points.drawdown).toBeCloseTo(0.10);
    expect(points.change).toBeCloseTo(0.08);
  });
  it("matches only complete benchmark bars and never fills gaps", () => {
    const candles = [100, 104, 105, 130].map((c, i) => ({ t: i * 60, o: c, h: c, l: c, c, v: 0 }));
    expect(matchedBenchmark(candles, 60, 65_000, 185_000, 1000).map(p => p.value)).toEqual([1000, 1040, 1050]);
    expect(matchedBenchmark([candles[0], candles[2]], 60, 65_000, 185_000, 1000)).toEqual([]);
    expect(matchedBenchmark(candles, 60, 65_000, 315_000, 1000)).toEqual([]);
  });
});

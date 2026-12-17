import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Deal } from "@/engine/types";
import { buildSpecs, LocalVenue, MemoryStore, StaticQuoteFeed } from "@/engine/venue";
import { dealProtectionFields, dealToTradeRecord, tradeRecordId } from "@/engine/ledger";
import { mapClosedTrade, tradeDetails, type Trade } from "@/lib/tradingData";
import { formatPrice, NOT_RECORDED, tradeDetailSections } from "@/lib/tradeDetail";
import { FOREX_PAIRS } from "@/trade-access/instruments";

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
// The Trades page reads the signed-in user for its account picker; signed out here, so it shows the main account only.
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/hooks/use-trading-data", () => ({ useTradingData: () => mocks.data }));
import Trades from "@/pages/dashboard/Trades";

const T0 = Date.parse("2026-11-04T10:00:00Z"); // Wednesday, market open
const deal = (over: Partial<Deal> = {}): Deal => ({
  id: "d1", positionId: "p1", symbol: "EURUSD", side: "buy", lots: 1, entryPrice: 1.08, exitPrice: 1.0825,
  openedAt: T0, closedAt: T0 + 95 * 60_000, grossProfit: 250, commission: 7, swap: -1.2, netProfit: 241.8, reason: "take_profit", ...over,
});
const rows = (t: Trade) => Object.fromEntries(tradeDetailSections(t).flatMap(s => s.rows).map(r => [r.label, r]));

describe("engine deals carry stop loss / take profit at close", () => {
  it("the engine puts the position's protection on the deal, after a trailing or edited stop", async () => {
    const rules = { startingBalance: 10000, dailyLossPercent: 5, maxLossPercent: 10, profitTargetPercent: 8, minTradingDays: 1, resetHourUtc: 22 };
    let now = T0;
    const venue = new LocalVenue(buildSpecs(FOREX_PAIRS, { leverage: 30, commissionPerLotPerSide: 3.5, maxLots: 50 }), new MemoryStore(), async () => rules, { maxQuoteAgeMs: 60_000 }, () => now);
    const feed = new StaticQuoteFeed();
    venue.connect(feed);
    await venue.open("acc_1");
    feed.push({ symbol: "EURUSD", bid: 1.08, ask: 1.0801, time: now });
    let snap = await venue.place("acc_1", { symbol: "EURUSD", side: "buy", type: "market", lots: 1, stopLoss: 1.078, takeProfit: 1.085 });
    const pos = snap.state.positions[0];
    now += 60_000;
    feed.push({ symbol: "EURUSD", bid: 1.0805, ask: 1.0806, time: now });
    await venue.modify("acc_1", pos.id, { stopLoss: 1.079 });
    snap = await venue.close("acc_1", pos.id);
    const closed = snap.state.history.at(-1)!;
    expect(closed).toMatchObject({ stopLoss: 1.079, takeProfit: 1.085, entryRisk: { stopLoss: 1.078, takeProfit: 1.085 } });
    // A trade without protection carries neither (never written as 0).
    snap = await venue.place("acc_1", { symbol: "EURUSD", side: "sell", type: "market", lots: 1 });
    snap = await venue.close("acc_1", snap.state.positions[0].id);
    const bare = snap.state.history.at(-1)!;
    expect("stopLoss" in bare || "takeProfit" in bare).toBe(false);
  });

  it("the ledger record keeps entry and close protection, and the dashboard reads them back", () => {
    const record = dealToTradeRecord("acc_1", deal({ entryRisk: { stopLoss: 1.078, takeProfit: 1.085, amount: 200, balance: 10000 }, stopLoss: 1.08, takeProfit: 1.085 }), { userId: "u1" }, 0.0001, T0);
    expect(record).toMatchObject({ stopLossAtEntry: 1.078, takeProfitAtEntry: 1.085, stopLossAtClose: 1.08, takeProfitAtClose: 1.085, entryPrice: 1.08, exitPrice: 1.0825 });
    expect(Object.values(record).every(v => v !== undefined)).toBe(true);
    const trade = mapClosedTrade(tradeRecordId("acc_1", "d1"), record)!;
    expect(trade.details).toEqual({ entryPrice: 1.08, exitPrice: 1.0825, grossProfit: 250, commission: 7, swap: -1.2, stopLossAtEntry: 1.078, takeProfitAtEntry: 1.085, stopLossAtClose: 1.08, takeProfitAtClose: 1.085, riskAmount: 200, positionId: "p1" });
    expect(dealProtectionFields({})).toEqual({});
    expect(dealProtectionFields({ stopLoss: Number.NaN, takeProfit: 0 })).toEqual({});
  });

  it("leaves out what a record does not carry, and reads broker field names too", () => {
    const bare = dealToTradeRecord("acc_1", deal(), { userId: "u1" }, 0.0001, T0);
    expect(bare).not.toHaveProperty("stopLossAtClose");
    expect(bare).not.toHaveProperty("takeProfitAtEntry");
    expect(tradeDetails({ openPrice: "1.2501", closePrice: 1.2533, stopLoss: 1.249, tp: 0, ticket: 88123, commission: -3.5 })).toMatchObject({ entryPrice: 1.2501, exitPrice: 1.2533, stopLossAtClose: 1.249, takeProfitAtClose: null, commission: -3.5, swap: null, positionId: "88123" });
    expect(tradeDetails({})).toMatchObject({ entryPrice: null, grossProfit: null, riskAmount: null, positionId: "" });
  });
});

describe("trade detail sections", () => {
  const engineTrade = mapClosedTrade("fynxtrade_acc_1_d1", dealToTradeRecord("acc_1", deal({ entryRisk: { stopLoss: 1.078, takeProfit: 1.085, amount: 200, balance: 10000 }, stopLoss: 1.08, takeProfit: 1.085 }), { userId: "u1" }, 0.0001, T0))!;

  it("shows prices in the pair's decimals, pip distances and a moved stop", () => {
    const r = rows(engineTrade);
    expect(r["Entry price"].value).toBe("1.08000");
    expect(r["Exit price"].value).toBe("1.08250");
    expect(r["Stop loss at entry"]).toMatchObject({ value: "1.07800", note: "20 pips from entry" });
    expect(r["Take profit at entry"]).toMatchObject({ value: "1.08500", note: "50 pips from entry" });
    expect(r["Stop loss at close"]).toMatchObject({ value: "1.08000", note: "moved 20 pips while the trade was open" });
    expect(r["Take profit at close"].note).toBeUndefined();
    expect(formatPrice("USDJPY", 150.1)).toBe(`150.${"1".padEnd((FOREX_PAIRS.find(p => p.symbol === "USDJPY")!.digits), "0")}`);
    expect(formatPrice("XAUUSD", 2380.5)).toBe("2380.5");
    expect(formatPrice("EURUSD", null)).toBe(NOT_RECORDED);
  });

  it("adds up gross, commission and swap to the net result, with the engine's commission shown as a charge", () => {
    const r = rows(engineTrade);
    expect(r["Gross profit / loss"].value).toBe("+$250.00");
    expect(r["Commission"].value).toBe("-$7.00");
    expect(r["Swap"].value).toBe("-$1.20");
    expect(r["Net profit / loss"]).toMatchObject({ value: "+$241.80", note: "gross + commission + swap" });
    expect(r["Money at risk (1R)"].value).toBe("$200.00");
    expect(r["Planned reward : risk"].value).toBe("2.50 : 1");
    expect(r["Result in R"].value).toBe("+1.21R");
  });

  it("says Not recorded instead of making numbers up", () => {
    const old = mapClosedTrade("broker-1", { symbol: "GBPUSD", type: "Sell", openTime: "2026-11-02T09:00:00Z", closeTime: "2026-11-02T10:00:00Z", netProfit: -40, lots: 0.5, status: "closed" })!;
    const r = rows(old);
    for (const label of ["Entry price", "Exit price", "Stop loss at entry", "Take profit at close", "Gross profit / loss", "Commission", "Swap", "Money at risk (1R)", "Result in R"]) expect(r[label].value).toBe(NOT_RECORDED);
    expect(r["Net profit / loss"]).toMatchObject({ value: "-$40.00", note: undefined });
  });
});

describe("Trades page: trade detail sheet", () => {
  const trade = mapClosedTrade("fynxtrade_acc_1_d1", dealToTradeRecord("acc_1", deal({ entryRisk: { stopLoss: 1.078, takeProfit: 1.085, amount: 200, balance: 10000 }, stopLoss: 1.08, takeProfit: 1.085 }), { userId: "u1" }, 0.0001, T0))!;
  const width = window.innerWidth;
  beforeEach(() => { mocks.data = { loading: false, error: "", brokerConnected: false, accountName: "Account A", hasTrades: true, trades: [trade] }; });
  afterEach(() => { cleanup(); Object.defineProperty(window, "innerWidth", { configurable: true, value: width }); });

  it("opens from a table row on larger screens and closes again", () => {
    render(<MemoryRouter><Trades /></MemoryRouter>);
    expect(screen.queryByTestId("trade-detail")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Trade details: Buy EURUSD/ }));
    const sheet = screen.getByTestId("trade-detail");
    expect(within(sheet).getByTestId("trade-detail-pnl").textContent).toBe("+$241.80");
    expect(within(sheet).getByText("1.07800")).toBeTruthy();
    expect(within(sheet).getByText("moved 20 pips while the trade was open")).toBeTruthy();
    expect(within(sheet).getByText("Take profit")).toBeTruthy(); // closed by
    expect(within(sheet).getByText("FYNX Trade")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("trade-detail")).toBeNull();
    // Clicking anywhere on the row opens it too.
    fireEvent.click(screen.getByTestId("trade-row"));
    expect(screen.getByTestId("trade-detail")).toBeTruthy();
  });

  it("opens from the trade card on phones", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    render(<MemoryRouter><Trades /></MemoryRouter>);
    fireEvent.click(within(screen.getByTestId("trade-card")).getByRole("button", { name: "Trade details" }));
    expect(within(screen.getByTestId("trade-detail")).getByText("-$7.00")).toBeTruthy();
  });
});

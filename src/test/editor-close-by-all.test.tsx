import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Quote, RuleSet } from "@/engine/types";
import { buildSpecs, LocalVenue, MemoryStore, StaticQuoteFeed } from "@/engine/venue";
import { LocalGatewayAdapter } from "@/engine/gateway";
import { FOREX_PAIRS } from "@/trade-access/instruments";

const mocks = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { userId: "u1" }, signOut: vi.fn(async () => {}) }) }));
vi.mock("@/services/funded-access", () => ({ fundedAccessCall: mocks.call }));
vi.mock("@/components/ThemeToggle", () => ({ default: () => null }));
vi.mock("@/trade-access/TvWidget", () => ({ default: ({ title }: { title: string }) => <div data-testid="tv-widget">{title}</div>, readLiveConsent: () => false, saveLiveConsent: () => {} }));
import TradeAccess from "@/trade-access/TradeAccess";

// Test values only: these prices exercise the plumbing; they are not market data.
const WED = Date.parse("2026-11-11T10:00:00Z");
const base: RuleSet = { startingBalance: 100000, dailyLossPercent: 5, maxLossPercent: 10, profitTargetPercent: 8, minTradingDays: 1, resetHourUtc: 22 };
const specs = buildSpecs(FOREX_PAIRS, { leverage: 30, commissionPerLotPerSide: 3.5, maxLots: 50 });
const q = (symbol: string, bid: number, ask: number, time: number): Quote => ({ symbol, bid, ask, time });

const account = {
  accountId: "acc-1234567890", challengeId: "ch-1", orderId: "o1", platform: "FYNX Trade", status: "active", activationStatus: "active",
  currentPhase: 1, startingBalance: 100000, balance: 100000, equity: 100000, tradingEnabled: true, tradingHoldReason: "",
  rules: { profit_target_percent: "8", daily_loss_percent: "5", max_loss_percent: "10", min_trading_days: 1 },
};

async function venueWith(orders: Array<{ side: "buy" | "sell"; lots: number; bid: number }>) {
  mocks.call.mockReset().mockImplementation(async (_n: string, d: { action: string }) => d.action === "list" ? { accounts: [account] } : account);
  const v = new LocalVenue(specs, new MemoryStore(), async () => base, { maxQuoteAgeMs: 60_000 });
  const feed = new StaticQuoteFeed(); v.connect(feed);
  feed.push(q("EURUSD", 1.08, 1.0801, Date.now()));
  await v.open(account.accountId);
  // One second apart, so "oldest first" is a real order (trades opened at the same instant have no oldest).
  for (const [i, o] of orders.entries()) {
    vi.setSystemTime(new Date(WED + (i + 1) * 1000));
    feed.push(q("EURUSD", o.bid, o.bid + 0.0001, Date.now()));
    await v.place(account.accountId, { symbol: "EURUSD", side: o.side, type: "market", lots: o.lots });
  }
  return v;
}
const renderTerminal = (v: LocalVenue) => render(<MemoryRouter initialEntries={["/trade"]}><Routes><Route path="/trade" element={<TradeAccess gateway={new LocalGatewayAdapter(v)} />} /></Routes></MemoryRouter>);
async function openEditor() {
  const positions = await screen.findByTestId("engine-positions");
  fireEvent.click((await within(positions).findAllByRole("button", { name: /Edit stop loss, take profit or volume of EURUSD/ }))[0]);
  const editor = screen.getByTestId("position-editor");
  fireEvent.click(within(editor).getByRole("button", { name: "Close by opposite trade" }));
  return within(editor).getByTestId("close-by-confirm");
}

describe("terminal: close every opposite pair from the position editor", () => {
  afterEach(cleanup);
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(WED)); });
  afterEach(() => { vi.useRealTimers(); });

  it("previews all pairs (oldest first) and closes them in one step on the server", async () => {
    // Two buys of 0.50 then two sells of 0.30 and 0.50: two pairs, then a third for the rest of the second buy.
    const v = await venueWith([
      { side: "buy", lots: 0.5, bid: 1.08 }, { side: "buy", lots: 0.5, bid: 1.08 },
      { side: "sell", lots: 0.3, bid: 1.081 }, { side: "sell", lots: 0.5, bid: 1.081 },
    ]);
    renderTerminal(v);
    const confirm = await openEditor();
    const all = within(confirm).getByTestId("close-by-all-editor");
    // Buy1 0.50 vs Sell1 0.30, Buy1 0.20 vs Sell2 0.50, Buy2 0.50 vs Sell2 0.30: 3 pairs, 0.80 lots, 0.20 BUY left.
    expect(within(all).getByTestId("close-by-all-editor-summary")).toHaveTextContent("3 pairs, 0.80 lots each way, oldest trades first");
    expect(all).toHaveTextContent("Stays open: 0.20 lots BUY");
    // Each pair gains 9 pips (bought at 1.08010, sold at 1.08100): 0.80 lots × 9 pips × $10 = $72.
    expect(all).toHaveTextContent("Result of all pairs: $72.00 before commission");
    await act(async () => { fireEvent.click(within(all).getByTestId("close-by-all-editor-button")); });
    expect(await screen.findByTestId("position-notice")).toHaveTextContent("Closed 3 opposite pairs on EURUSD (0.80 lots each way) at the entry prices: $72.00 before commission. 0.20 lots BUY stay open.");
    const snap = await v.snapshot(account.accountId);
    expect(snap.state.positions.map(p => [p.side, p.lots])).toEqual([["buy", 0.2]]);
    expect(new Set(snap.state.history.map(d => d.reason))).toEqual(new Set(["close_by"]));
    await waitFor(() => expect(within(screen.getByTestId("engine-positions")).queryAllByRole("button", { name: /Edit stop loss, take profit or volume of EURUSD/ })).toHaveLength(1));
  });

  it("is not offered when a single close by already covers it (one buy, one sell)", async () => {
    const v = await venueWith([{ side: "buy", lots: 1, bid: 1.08 }, { side: "sell", lots: 0.4, bid: 1.081 }]);
    renderTerminal(v);
    const confirm = await openEditor();
    expect(within(confirm).queryByTestId("close-by-all-editor")).toBeNull();
  });
});

describe("terminal: links to this account's trade journal", () => {
  afterEach(cleanup);
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(WED)); });
  afterEach(() => { vi.useRealTimers(); });

  it("the Account and empty History tabs open the dashboard Trades page on the same account", async () => {
    const v = await venueWith([]);
    renderTerminal(v);
    await screen.findByTestId("engine-positions");
    fireEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(await screen.findByRole("link", { name: "Open your full trade journal" })).toHaveAttribute("href", "/dashboard/trades?account=ch-1");
    fireEvent.click(screen.getByRole("tab", { name: "Account" }));
    expect(await screen.findByTestId("account-journal-link")).toHaveAttribute("href", "/dashboard/trades?account=ch-1");
  });
});

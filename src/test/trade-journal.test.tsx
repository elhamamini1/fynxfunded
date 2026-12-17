import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Trade } from "@/lib/tradingData";
import { DEFAULT_SORT, EMPTY_FILTERS, PHONE_SORTS, filterTrades, hasActiveFilters, nextSort, phoneSortId, sortTrades, summarizeTrades } from "@/lib/tradeJournal";

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
// The Trades page reads the signed-in user for its account picker; signed out here, so it shows the main account only.
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/hooks/use-trading-data", () => ({ useTradingData: () => mocks.data }));
import Trades from "@/pages/dashboard/Trades";

const trade = (over: Partial<Trade>): Trade => ({
  id: "t", accountId: "a", challengeId: "c", symbol: "EURUSD", type: "Buy", openTime: "2026-11-02T09:00:00.000Z", closeTime: "2026-11-02T10:00:00.000Z",
  lots: 1, pnl: 0, pips: 0, duration: "1h 0m", riskPercent: 0.5, rr: 2, session: "London", result: "Breakeven", ...over,
});
const trades: Trade[] = [
  trade({ id: "t1", symbol: "EURUSD", type: "Buy", pnl: 120, pips: 12, lots: 1, closeTime: "2026-11-03T10:00:00.000Z", result: "Win", session: "London" }),
  trade({ id: "t2", symbol: "GBPUSD", type: "Sell", pnl: -80, pips: -8, lots: 0.5, closeTime: "2026-11-02T15:00:00.000Z", result: "Loss", session: "New York" }),
  trade({ id: "t3", symbol: "XAUUSD", type: "Buy", pnl: 0, lots: 2, closeTime: "2026-11-01T03:00:00.000Z", result: "Breakeven", session: "Asia" }),
  trade({ id: "t4", symbol: "EURGBP", type: "Sell", pnl: 40, pips: 4, lots: 0.25, closeTime: "2026-11-04T11:00:00.000Z", result: "Win", session: "London" }),
];

afterEach(cleanup);
beforeEach(() => { mocks.data = { loading: false, error: "", brokerConnected: false, accountName: "Account A", hasTrades: true, trades }; });

describe("trade journal helpers", () => {
  it("filters by symbol, result, side and session", () => {
    expect(filterTrades(trades, { ...EMPTY_FILTERS, symbol: " eur " }).map(t => t.id)).toEqual(["t1", "t4"]);
    expect(filterTrades(trades, { ...EMPTY_FILTERS, result: "Breakeven" }).map(t => t.id)).toEqual(["t3"]);
    expect(filterTrades(trades, { ...EMPTY_FILTERS, side: "Sell", session: "London" }).map(t => t.id)).toEqual(["t4"]);
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, symbol: "  " })).toBe(false);
  });

  it("sorts newest first by default and by any numeric or text column", () => {
    expect(sortTrades(trades, DEFAULT_SORT).map(t => t.id)).toEqual(["t4", "t1", "t2", "t3"]);
    expect(sortTrades(trades, { key: "pnl", dir: "desc" }).map(t => t.id)).toEqual(["t1", "t4", "t3", "t2"]);
    expect(sortTrades(trades, { key: "symbol", dir: "asc" }).map(t => t.symbol)).toEqual(["EURGBP", "EURUSD", "GBPUSD", "XAUUSD"]);
    expect(nextSort({ key: "pnl", dir: "desc" }, "pnl")).toEqual({ key: "pnl", dir: "asc" });
    expect(nextSort({ key: "pnl", dir: "desc" }, "symbol")).toEqual({ key: "symbol", dir: "asc" });
    expect(nextSort(DEFAULT_SORT, "lots")).toEqual({ key: "lots", dir: "desc" });
  });

  it("filters by the last 7 or 30 days, counting from now", () => {
    const now = new Date("2026-11-04T12:00:00.000Z");
    const old = trade({ id: "old", closeTime: "2026-09-01T10:00:00.000Z" });
    const undated = trade({ id: "undated", closeTime: "" });
    const list = [...trades, old, undated];
    expect(filterTrades(list, { ...EMPTY_FILTERS, period: "7D" }, now).map(t => t.id)).toEqual(["t1", "t2", "t3", "t4"]);
    expect(filterTrades(list, { ...EMPTY_FILTERS, period: "30D" }, new Date("2026-09-25T12:00:00.000Z")).map(t => t.id)).toEqual(["old"]);
    expect(filterTrades(list, EMPTY_FILTERS, now)).toHaveLength(6);
    // A trade closed after "now" (clock skew) is not counted in a past window.
    expect(filterTrades(list, { ...EMPTY_FILTERS, period: "7D" }, new Date("2026-11-03T12:00:00.000Z")).map(t => t.id)).toEqual(["t1", "t2", "t3"]);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, period: "30D" })).toBe(true);
  });

  it("maps every phone sort choice back to itself and unknown sorts to custom", () => {
    for (const o of PHONE_SORTS) expect(phoneSortId(o.sort)).toBe(o.id);
    expect(phoneSortId(DEFAULT_SORT)).toBe("newest");
    expect(phoneSortId({ key: "rr", dir: "desc" })).toBe("");
  });

  it("summarises wins, losses and averages", () => {
    expect(summarizeTrades(trades)).toEqual({
      count: 4, netPnl: 80, winRate: 50, volume: 3.75, wins: 2, losses: 1, breakeven: 1,
      averageWin: 80, averageLoss: -80, largestWin: 120, largestLoss: -80,
    });
    expect(summarizeTrades([])).toMatchObject({ count: 0, winRate: 0, averageWin: 0, averageLoss: 0 });
  });
});

describe("trades page", () => {
  const rows = () => screen.getAllByRole("row").slice(1);

  it("explains the column headers and summary labels in place", async () => {
    render(<MemoryRouter><Trades /></MemoryRouter>);
    const header = screen.getAllByRole("row")[0];
    for (const term of ["lot", "pip", "risk per trade", "risk-reward ratio", "trading sessions"]) {
      expect(within(header).getByRole("button", { name: `What does "${term}" mean?` })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: 'What does "win rate" mean?' })).toBeInTheDocument();
    fireEvent.click(within(header).getByRole("button", { name: 'What does "pip" mean?' }));
    expect(await screen.findByText(/usual smallest price step/)).toBeInTheDocument();
    // Sorting still works from the label itself.
    fireEvent.click(within(header).getByRole("button", { name: "Pips" }));
    expect(within(header).getByRole("columnheader", { name: /Pips/ })).toHaveAttribute("aria-sort", "descending");
  });

  it("can show breakeven trades and updates the totals for the filter", () => {
    render(<MemoryRouter><Trades /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Filter by result"), { target: { value: "Breakeven" } });
    expect(rows()).toHaveLength(1);
    expect(screen.getByText("1 of 4")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Clear filters/ })[0]);
    expect(rows()).toHaveLength(4);
  });

  it("filters by side and session together", () => {
    render(<MemoryRouter><Trades /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Filter by side"), { target: { value: "Sell" } });
    fireEvent.change(screen.getByLabelText("Filter by session"), { target: { value: "New York" } });
    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]).getByText("GBPUSD")).toBeInTheDocument();
    expect(within(rows()[0]).getByText("-$80.00")).toBeInTheDocument();
  });

  it("sorts when a column header is clicked and announces the order", () => {
    render(<MemoryRouter><Trades /></MemoryRouter>);
    const pnl = screen.getByRole("button", { name: "P/L" });
    fireEvent.click(pnl);
    expect(pnl.closest("th")).toHaveAttribute("aria-sort", "descending");
    expect(within(rows()[0]).getByText("EURUSD")).toBeInTheDocument();
    fireEvent.click(pnl);
    expect(pnl.closest("th")).toHaveAttribute("aria-sort", "ascending");
    expect(within(rows()[0]).getByText("GBPUSD")).toBeInTheDocument();
  });

  it("shows a clear-filters action when nothing matches", () => {
    render(<MemoryRouter><Trades /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Filter by symbol"), { target: { value: "BTC" } });
    expect(screen.getByText("No trades match these filters")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Clear filters/ })).toHaveLength(2);
  });

  it("narrows the journal and totals to the chosen period", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-04T12:00:00.000Z"));
    try {
      mocks.data = { ...mocks.data, trades: [...trades, trade({ id: "old", symbol: "USDJPY", closeTime: "2026-08-01T10:00:00.000Z", pnl: 500, result: "Win" })] };
      render(<MemoryRouter><Trades /></MemoryRouter>);
      expect(rows()).toHaveLength(5);
      fireEvent.change(screen.getByLabelText("Filter by period"), { target: { value: "30D" } });
      expect(rows()).toHaveLength(4);
      expect(screen.getByText("4 of 5")).toBeInTheDocument();
      expect(screen.queryByText("USDJPY")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Export filtered CSV" })).toBeEnabled();
    } finally { vi.useRealTimers(); }
  });
});

describe("trades page on phones", () => {
  const width = window.innerWidth;
  beforeEach(() => { Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 }); });
  afterEach(() => { Object.defineProperty(window, "innerWidth", { configurable: true, value: width }); });

  it("shows one card per trade instead of the wide table", () => {
    render(<MemoryRouter><Trades /></MemoryRouter>);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const cards = screen.getAllByTestId("trade-card");
    expect(cards).toHaveLength(4);
    // Newest first, like the table.
    expect(cards.map(c => within(c).getByText(/^(EURUSD|GBPUSD|XAUUSD|EURGBP)$/).textContent)).toEqual(["EURGBP", "EURUSD", "GBPUSD", "XAUUSD"]);
    const gbp = cards[2];
    expect(gbp).toHaveAccessibleName("Sell GBPUSD, Loss, -$80.00");
    expect(within(gbp).getByText("-$80.00")).toBeInTheDocument();
    expect(within(gbp).getByText("-8 pips")).toBeInTheDocument();
    expect(within(gbp).getByText("0.5 lots")).toBeInTheDocument();
    expect(within(gbp).getByText("0.5%")).toBeInTheDocument();
    expect(within(gbp).getByText("New York session")).toBeInTheDocument();
    expect(within(gbp).getByRole("button", { name: 'What does "risk-reward ratio" mean?' })).toBeInTheDocument();
  });

  it("says when risk was not recorded and shows the result in R and how it closed", () => {
    mocks.data = { ...mocks.data, trades: [trade({ id: "x1", riskPercent: null, rr: null, rMultiple: 1.5, pnl: 150, pips: 15, result: "Win", closedBy: "Take profit", platform: "FYNX Trade" })] };
    render(<MemoryRouter><Trades /></MemoryRouter>);
    const card = screen.getByTestId("trade-card");
    expect(within(card).getAllByText("Not recorded")).toHaveLength(2);
    expect(within(card).getByText("+15 pips · +1.50R")).toBeInTheDocument();
    expect(within(card).getByText("Take profit")).toBeInTheDocument();
    expect(within(card).getByText("x1 · FYNX Trade")).toBeInTheDocument();
  });

  it("offers a sort menu in place of the column headers", () => {
    render(<MemoryRouter><Trades /></MemoryRouter>);
    const sortMenu = screen.getByLabelText("Sort trades");
    expect(sortMenu).toHaveValue("newest");
    fireEvent.change(sortMenu, { target: { value: "worst" } });
    expect(within(screen.getAllByTestId("trade-card")[0]).getByText("GBPUSD")).toBeInTheDocument();
    fireEvent.change(sortMenu, { target: { value: "symbol" } });
    expect(within(screen.getAllByTestId("trade-card")[0]).getByText("EURGBP")).toBeInTheDocument();
  });

  it("shows 20 cards at a time with a show-more button, restarting when a filter changes", () => {
    const many = Array.from({ length: 45 }, (_, i) => trade({ id: `m${i}`, closeTime: new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString() }));
    mocks.data = { ...mocks.data, trades: many };
    render(<MemoryRouter><Trades /></MemoryRouter>);
    expect(screen.getAllByTestId("trade-card")).toHaveLength(20);
    expect(screen.getByText("Showing 20 of 45 trades")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show 20 more" }));
    expect(screen.getAllByTestId("trade-card")).toHaveLength(40);
    fireEvent.click(screen.getByRole("button", { name: "Show 5 more" }));
    expect(screen.getAllByTestId("trade-card")).toHaveLength(45);
    expect(screen.queryByRole("button", { name: /more$/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Filter by side"), { target: { value: "Buy" } });
    expect(screen.getAllByTestId("trade-card")).toHaveLength(20);
  });

  it("keeps the honest empty state when nothing matches", () => {
    render(<MemoryRouter><Trades /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Filter by symbol"), { target: { value: "BTC" } });
    expect(screen.queryAllByTestId("trade-card")).toHaveLength(0);
    expect(screen.getByText("No trades match these filters")).toBeInTheDocument();
  });
});

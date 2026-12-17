import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Trade } from "@/lib/tradingData";
import type { Challenge } from "@/services/types";

let n = 0;
const trade = (challengeId: string, accountId: string, symbol: string, closeTime: string, pnl: number): Trade => ({
  id: `t${n++}`, accountId, challengeId, symbol, type: "Buy", openTime: closeTime, closeTime,
  lots: 0.5, pnl, pips: 0, duration: "1h", riskPercent: null, rr: null, session: "London", result: pnl > 0 ? "Win" : "Loss",
});
const challenge = (challengeId: string, over: Partial<Challenge>): Challenge => ({
  challengeId, userId: "u1", orderId: `o-${challengeId}`, name: "Challenge", phase: "2-phase", accountSize: 10000, style: "standard",
  status: "active", startDate: "2026-11-01T00:00:00Z", ...over,
} as Challenge);

const mocks = vi.hoisted(() => ({
  challenges: [] as Challenge[],
  accounts: [] as Array<Record<string, unknown>>,
  trades: [] as Trade[],
  asked: [] as Array<string | undefined>,
  failChallenges: false,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { userId: "u1" } }) }));
vi.mock("@/hooks/use-trading-data", async () => {
  const actual = await import("@/lib/tradingData");
  return {
    useTradingData: (challengeId?: string) => {
      mocks.asked.push(challengeId);
      // The real selection over the same records the hook would read.
      const docs = mocks.challenges.map(c => ({ ...c, id: c.challengeId }));
      const accounts = mocks.accounts.map(a => ({ ...a, id: a.accountId }));
      return { ...actual.selectTradingData(accounts, docs, mocks.trades, challengeId), loading: false, error: "" };
    },
  };
});
vi.mock("@/services/database", () => ({ dataService: { getChallenges: async () => { if (mocks.failChallenges) throw new Error("offline"); return mocks.challenges; } } }));
import Trades from "@/pages/dashboard/Trades";

afterEach(() => { cleanup(); mocks.asked = []; mocks.failChallenges = false; });

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname}{l.search}</p>;
}
const renderAt = (url: string) => render(<MemoryRouter initialEntries={[url]}><Routes><Route path="/dashboard/trades" element={<><Trades /><Where /></>} /></Routes></MemoryRouter>);

function seed() {
  mocks.challenges = [
    challenge("ch-old", { name: "$25K 2-Phase", status: "failed", accountSize: 25000, accountReference: "FX-OLD-25", startDate: "2026-08-01T00:00:00Z" }),
    challenge("ch-funded", { name: "$100K 2-Phase", status: "funded", accountSize: 100000, accountReference: "FX-MAIN-100", brokerAccountId: "mt5-1", startDate: "2026-09-01T00:00:00Z" }),
    challenge("ch-trade", { name: "$50K 1-Phase", status: "active", accountSize: 50000, accountReference: "FT-50", brokerAccountId: "ft-1", startDate: "2026-11-20T00:00:00Z" }),
  ];
  mocks.accounts = [
    { accountId: "mt5-1", challengeId: "ch-funded", platform: "MetaTrader 5", status: "active" },
    { accountId: "ft-1", challengeId: "ch-trade", platform: "FYNX Trade", status: "active" },
  ];
  mocks.trades = [
    trade("ch-funded", "mt5-1", "EURUSD", "2026-12-01T10:00:00Z", 200), trade("ch-funded", "mt5-1", "GBPUSD", "2026-12-02T10:00:00Z", -50),
    trade("ch-trade", "ft-1", "USDJPY", "2026-12-03T10:00:00Z", 75),
  ];
}
const tradeCount = () => within(screen.getByText("Trades", { selector: "p" }).closest(".premium-card") as HTMLElement).getByText(/^\d/);

describe("dashboard Trades: choose the account", () => {
  it("shows the main account's journal by default and switches, keeping the account in the address", async () => {
    seed();
    renderAt("/dashboard/trades");
    const picker = await screen.findByTestId("trades-account");
    expect(picker).toHaveValue("ch-funded");
    expect(within(picker).getAllByRole("option").map(o => o.textContent)).toEqual(["FX-MAIN-100 · $100,000 · Funded", "FT-50 · $50,000 · In evaluation", "FX-OLD-25 · $25,000 · Ended"]);
    expect(screen.getByText(/Recorded closed trades · \$100K 2-Phase/)).toBeInTheDocument();
    expect(tradeCount()).toHaveTextContent("2");

    fireEvent.change(picker, { target: { value: "ch-trade" } });
    expect(await screen.findByText(/Recorded closed trades · \$50K 1-Phase/)).toBeInTheDocument();
    expect(tradeCount()).toHaveTextContent("1");
    expect(screen.getAllByText("USDJPY").length).toBeGreaterThan(0);
    expect(screen.queryByText("EURUSD")).toBeNull();
    expect(screen.getByTestId("where")).toHaveTextContent("/dashboard/trades?account=ch-trade");
    expect(mocks.asked.at(-1)).toBe("ch-trade");
  });

  it("clears the previous account's filters when switching", async () => {
    seed();
    renderAt("/dashboard/trades");
    const picker = await screen.findByTestId("trades-account");
    fireEvent.change(screen.getByPlaceholderText("Filter by symbol..."), { target: { value: "GBP" } });
    expect(tradeCount()).toHaveTextContent("1 of 2");
    fireEvent.change(picker, { target: { value: "ch-trade" } });
    expect(await screen.findByText(/Recorded closed trades · \$50K 1-Phase/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Filter by symbol...")).toHaveValue("");
    expect(tradeCount()).toHaveTextContent("1");
  });

  it("opens straight on the account named in the link, and asks to choose for an unknown one", async () => {
    seed();
    renderAt("/dashboard/trades?account=ch-trade");
    expect(await screen.findByTestId("trades-account")).toHaveValue("ch-trade");
    cleanup();
    renderAt("/dashboard/trades?account=someone-else");
    const picker = await screen.findByTestId("trades-account");
    expect(picker).toHaveValue("");
    expect(within(picker).getAllByRole("option")[0]).toHaveTextContent("Choose an account");
  });

  it("shows no picker with a single account, or when the account list cannot be read", async () => {
    seed();
    mocks.challenges = mocks.challenges.slice(1, 2);
    renderAt("/dashboard/trades");
    expect(await screen.findByText(/Recorded closed trades · \$100K 2-Phase/)).toBeInTheDocument();
    await new Promise(r => setTimeout(r, 10));
    expect(screen.queryByTestId("trades-account")).toBeNull();
    cleanup();
    seed(); mocks.failChallenges = true;
    renderAt("/dashboard/trades");
    expect(await screen.findByText(/Recorded closed trades · \$100K 2-Phase/)).toBeInTheDocument();
    await new Promise(r => setTimeout(r, 10));
    expect(screen.queryByTestId("trades-account")).toBeNull();
  });
});

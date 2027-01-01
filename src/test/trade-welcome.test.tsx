import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/components/ThemeToggle", () => ({ default: () => null }));
import TradeWelcome from "@/pages/TradeWelcome";
import EcosystemSwitch from "@/components/EcosystemSwitch";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false }))));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const show = () => render(<MemoryRouter initialEntries={["/trade"]}><TradeWelcome /></MemoryRouter>);

describe("FYNXnews Trade welcome page", () => {
  it("sends every demo button to the demo terminal", () => {
    show();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Every market. One terminal.");
    const buttons = screen.getAllByRole("link", { name: /^(Start free demo|Free demo|Open a demo account|Demo account)$/ }).filter(b => b.getAttribute("href") !== "#demo");
    expect(buttons.length).toBeGreaterThanOrEqual(4);
    buttons.forEach(b => expect(b).toHaveAttribute("href", "/trade/demo"));
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login?next=%2Ftrade%2Fdemo");
    expect(screen.getByRole("link", { name: "Funded terminal" })).toHaveAttribute("href", "/trade/access");
  });

  it("shows real prices on the board and none when the source fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ time: 1_800_000_000_000, markets: [{ id: "HL:xyz:GOLD", price: 4123.5, change: -1.25, line: [4170, 4150, 4123.5] }, { id: "HL:BTC", price: 90000, change: null, line: [1, 2] }, { id: "HL:other", price: 1, change: 1, line: [1, 2] }] }) })));
    show();
    const board = screen.getByTestId("market-board");
    // Gold is the only market with a complete answer, so it takes the stage; the others only link to their chart.
    expect(await within(board).findByText("4,123.50")).toBeInTheDocument();
    expect(within(board).getByRole("link", { name: "Open GOLD chart" })).toHaveAttribute("href", "/trade/charts?m=HL%3Axyz%3AGOLD");
    expect(within(board).getByRole("button", { name: /GOLD/ })).toHaveTextContent("down 1.25%");
    expect(within(board).queryByText("90,000.00")).toBeNull();
    expect(within(board).getAllByText("Open chart")).toHaveLength(7);
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false })));
    show();
    await Promise.resolve();
    expect(within(screen.getByTestId("market-board")).getAllByText("Open chart")).toHaveLength(8);
    expect(screen.queryByTestId("what-if")).toBeNull();
  });

  it("works out a pretend trade from the real line", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ time: 1_800_000_000_000, markets: [{ id: "HL:BTC", price: 110, change: 10, line: [100, 125, 110] }] }) })));
    show();
    const text = await screen.findByTestId("what-if"), entry = screen.getByLabelText(/Entry time/);
    fireEvent.change(entry, { target: { value: "0" } });
    expect(text).toHaveTextContent("+$100.00");
    fireEvent.click(screen.getByRole("button", { name: "$10,000" }));
    expect(text).toHaveTextContent("+$1,000.00");
    fireEvent.click(screen.getByRole("button", { name: "$1,000" }));
    fireEvent.click(screen.getByRole("button", { name: "sell" }));
    expect(text).toHaveTextContent("−$100.00");
    fireEvent.change(entry, { target: { value: "1" } });
    expect(text).toHaveTextContent("+$120.00");
  });

  it("lets visitors try the terminal and finds the stop for their risk", () => {
    show();
    fireEvent.change(screen.getByLabelText("The most you can lose"), { target: { value: "70" } });
    expect(screen.getByText("87,723.64")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Read the market" }));
    expect(screen.getByRole("tab", { name: "Read the market" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Draw, measure, replay")).toBeInTheDocument();
  });

  it("lists every kind of market and finds one by name", () => {
    show();
    const groups = screen.getByTestId("market-groups");
    expect(within(groups).getAllByRole("heading").map(h => h.textContent)).toEqual(["Forex", "Stocks", "Indices", "Commodities", "Crypto", "Tokens"]);
    fireEvent.change(screen.getByLabelText("Find a market"), { target: { value: "gbp/jpy" } });
    expect(within(screen.getByRole("search")).getByRole("link", { name: /GBP\/JPY/ })).toHaveAttribute("href", "/trade/charts?m=FX%3AGBPJPY");
  });

  it("shows live session status for the four centres", () => {
    show();
    const strip = screen.getByTestId("session-strip");
    for (const city of ["Sydney", "Tokyo", "London", "New York"]) expect(strip).toHaveTextContent(city);
  });

  it("is honest about what is open and what is not", () => {
    show();
    expect(screen.getByText("Free with a verified FYNX login. Funded trading is paused.")).toBeInTheDocument();
    expect(screen.getByText(/Trading on FYNX Funded accounts is not open yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Do I need to download anything?" }));
    expect(screen.getByText(/runs in your web browser/)).toBeInTheDocument();
    expect(screen.queryByText(/Trading on FYNX Funded accounts is not open yet/)).toBeNull();
    expect(screen.getByRole("link", { name: /partnership/ })).toHaveAttribute("href", expect.stringContaining("mailto:support@fynxfunded.com"));
  });
});

describe("ecosystem switch", () => {
  it("links FYNXnews Trade and marks the current platform", () => {
    render(<MemoryRouter initialEntries={["/trade"]}><EcosystemSwitch /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "FYNX Ecosystem" }));
    expect(screen.getByText("FYNXnews Trade").closest("[aria-current]")).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /FYNX Funded/ })).toHaveAttribute("href", "/");
  });
});

import { TRADING_CENTRES, centreStatus, formatMinutes } from "@/trade-access/sessions";
import { openSpans } from "@/pages/trade-welcome/open-spans";
describe("trading centre hours", () => {
  it("puts business hours on the visitor's clock and splits them at midnight", () => {
    const tokyo = TRADING_CENTRES.find(t => t.id === "tokyo")!;
    // Visitor at 07:00 in Boise while Tokyo reads 23:00: 09:00 to 18:00 in Tokyo is 17:00 to 02:00 here.
    expect(openSpans(tokyo, "23:00", 420)).toEqual([[0, 120], [1020, 1440]]);
    expect(openSpans(TRADING_CENTRES.find(t => t.id === "london")!, "14:00", 420)).toEqual([[60, 600]]);
  });
  const c = (id: string) => TRADING_CENTRES.find(t => t.id === id)!;
  it("uses local time with daylight saving", () => {
    // Wed 4 Nov 2026 14:30 UTC = 14:30 London (GMT), 09:30 New York (EST)
    const now = new Date("2026-11-04T14:30:00Z");
    expect(centreStatus(c("london"), now)).toMatchObject({ open: true, localTime: "14:30", minutesToChange: 150 });
    expect(centreStatus(c("new-york"), now)).toMatchObject({ open: true, localTime: "09:30", minutesToChange: 450 });
    expect(centreStatus(c("tokyo"), now)).toMatchObject({ open: false, localTime: "23:30", minutesToChange: null });
    // July: London on BST (UTC+1)
    expect(centreStatus(c("london"), new Date("2026-07-01T07:30:00Z"))).toMatchObject({ open: true, localTime: "08:30" });
  });
  it("counts down to the opening on the same day and is closed at weekends", () => {
    expect(centreStatus(c("london"), new Date("2026-11-04T07:15:00Z"))).toMatchObject({ open: false, minutesToChange: 45 });
    expect(centreStatus(c("london"), new Date("2026-11-07T12:00:00Z"))).toMatchObject({ open: false, minutesToChange: null });
    expect(formatMinutes(45)).toBe("45m");
    expect(formatMinutes(150)).toBe("2h 30m");
  });
});

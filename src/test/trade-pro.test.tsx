import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/firebase", () => ({ db: null, auth: null }));
import { flow, readBook, readTrades, subscribeBook } from "@/trade-chart/book";
import { adx, cci, cleanIndicators, donchian, hma, INDICATORS, mfi, obv, pivots, previousDay, psar, roc, volumeProfile, williams, wma } from "@/trade-chart/indicators";
import { brightness, cleanLook, colorsOf, contrast, defaultLook, PALETTES, pnlColors } from "@/trade-chart/palettes";
import { readLook, readPrefs, saveLook, savePrefs } from "@/trade-chart/prefs";
import type { Candle } from "@/trade-chart/types";
import { byDay, figures, monthGrid, needsBreak, takeaways } from "@/trade-demo/insights";
import { cleanLearning, emptyLearning, finishLesson, finishRound, todayOf, week, writeNote } from "@/trade-demo/learning";
import { feed, LESSONS } from "@/trade-demo/lessons";
import { HIDDEN, judge, makeRound, play, SEEN, type Round } from "@/trade-demo/rounds";
import SetupWizard from "@/trade-demo/SetupWizard";
import { demoRules, nextPhase, validPlan, type DemoPlan } from "@/trade-demo/specs";
import { joined } from "@/pages/trade-welcome/stage";

afterEach(() => { cleanup(); localStorage.clear(); });
const c = (t: number, o: number, h: number, l: number, cl: number, v = 1): Candle => ({ t, o, h, l, c: cl, v });

describe("chart colors", () => {
  it("keeps profit and loss readable and different in every theme, dark and light", () => {
    for (const p of PALETTES) for (const dark of [true, false]) {
      const x = pnlColors({ ...defaultLook(), palette: p.id }, dark), panel = dark ? "#0d0d0d" : "#fcfcfc";
      for (const [color, ink] of [[x.gain, x.gainInk], [x.loss, x.lossInk]]) { expect(contrast(color, panel)).toBeGreaterThanOrEqual(4.5); expect(contrast(color, ink)).toBeGreaterThanOrEqual(4.5); }
      expect(x.gain).not.toBe(x.loss);
    }
  });
  it("draws candles that stand out from the background", () => {
    for (const p of PALETTES) for (const dark of [true, false]) { const k = colorsOf({ ...defaultLook(), palette: p.id }, dark); expect(contrast(k.up, k.bg)).toBeGreaterThan(2.5); expect(contrast(k.down, k.bg)).toBeGreaterThan(2.5); expect(contrast(k.text, k.bg)).toBeGreaterThanOrEqual(4.5); }
  });
  it("puts dark text on a light background the trader chose", () => {
    const k = colorsOf({ ...defaultLook(), custom: { bg: "#fffbe6", up: "#123456" } }, true);
    expect(k).toMatchObject({ bg: "#fffbe6", up: "#123456", upWick: "#123456" }); expect(brightness(k.strong)).toBeLessThan(0.1);
  });
  it("repairs saved looks and shares them with every chart", () => {
    expect(cleanLook({ palette: "nope", custom: { up: "red", down: "#ABCDEF", other: "#000000" }, text: 99, grid: "x" })).toEqual({ ...defaultLook(), custom: { down: "#abcdef" } });
    savePrefs({ ...readPrefs(1), timeframe: "4H" }, 1); saveLook({ ...defaultLook(), palette: "navy" });
    expect(readLook().palette).toBe("navy"); expect(readPrefs(1)).toMatchObject({ timeframe: "4H", look: { palette: "navy" } }); expect(readPrefs().timeframe).toBe("15m");
  });
});

describe("new indicators", () => {
  const bars = Array.from({ length: 120 }, (_, i) => { const p = 100 + Math.sin(i / 6) * 5 + i * 0.1; return c(i * 3600, p, p + 1, p - 1, p + 0.4, 10 + (i % 7)); }), up = Array.from({ length: 60 }, (_, i) => c(i * 60, 10 + i, 11.5 + i, 9.5 + i, 11 + i, 5));
  it("matches hand-worked values", () => {
    expect(wma([1, 2, 3], 3)[2]).toBeCloseTo(14 / 6); expect(roc([100, 110], 1)).toEqual([null, 10.000000000000009]);
    expect(obv([c(0, 1, 1, 1, 1, 5), c(1, 1, 2, 1, 2, 3), c(2, 2, 2, 1, 1, 4)])).toEqual([0, 3, -1]);
    const d = donchian([c(0, 1, 3, 1, 2), c(1, 2, 5, 2, 4)], 2); expect([d.upper[1], d.lower[1], d.mid[1]]).toEqual([5, 1, 3]);
    expect(williams([c(0, 1, 10, 0, 10)], 1)[0]).toBe(0);
  });
  it("reads a clean uptrend as strong", () => {
    const a = adx(up, 14); expect(a.adx[59]!).toBeGreaterThan(90); expect(a.plus[59]!).toBeGreaterThan(a.minus[59]!);
    const s = psar(up, 0.02, 0.2); expect(s.up[59]).toBe(true); expect(s.value[59]!).toBeLessThan(up[59].l); expect(mfi(up, 14)[59]).toBe(100); expect(cci(up, 20)[59]!).toBeGreaterThan(100);
  });
  it("uses only whole days for yesterday's levels", () => {
    const p = previousDay(bars), v = pivots(bars); expect(p.high[30]).toBeNull(); expect(p.high[50]).toBeCloseTo(Math.max(...bars.slice(24, 48).map(b => b.h))); expect(v[1][50]!).toBeGreaterThan(v[0][50]!); expect(v[2][50]!).toBeLessThan(v[0][50]!);
  });
  it("spreads all volume over the profile", () => {
    const p = volumeProfile(bars, 30)!; expect(p.rows.reduce((t, r) => t + r.v, 0)).toBeCloseTo(bars.reduce((t, b) => t + b.v, 0)); expect(p.area[0]).toBeLessThanOrEqual(p.poc); expect(p.area[1]).toBeGreaterThanOrEqual(p.poc); expect(volumeProfile([c(0, 1, 1, 1, 1)], 10)).toBeNull();
  });
  it("keeps every line as long as the bars and every default valid", () => {
    for (const s of [hma(bars.map(b => b.c), 21), adx(bars, 14).adx, psar(bars, 0.02, 0.2).value, cci(bars, 20)]) expect(s).toHaveLength(120);
    expect(cleanIndicators(INDICATORS.slice(0, 12).map(i => ({ id: i.kind, kind: i.kind, params: i.params.map(p => p.value), color: i.color })))).toHaveLength(12);
  });
});

describe("order book", () => {
  it("adds up each side and skips broken rows", () => {
    const b = readBook({ time: 5, levels: [[{ px: "100", sz: "2" }, { px: "99", sz: "x" }, { px: "98", sz: "1" }], [{ px: "101", sz: "4" }]] })!;
    expect(b.bids.map(l => [l.price, l.total])).toEqual([[100, 2], [98, 3]]); expect(readBook({ levels: [[], []] })).toBeNull(); expect(readBook(null)).toBeNull();
  });
  it("splits recent trades into bought and sold", () => {
    const t = readTrades([{ px: "10", sz: "3", side: "B", time: 1000, tid: 1 }, { px: "10", sz: "1", side: "A", time: 1000, tid: 2 }, { px: "0", sz: "1", side: "A", time: 1 }]);
    expect(flow(t, 2000, 5000)).toEqual({ buy: 30, sell: 10, share: 0.75 }); expect(flow(t, 99_000, 5000).share).toBeNull();
  });
  it("listens to one market and stops when asked", () => {
    const sent: string[] = [], made: any[] = []; class S { readyState = 1; onopen: any; onmessage: any; onclose: any; constructor() { made.push(this); } send(s: string) { sent.push(s); } close() { this.onclose?.(); } }
    const book = vi.fn(), stop = subscribeBook("BTC", { onBook: book, onTrades: vi.fn(), onState: vi.fn() }, S as never); made[0].onopen();
    expect(sent.map(s => JSON.parse(s).subscription)).toEqual([{ type: "l2Book", coin: "BTC" }, { type: "trades", coin: "BTC" }]);
    const levels = [[{ px: "1", sz: "1" }], [{ px: "2", sz: "1" }]]; made[0].onmessage({ data: JSON.stringify({ channel: "l2Book", data: { coin: "ETH", levels } }) }); expect(book).not.toHaveBeenCalled();
    made[0].onmessage({ data: JSON.stringify({ channel: "l2Book", data: { coin: "BTC", levels } }) }); expect(book).toHaveBeenCalledTimes(1); stop(); expect(made).toHaveLength(1);
  });
});

describe("programs and phases", () => {
  it("uses the published rules of the chosen program and phase", () => {
    expect(demoRules({ size: 100_000, mode: "challenge", program: "1-phase" })).toMatchObject({ profitTargetPercent: 10, dailyLossPercent: 4, maxLossPercent: 8 });
    expect(demoRules({ size: 100_000, mode: "challenge", program: "3-phase", phase: 3 })).toMatchObject({ profitTargetPercent: 4, maxLossPercent: 12 });
    expect(demoRules({ size: 100_000, mode: "challenge" })).toMatchObject({ profitTargetPercent: 8 });
  });
  it("moves to the next phase and stops after the last", () => {
    const p: DemoPlan = { size: 25_000, mode: "challenge", program: "2-phase", phase: 1, risk: 1 }, two = nextPhase(p)!; expect(two).toMatchObject({ phase: 2, size: 25_000, risk: 1 }); expect(nextPhase(two)).toBeNull(); expect(nextPhase({ size: 25_000, mode: "free" })).toBeNull();
  });
  it("accepts old plans and refuses broken ones", () => {
    expect(validPlan({ size: 5000, mode: "free" })).toBe(true); expect(validPlan({ size: 5000, mode: "challenge", program: "1-phase", phase: 2 })).toBe(false); expect(validPlan({ size: 5000, mode: "free", risk: 50 })).toBe(false); expect(validPlan({ size: 5000, mode: "free", style: "x" })).toBe(false);
  });
  it("asks for size, program, style and risk before it starts", () => {
    const start = vi.fn(); render(<SetupWizard onStart={start} />); const next = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^\$25K/ })); next(); fireEvent.click(screen.getByRole("button", { name: /^3-phase/ })); next(); fireEvent.click(screen.getByRole("button", { name: /^Swing/ })); next(); fireEvent.click(screen.getByRole("button", { name: "0.5%" })); expect(screen.getByText("$125")).toBeInTheDocument(); next();
    expect(screen.getByText("3-phase, phase 1 of 3")).toBeInTheDocument(); expect(screen.getByText("6% ($1,500)")).toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: "Start demo trading" }));
    expect(start).toHaveBeenCalledWith({ size: 25_000, mode: "challenge", program: "3-phase", phase: 1, style: "swing", risk: 0.5 });
  });
});

describe("learning", () => {
  const T = Date.parse("2027-01-01T12:00:00Z");
  it("counts a lesson once and keeps the days", () => {
    let l = finishLesson(emptyLearning(), "stop", T); l = finishLesson(l, "stop", T + 1); l = finishRound(l, true, 2, T); expect(l).toMatchObject({ done: ["stop"], rounds: { played: 1, good: 1, r: 2 } }); expect(todayOf(l, T)).toMatchObject({ lessons: 1, rounds: 1, notes: 0 });
    expect(todayOf(l, T + 86_400_000).lessons).toBe(0); expect(week(l, T).map(d => d.on)).toEqual([false, false, false, false, false, false, true]);
  });
  it("saves, changes and removes notes, and repairs damaged ones", () => {
    let l = writeNote(emptyLearning(), "d1", { text: "ok", tags: ["Planned"] }, T); l = writeNote(l, "d1", { text: "better", tags: [] }, T); expect(l.today.notes).toBe(1); expect(writeNote(l, "d1", { text: " ", tags: [] }, T).notes).toEqual({});
    expect(cleanLearning({ notes: { a: { text: "x", tags: ["Planned", "bad"], mood: "no" }, b: 4 }, done: ["q", "q", 3], rounds: { r: "x" } })).toMatchObject({ notes: { a: { text: "x", tags: ["Planned"] } }, done: ["q"], rounds: { played: 0, r: 0 } }); expect(cleanLearning(null)).toEqual(emptyLearning());
  });
  it("has sound lessons and shows the basics first, finished ones last", () => {
    expect(new Set(LESSONS.map(l => l.id)).size).toBe(LESSONS.length); for (const l of LESSONS) { expect(new Set(l.answers).size).toBe(3); expect(l.path.length).toBeGreaterThan(3); }
    const f = feed(["buy-sell"], "swing"); expect(f[0].id).toBe("spread"); expect(f[1].id).toBe("overnight"); expect(f.at(-1)!.id).toBe("buy-sell");
  });
  it("plays a round bar by bar and counts the stop first", () => {
    const flat = Array.from({ length: SEEN }, (_, i) => c(i, 100, 101, 99, 100)), r = (later: Candle[]): Round => ({ bars: [...flat, ...later], entry: 100, risk: 3 });
    expect(play(r([c(0, 100, 107, 96, 100)]), "buy")).toMatchObject({ r: -1, end: "stop" }); expect(play(r([c(0, 100, 102, 99, 102), c(1, 102, 107, 101, 106)]), "buy")).toEqual({ r: 2, bars: 2, end: "target" }); expect(play(r([c(0, 100, 101, 98, 98.5)]), "sell")).toMatchObject({ r: 0.5, end: "time" });
    expect(judge(r([c(0, 100, 101, 99, 100)]), "wait").good).toBe(true); expect(judge(r([c(0, 100, 107, 99, 106)]), "wait").good).toBe(false);
    expect(makeRound(flat, 0.5)).toBeNull(); expect(makeRound(Array.from({ length: SEEN + HIDDEN + 5 }, (_, i) => c(i, 100, 101, 99, 100)), 0.99)!.bars).toHaveLength(SEEN + HIDDEN);
  });
});

describe("journal insights", () => {
  const H = 3_600_000, T = Date.parse("2026-12-15T12:00:00Z"), deal = (i: number, netProfit: number, hold = H, extra = {}) => ({ id: `d${i}`, symbol: "BTC", side: "buy" as const, netProfit, openedAt: T + i * 24 * H - hold, closedAt: T + i * 24 * H, reason: "manual" as const, entryRisk: { stopLoss: 1, amount: 100, balance: 1000 }, ...extra });
  it("lays a month out from Monday and adds up each trading day", () => {
    const g = monthGrid(2026 * 12 + 11); expect(g[0].slice(0, 2)).toEqual([null, Date.UTC(2026, 11, 1) / 86_400_000]); expect(g.flat().filter(d => d !== null)).toHaveLength(31); expect(g.every(w => w.length === 7)).toBe(true);
    expect([...byDay([deal(0, 10), deal(0, -4)]).values()]).toEqual([expect.objectContaining({ net: 6, trades: 2 })]);
  });
  it("works out averages, R and the longest losing run", () => { expect(figures([deal(0, 200), deal(1, -100), deal(2, -100)])).toMatchObject({ expectancy: 0, averageWin: 200, averageLoss: -100, averageR: 0, longestLosing: 2 }); expect(figures([]).expectancy).toBeNull(); });
  it("speaks only when there are enough trades", () => {
    const list = [deal(0, 50), deal(1, 60), deal(2, -80, 9 * H), deal(3, -90, 9 * H), deal(4, 40)]; expect(takeaways(list.slice(0, 3), {}, s => s, String)).toEqual([]);
    expect(takeaways(list, { d2: { text: "", tags: ["Too big"] }, d3: { text: "", tags: ["Too big"] } }, s => s, n => `$${n}`).join(" ")).toMatch(/hold losing trades for 9.0 h and winners for 1\.0 h.*“Too big” lost \$170/);
  });
  it("suggests a break after three quick losses, not after three spread over days", () => { const near = [1, 2, 3].map(i => ({ ...deal(0, -5), id: `x${i}`, closedAt: T - i * 60_000 })); expect(needsBreak(near, T)).toBe(true); expect(needsBreak([deal(-3, -5), deal(-2, -5), deal(-1, -5)], T)).toBe(false); });
});

it("joins half-hour prices into candles without gaps", () => { expect(joined([1, 3, 2, 5, 4], 2)).toEqual([[1, 3, 1, 2], [2, 5, 2, 4]]); });

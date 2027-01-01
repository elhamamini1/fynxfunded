import { afterEach, describe, expect, it, vi } from "vitest";
import { ChartEngine } from "@/trade-chart/engine";
import { INDICATORS } from "@/trade-chart/indicators";
import { ink, orderPattern, pens, textOn } from "@/trade-chart/ink";
import { CHART_TYPES } from "@/trade-chart/types";
import { defaultLook } from "@/trade-chart/palettes";
import { TOOLS } from "@/trade-chart/drawings";

const neutral = (value: string) => /^#([a-f\d]{2})\1\1([a-f\d]{2})?$/i.test(value)
  || /^rgba\((\d+),\1,\1,[.\d]+\)$/.test(value);

// Record the paint values that actually reach both canvases. Reusing old
// user-selected drawing colors here protects against a canvas-only regression.
function recordChart() {
  const colors = new Set<string>(), patterns = new Set<string>();
  let hollow = 0, blocks = 0;
  const ctx = new Proxy({
    measureText: (s: string) => ({ width: s.length * 6 }),
    setLineDash: (dash: number[]) => patterns.add(dash.join(",")),
    createLinearGradient: () => ({ addColorStop: (_: number, value: string) => colors.add(value) }),
    strokeRect: () => { hollow++; }, fillRect: () => { blocks++; },
  }, {
    get: (target, prop) => Reflect.get(target, prop) ?? (() => {}),
    set(target, prop, value) {
      if ((prop === "fillStyle" || prop === "strokeStyle") && typeof value === "string") colors.add(value);
      return Reflect.set(target, prop, value);
    },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  const host = document.createElement("div");
  vi.spyOn(host, "getBoundingClientRect").mockReturnValue({ width: 870, height: 670 } as DOMRect);
  let next: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { next = cb; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const engine = new ChartEngine(host);
  return { engine, colors, patterns, paint: () => { next?.(1); }, candles: () => ({ hollow, blocks }) };
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("FYNXnews Trade chart rendering", () => {
  it("uses distinct stop, target and order patterns and readable neutral labels", () => {
    expect(new Set(Object.values(orderPattern).map(d => d.join(","))).size).toBe(4);
    for (const pen of pens) {
      expect(textOn(ink(pen.id, true))).toBe("#000000");
      expect(textOn(ink(pen.id, false))).toBe("#ffffff");
    }
  });
  it.each([true, false])("renders candles, indicators, orders and saved annotations without hue (dark %s)", dark => {
    const { engine, colors, patterns, paint, candles } = recordChart();
    try {
      engine.setLook({ ...defaultLook(), palette: "mono" });
      engine.setTheme(dark);
      engine.setData(Array.from({ length: 110 }, (_, i) => ({
        t: 1700000000 + i * 900, v: 500 + i, l: 96, h: 104, o: 100, c: i % 2 ? 102 : 98,
      })), { tf: "15m" });
      engine.setIndicators(INDICATORS.map(spec => ({
        id: spec.kind, kind: spec.kind, params: spec.params.map(p => p.value), color: "#e600ab",
      })));
      engine.setLines((["entry", "stop", "target", "order"] as const).map((tone, i) =>
        ({ id: tone, label: tone, tone, price: 99 + i, drag: true })));
      engine.setDrawings(TOOLS.map(({ id }) => ({
        id, tool: id, color: "#0e86ff", width: 2, text: "Note",
        points: [{ t: 1700063000, p: 100 }, { t: 1700090000, p: 102 }, { t: 1700072000, p: 98 }],
      })));
      for (const { id } of CHART_TYPES) { engine.setType(id); paint(); }
      expect(candles().hollow).toBeGreaterThan(10);
      expect(candles().blocks).toBeGreaterThan(10);
      expect(colors.size).toBeGreaterThan(8);
      expect([...colors].filter(c => !neutral(c))).toEqual([]);
      for (const d of Object.values(orderPattern)) expect(patterns.has(d.join(","))).toBe(true);
    } finally { engine.destroy(); }
  });
});

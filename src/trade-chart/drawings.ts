import { TF_SECONDS, type Anchor, type Candle, type Drawing, type Timeframe, type ToolId } from "./types";

/** Drawing tools: definitions, time/position maths, hit tests and saving. The engine paints them. */

export interface ToolSpec { id: ToolId; label: string; clicks: number; hint: string }
export const TOOLS: readonly ToolSpec[] = [
  { id: "trend", label: "Trend line", clicks: 2, hint: "Tap the start, then the end" },
  { id: "ray", label: "Ray", clicks: 2, hint: "Tap the start, then the direction" },
  { id: "extended", label: "Extended line", clicks: 2, hint: "Tap two points on the line" },
  { id: "arrow", label: "Arrow", clicks: 2, hint: "Tap the start, then the tip" },
  { id: "hline", label: "Horizontal line", clicks: 1, hint: "Tap the price level" },
  { id: "vline", label: "Vertical line", clicks: 1, hint: "Tap the moment" },
  { id: "channel", label: "Parallel channel", clicks: 3, hint: "Tap the line's start and end, then the width" },
  { id: "rect", label: "Rectangle", clicks: 2, hint: "Tap two opposite corners" },
  { id: "fib", label: "Fibonacci retracement", clicks: 2, hint: "Tap the start of the move, then its end" },
  { id: "long", label: "Long position", clicks: 1, hint: "Tap the entry price" },
  { id: "short", label: "Short position", clicks: 1, hint: "Tap the entry price" },
  { id: "measure", label: "Measure", clicks: 2, hint: "Tap the start, then the end" },
  { id: "brush", label: "Brush", clicks: 0, hint: "Press and draw" },
  { id: "text", label: "Text", clicks: 1, hint: "Tap where the note goes" },
];
export const toolSpec = (id: ToolId) => TOOLS.find(t => t.id === id)!;
export const DRAW_COLORS = ["#f5b942", "#4c8dff", "#2fc08b", "#f0616d", "#a98bff", "#5cc8d7", "#8794a8"] as const;
export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618] as const;

/** Position of a time on the bar axis (whole numbers are bars; past the ends it continues at the bar size). */
export function timeToIndex(bars: readonly Candle[], t: number, seconds: number): number {
  const n = bars.length;
  if (!n) return 0;
  if (t >= bars[n - 1].t) return n - 1 + (t - bars[n - 1].t) / seconds;
  if (t < bars[0].t) return (t - bars[0].t) / seconds;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (bars[mid].t <= t) lo = mid; else hi = mid; }
  return lo + (t - bars[lo].t) / (bars[hi].t - bars[lo].t);
}

export function indexToTime(bars: readonly Candle[], i: number, seconds: number): number {
  const n = bars.length, r = Math.round(i);
  if (!n) return 0;
  if (r >= n) return bars[n - 1].t + (r - n + 1) * seconds;
  if (r < 0) return bars[0].t + r * seconds;
  return bars[r].t;
}

export interface Pt { x: number; y: number }
export function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const k = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy);
}

/** Carries a line on past `b` (and before `a` when `both`) to the edges of the plot. */
export function extendLine(a: Pt, b: Pt, w: number, h: number, both: boolean): [Pt, Pt] {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  if (!len) return [a, b];
  const reach = (w + h) * 2 + Math.hypot(a.x, a.y) + Math.hypot(b.x, b.y), u = { x: dx / len, y: dy / len };
  return [both ? { x: a.x - u.x * reach, y: a.y - u.y * reach } : a, { x: b.x + u.x * reach, y: b.y + u.y * reach }];
}

/** Distance in pixels from a pointer to a drawing; Infinity when it is not near. `pts` are the anchors in pixels. */
export function hitDistance(d: Drawing, pts: readonly Pt[], p: Pt, w: number, h: number): number {
  const box = (a: Pt, b: Pt) => {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) return 3;
    return Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(y0 - p.y, 0, p.y - y1));
  };
  if (!pts.length) return Infinity;
  switch (d.tool) {
    case "hline": return Math.abs(p.y - pts[0].y);
    case "vline": return Math.abs(p.x - pts[0].x);
    case "text": return box({ x: pts[0].x - 4, y: pts[0].y - 18 }, { x: pts[0].x + 8 + (d.text?.length ?? 0) * 7.5, y: pts[0].y + 6 });
    case "brush": { let best = Infinity; for (let i = 1; i < pts.length; i++) best = Math.min(best, segmentDistance(p, pts[i - 1], pts[i])); return best; }
  }
  if (pts.length < 2) return Infinity;
  switch (d.tool) {
    case "trend": case "arrow": return segmentDistance(p, pts[0], pts[1]);
    case "ray": case "extended": { const [a, b] = extendLine(pts[0], pts[1], w, h, d.tool === "extended"); return segmentDistance(p, a, b); }
    case "channel": {
      const off = pts[2] ? pts[2].y - lineY(pts[0], pts[1], pts[2].x) : 0;
      return Math.min(segmentDistance(p, pts[0], pts[1]), segmentDistance(p, { x: pts[0].x, y: pts[0].y + off }, { x: pts[1].x, y: pts[1].y + off }));
    }
    case "fib": {
      let best = segmentDistance(p, pts[0], pts[1]);
      const x0 = Math.min(pts[0].x, pts[1].x), x1 = Math.max(pts[0].x, pts[1].x);
      for (const l of FIB_LEVELS) { const y = pts[1].y + (pts[0].y - pts[1].y) * l; best = Math.min(best, segmentDistance(p, { x: x0, y }, { x: x1, y })); }
      return best;
    }
    case "long": case "short": return pts[2] ? box({ x: pts[0].x, y: pts[1].y }, { x: pts[1].x, y: pts[2].y }) : Infinity;
    default: return box(pts[0], pts[1]);
  }
}

/** Height of the line through a and b at x. */
export function lineY(a: Pt, b: Pt, x: number): number {
  return b.x === a.x ? a.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
}

/** Risk, reward and their ratio for a long/short position drawing [entry, target, stop]. */
export function positionFigures(d: Drawing): { reward: number; risk: number; ratio: number | null; rewardPct: number; riskPct: number } | null {
  if ((d.tool !== "long" && d.tool !== "short") || d.points.length < 3) return null;
  const [e, t, s] = d.points, dir = d.tool === "long" ? 1 : -1;
  const reward = (t.p - e.p) * dir, risk = (e.p - s.p) * dir;
  return { reward, risk, ratio: risk > 0 ? reward / risk : null, rewardPct: (reward / e.p) * 100, riskPct: (risk / e.p) * 100 };
}

/* ---- saving, per market on this device ---- */
const KEY = "fynx-chart-drawings:";
const MAX_DRAWINGS = 200, MAX_POINTS = 600;

export function cleanDrawings(raw: unknown): Drawing[] {
  if (!Array.isArray(raw)) return [];
  const out: Drawing[] = [];
  for (const d of raw.slice(0, MAX_DRAWINGS) as Partial<Drawing>[]) {
    if (!d || typeof d.id !== "string" || !TOOLS.some(t => t.id === d.tool) || !Array.isArray(d.points)) continue;
    const points = d.points.slice(0, MAX_POINTS).filter((p): p is Anchor => !!p && Number.isFinite(p.t) && Number.isFinite(p.p));
    const spec = toolSpec(d.tool!), need = spec.id === "brush" ? 2 : spec.id === "long" || spec.id === "short" ? 3 : spec.clicks;
    if (points.length < need) continue;
    out.push({
      id: d.id, tool: d.tool!, points, color: typeof d.color === "string" && /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : DRAW_COLORS[0],
      width: Number.isFinite(d.width) ? Math.min(6, Math.max(1, d.width!)) : 2, ...(typeof d.text === "string" ? { text: d.text.slice(0, 200) } : {}), ...(d.locked === true ? { locked: true } : {}),
    });
  }
  return out;
}
export function loadDrawings(market: string): Drawing[] {
  try { return cleanDrawings(JSON.parse(localStorage.getItem(KEY + market) ?? "[]")); } catch { return []; }
}
export function saveDrawings(market: string, list: readonly Drawing[]) {
  try { if (list.length) localStorage.setItem(KEY + market, JSON.stringify(list)); else localStorage.removeItem(KEY + market); } catch { /* storage unavailable */ }
}

/** Plain summary of a measured move, e.g. "+0.00420 (+0.39%) · 14 bars · 3h 30m". */
export function measureText(a: Anchor, b: Anchor, bars: number, digits: number, tf: Timeframe): string {
  const diff = b.p - a.p, sign = diff > 0 ? "+" : diff < 0 ? "−" : "", n = Math.round(Math.abs(bars));
  const secs = Math.abs(b.t - a.t) || n * TF_SECONDS[tf], d = Math.floor(secs / 86_400), h = Math.floor((secs % 86_400) / 3600), m = Math.floor((secs % 3600) / 60);
  const span = d ? `${d}d${h ? ` ${h}h` : ""}` : h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
  return `${sign}${Math.abs(diff).toFixed(digits)} (${sign}${Math.abs((diff / a.p) * 100).toFixed(2)}%) · ${n} ${n === 1 ? "bar" : "bars"} · ${span}`;
}

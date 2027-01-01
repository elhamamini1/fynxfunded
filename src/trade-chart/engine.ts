import { pens, penFor, ink, textOn, orderPattern } from "./ink";
import { applyTrade, compact, formatPrice, mergeBars, priceDigits } from "./bars";
import { extendLine, FIB_LEVELS, hitDistance, indexToTime, lineY, measureText, positionFigures, timeToIndex, toolSpec, type Pt } from "./drawings";
import {
  adx, atr, bollinger, cci, donchian, ema, heikinAshi, hma, ichimoku, indicatorSpec, indicatorTitle, keltner, macd, mfi, obv, pivots, previousDay, psar, roc, rsi, SESSIONS, sma, stochastic, supertrend,
  volumeProfile, vwap, williams, wma, type Series,
} from "./indicators";
import { colorsOf, defaultLook, type ChartColors, type ChartLook } from "./palettes";
import { TF_SECONDS, type Anchor, type Candle, type ChartType, type Drawing, type IndicatorConfig, type PriceLine, type Timeframe, type ToolId, type TradeMark } from "./types";

/**
 * The FYNX chart engine: draws bars, indicators, drawings and axes on two
 * canvases and handles mouse, touch and keyboard. No chart library and no
 * network; FynxChart.tsx feeds it bars and shows the controls around it.
 */

type Theme = ChartColors;
const TIME_H = 26, MIN_BAR = 0.8, MAX_BAR = 80;

export interface HoverInfo { bar: Candle; prev: Candle | null; index: number; live: boolean; values: { id: string; text: string; color: string }[] }

export interface EngineEvents {
  onHover?: (h: HoverInfo | null) => void;
  onDrawings?: (list: Drawing[]) => void;
  onSelect?: (d: Drawing | null) => void;
  /** A drawing was finished (or cancelled): the toolbar goes back to the pointer. */
  onToolDone?: () => void;
  /** The trader scrolled close to the oldest bar. */
  onNeedOlder?: () => void;
  onTextNeeded?: (d: Drawing) => void;
  onAuto?: (auto: boolean) => void;
  /** The trader dragged one of the account lines to a new price. */
  onLineMove?: (id: string, price: number) => void;
  onLineTap?: (id: string) => void;
  onAway?: (away: boolean) => void;
}

interface Computed { cfg: IndicatorConfig; lines: { s: Series; color: string; width?: number; dash?: number[] }[]; band?: [Series, Series]; hist?: Series; trend?: boolean[]; dots?: boolean; cloud?: { a: Series; b: Series; shift: number }; range?: [number, number]; guides?: number[] }
interface Pane { top: number; height: number; comp: Computed | null; lo: number; hi: number }
type Mode = null | "line" | "pan" | "scaleY" | "scaleX" | "draw" | "handle" | "move" | "pinch" | "cross";

let counter = 0;
const newId = () => `d${Date.now().toString(36)}${(counter++).toString(36)}`;

export class ChartEngine {
  private base: HTMLCanvasElement; private top: HTMLCanvasElement;
  private g: CanvasRenderingContext2D | null; private o: CanvasRenderingContext2D | null;
  private w = 0; private h = 0; private dpr = 1;
  private all: Candle[] = []; private bars: Candle[] = []; private shown: Candle[] = [];
  private tf: Timeframe = "15m"; private digits = 2; private fixedDigits: number | undefined;
  private type: ChartType = "candles"; private closeOnly = false;
  private configs: IndicatorConfig[] = []; private comps: Computed[] = []; private stale = true;
  private lines: PriceLine[] = []; private held: { id: string; price: number } | null = null;
  private look: ChartLook = defaultLook(); private dark = true; private theme: Theme = colorsOf(this.look, true);
  private marks: TradeMark[] = [];
  private right = 0; private barW = 8;
  private auto = true; private log = false; private lo = 0; private hi = 1;
  private axisW = 64; private panes: Pane[] = [];
  private zone: "local" | "utc" = "local"; private magnet = false; private hideDrawings = false; private stay = false;
  private drawings: Drawing[] = []; private selected: string | null = null; private draft: Drawing | null = null;
  private tool: ToolId | null = null; private color = pens[0].id; private width = 2;
  private undoStack: string[] = []; private redoStack: string[] = [];
  private replay: number | null = null;
  private cursor: Pt | null = null; private touchCross = false;
  private frame = 0; private overlayFrame = 0; private tick: ReturnType<typeof setInterval>;
  private observer: ResizeObserver | null = null; private dead = false; private askedOlder = 0; private away = false;
  private mode: Mode = null; private pointers = new Map<number, Pt>();
  private start = { x: 0, y: 0, right: 0, barW: 8, lo: 0, hi: 1, span: 0, mid: 0, moved: false, handle: -1, anchors: [] as Anchor[], before: "", at: { t: 0, p: 0 } as Anchor };
  private pressTimer: ReturnType<typeof setTimeout> | undefined; private glide = 0; private speed = 0; private lastMove = { x: 0, at: 0 };

  constructor(private host: HTMLElement, private events: EngineEvents = {}) {
    const make = () => { const c = document.createElement("canvas"); c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block"; c.setAttribute("aria-hidden", "true"); host.appendChild(c); return c; };
    this.base = make(); this.top = make();
    this.g = this.base.getContext("2d"); this.o = this.top.getContext("2d");
    host.addEventListener("pointerdown", this.down); host.addEventListener("pointermove", this.move);
    host.addEventListener("pointerup", this.up); host.addEventListener("pointercancel", this.cancel); host.addEventListener("pointerleave", this.leave);
    host.addEventListener("wheel", this.wheel, { passive: false }); host.addEventListener("dblclick", this.double);
    host.addEventListener("keydown", this.key); host.addEventListener("touchmove", this.touchMove, { passive: false });
    host.addEventListener("contextmenu", this.menu);
    if (typeof ResizeObserver !== "undefined") { this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(host); }
    this.tick = setInterval(() => { if (this.bars.length && document.visibilityState === "visible") this.draw(); }, 1000);
    this.setTouch(); this.resize();
  }

  destroy() {
    this.dead = true;
    const h = this.host;
    h.removeEventListener("pointerdown", this.down); h.removeEventListener("pointermove", this.move); h.removeEventListener("pointerup", this.up);
    h.removeEventListener("pointercancel", this.cancel); h.removeEventListener("pointerleave", this.leave); h.removeEventListener("wheel", this.wheel);
    h.removeEventListener("dblclick", this.double); h.removeEventListener("keydown", this.key); h.removeEventListener("touchmove", this.touchMove); h.removeEventListener("contextmenu", this.menu);
    this.observer?.disconnect(); clearInterval(this.tick); clearTimeout(this.pressTimer);
    cancelAnimationFrame(this.frame); cancelAnimationFrame(this.overlayFrame); cancelAnimationFrame(this.glide);
    this.base.remove(); this.top.remove();
  }

  /* ---------------------------------------------------------------- data */

  /** A new market or timeframe: replaces every bar and shows the newest ones. */
  setData(bars: Candle[], opts: { tf: Timeframe; digits?: number; closeOnly?: boolean }) {
    this.all = bars; this.tf = opts.tf; this.fixedDigits = opts.digits; this.closeOnly = !!opts.closeOnly;
    this.replay = null; this.askedOlder = 0; this.auto = true; this.events.onAuto?.(true);
    this.sync();
    this.barW = Math.min(this.barW, Math.max(MIN_BAR * 2, 14)); this.toNewest();
  }
  /** Older bars loaded in front: the view stays where it is. */
  prepend(older: Candle[]) {
    if (!older.length || !this.all.length) return;
    const first = this.all[0].t, add = older.filter(b => b.t < first);
    this.all = [...add, ...this.all]; this.right += add.length; if (this.start) this.start.right += add.length;
    if (this.replay !== null) this.replay += add.length;
    this.sync();
  }
  push(fresh: Candle[]) { this.change(mergeBars(this.all, fresh)); }
  private change(next: Candle[]) {
    const added = next.length - this.all.length, follow = this.right >= this.all.length - 1;
    this.all = next;
    if (added > 0 && follow && this.replay === null) this.right += added;
    if (this.replay === null) this.sync();
  }
  private sync() {
    this.bars = this.replay === null ? this.all : this.all.slice(0, this.replay + 1);
    const last = this.bars[this.bars.length - 1];
    this.digits = this.fixedDigits ?? (last ? priceDigits(last.c) : 2);
    this.stale = true; this.draw();
  }
  get lastBar(): Candle | null { return this.bars[this.bars.length - 1] ?? null; }
  /** Height of the text shown over the top of the chart. */
  covered = 0;
  /** The newest loaded bar, also while a replay shows older ones. */
  get newest(): Candle | null { return this.all[this.all.length - 1] ?? null; }
  get firstTime(): number | null { return this.all[0]?.t ?? null; }
  get priceDigits() { return this.digits; }

  /* ---------------------------------------------------------------- options */

  setTheme(dark: boolean) { this.dark = dark; this.theme = colorsOf(this.look, dark); this.draw(); }
  setLook(look: ChartLook) { this.look = look; this.theme = colorsOf(look, this.dark); this.draw(); }
  setMarks(list: TradeMark[]) { this.marks = list; this.draw(); }
  private get font() { return `${this.look.text}px Inter, system-ui, sans-serif`; }
  private get bold() { return `600 ${this.look.text}px Inter, system-ui, sans-serif`; }
  /** Pens have a bright and a dark version: pick the one that reads on this background. */
  private get onDark() { return textOn(this.theme.bg) === "#ffffff"; }
  setType(t: ChartType) { this.type = t; this.stale = true; this.draw(); }
  setIndicators(list: IndicatorConfig[]) { this.configs = list; this.stale = true; this.draw(); }
  setLines(list: PriceLine[]) { this.lines = list; if (this.mode !== "line") this.held = null; this.draw(); }
  /** Puts a dragged line back (the change was refused). */
  releaseLine() { this.held = null; this.draw(); }
  private lineAt(p: Pt, touch: boolean): PriceLine | null {
    let best: PriceLine | null = null, dist = touch ? 16 : 7;
    // Stops and targets first: they can be dragged, the entry line only opens the trade.
    for (const l of this.lines) { const d = Math.abs(this.y(l.price) - p.y) + (l.drag ? 0 : 3); if (d < dist && (l.drag || p.x < 190)) { dist = d; best = l; } }
    return best;
  }
  setLog(on: boolean) { if (this.log !== on) { this.log = on; this.auto = true; this.events.onAuto?.(true); this.draw(); } }
  setAuto(on: boolean) { this.auto = on; this.setTouch(); this.events.onAuto?.(on); this.draw(); }
  setZone(z: "local" | "utc") { this.zone = z; this.draw(); }
  setMagnet(on: boolean) { this.magnet = on; }
  setStay(on: boolean) { this.stay = on; }
  setHideDrawings(on: boolean) { this.hideDrawings = on; if (on) this.select(null); this.draw(); }
  /** Fullscreen charts own every gesture; on the page, vertical swipes keep scrolling the page. */
  private full = false;
  setFull(on: boolean) { this.full = on; this.setTouch(); }
  private setTouch() { this.host.style.touchAction = this.tool || this.full || !this.auto ? "none" : "pan-y"; this.host.style.cursor = this.tool ? "crosshair" : "default"; }

  toNewest() {
    const room = this.plotW() / this.barW;
    this.right = this.bars.length - 1 + Math.min(8, room * 0.12); this.speed = 0;
    this.draw();
  }
  zoom(factor: number) { this.zoomAt(factor, this.plotW()); }
  /** Shows as many bars as fit for a span of time, ending at the newest bar. */
  showSpan(seconds: number) {
    if (!this.bars.length) return;
    const from = timeToIndex(this.bars, this.bars[this.bars.length - 1].t - seconds, TF_SECONDS[this.tf]), count = Math.max(10, this.bars.length - Math.max(0, from));
    this.barW = clamp(this.plotW() / (count * 1.06), MIN_BAR, MAX_BAR); this.auto = true; this.events.onAuto?.(true); this.toNewest();
  }

  /* ---------------------------------------------------------------- replay */

  get replaying() { return this.replay !== null; }
  startReplay() {
    if (this.all.length < 60) return false;
    this.replay = Math.max(40, Math.min(this.all.length - 2, Math.round(Math.min(this.right, this.all.length - 1) - (this.plotW() / this.barW) * 0.4)));
    this.sync(); this.toNewest(); return true;
  }
  /** Shows the next bar; false when it reached the newest one. */
  stepReplay(): boolean {
    if (this.replay === null || this.replay >= this.all.length - 1) return false;
    const follow = this.right >= this.bars.length - 1;
    this.replay++; if (follow) this.right++;
    this.sync(); return true;
  }
  stopReplay() { this.replay = null; this.sync(); this.toNewest(); }

  /* ---------------------------------------------------------------- drawings */

  setTool(t: ToolId | null) { this.tool = t; this.draft = null; if (t) this.select(null); this.setTouch(); this.draw(); }
  setStyle(color: string, width: number) {
    this.color = color; this.width = width;
    const d = this.current();
    if (d && !d.locked) { this.remember(); d.color = color; d.width = width; this.commit(); }
  }
  setDrawings(list: Drawing[]) { this.drawings = list; this.selected = null; this.undoStack = []; this.redoStack = []; this.draft = null; this.events.onSelect?.(null); this.draw(); }
  setText(id: string, text: string) {
    const d = this.drawings.find(x => x.id === id);
    if (!d) return;
    if (!text.trim()) { this.drawings = this.drawings.filter(x => x.id !== id); this.select(null); } else d.text = text.trim().slice(0, 200);
    this.commit();
  }
  removeSelected() { const d = this.current(); if (d && !d.locked) { this.remember(); this.drawings = this.drawings.filter(x => x !== d); this.select(null); this.commit(); } }
  duplicateSelected() {
    const d = this.current(); if (!d) return;
    this.remember();
    const shift = (this.hi - this.lo) * 0.04, copy: Drawing = { ...d, id: newId(), locked: false, points: d.points.map(p => ({ t: p.t, p: this.un(this.fn(p.p) - shift) })) };
    this.drawings.push(copy); this.select(copy.id); this.commit();
  }
  toggleLock() { const d = this.current(); if (d) { this.remember(); d.locked = !d.locked; this.commit(); this.events.onSelect?.({ ...d }); } }
  clearDrawings() { if (this.drawings.length) { this.remember(); this.drawings = []; this.select(null); this.commit(); } }
  undo() { this.travel(this.undoStack, this.redoStack); }
  redo() { this.travel(this.redoStack, this.undoStack); }
  private travel(from: string[], to: string[]) {
    const s = from.pop(); if (s === undefined) return;
    to.push(JSON.stringify(this.drawings)); this.drawings = JSON.parse(s); this.select(null); this.commit();
  }
  private remember(state = JSON.stringify(this.drawings)) { this.undoStack.push(state); if (this.undoStack.length > 60) this.undoStack.shift(); this.redoStack = []; }
  private commit() { this.events.onDrawings?.(JSON.parse(JSON.stringify(this.drawings))); this.draw(); }
  private current() { return this.drawings.find(d => d.id === this.selected) ?? null; }
  private select(id: string | null) { if (this.selected === id) return; this.selected = id; const d = this.current(); this.events.onSelect?.(d ? { ...d } : null); this.draw(); }

  /** A picture of the chart as it looks now, with the market's name on it. */
  picture(title: string): HTMLCanvasElement | null {
    this.paint();
    const c = document.createElement("canvas"), head = Math.round(34 * this.dpr); c.width = this.base.width; c.height = this.base.height + head;
    const g = c.getContext("2d"); if (!g) return null;
    g.fillStyle = this.theme.bg; g.fillRect(0, 0, c.width, c.height); g.drawImage(this.base, 0, head);
    g.fillStyle = this.theme.strong; g.font = `600 ${14 * this.dpr}px Inter, system-ui, sans-serif`; g.textBaseline = "middle"; g.fillText(title, 12 * this.dpr, head / 2);
    g.fillStyle = this.theme.text; g.textAlign = "right"; g.fillText("FYNX Trade", c.width - 12 * this.dpr, head / 2);
    return c;
  }

  /* ---------------------------------------------------------------- geometry */

  private plotW() { return Math.max(40, this.w - this.axisW); }
  private x(i: number) { return this.plotW() - (this.right - i) * this.barW; }
  private at(x: number) { return this.right - (this.plotW() - x) / this.barW; }
  private fn(p: number) { return this.log ? Math.log(Math.max(p, 1e-12)) : p; }
  private un(v: number) { return this.log ? Math.exp(v) : v; }
  private y(p: number) { const a = this.panes[0]; return a.top + ((this.hi - this.fn(p)) / (this.hi - this.lo || 1)) * a.height; }
  private price(y: number) { const a = this.panes[0]; return this.un(this.hi - ((y - a.top) / a.height) * (this.hi - this.lo)); }
  private px(a: Anchor): Pt { return { x: this.x(timeToIndex(this.bars, a.t, TF_SECONDS[this.tf])), y: this.y(a.p) }; }
  private anchor(p: Pt): Anchor {
    const i = Math.round(this.at(p.x)); let price = this.price(p.y);
    const b = this.shown[i];
    if (this.magnet && b) { let best = 24; for (const v of [b.o, b.h, b.l, b.c]) { const d = Math.abs(this.y(v) - p.y); if (d < best) { best = d; price = v; } } }
    return { t: indexToTime(this.bars, i, TF_SECONDS[this.tf]), p: Math.max(price, 1e-12) };
  }

  private resize() {
    const r = this.host.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height), dpr = Math.min(3, window.devicePixelRatio || 1);
    if (!w || !h || (w === this.w && h === this.h && dpr === this.dpr)) return;
    this.w = w; this.h = h; this.dpr = dpr;
    for (const c of [this.base, this.top]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    this.paint();
  }
  private draw() { if (this.frame || this.dead || typeof requestAnimationFrame === "undefined") return; this.frame = requestAnimationFrame(() => { this.frame = 0; this.paint(); }); }
  private drawTop() { if (this.overlayFrame || this.dead) return; this.overlayFrame = requestAnimationFrame(() => { this.overlayFrame = 0; this.overlay(); }); }

  private compute() {
    this.stale = false;
    this.shown = this.type === "heikin" && !this.closeOnly ? heikinAshi(this.bars) : this.bars;
    const b = this.bars, close = b.map(c => c.c);
    this.comps = this.configs.map((cfg): Computed => {
      const [p1, p2, p3] = cfg.params, color = cfg.color;
      switch (cfg.kind) {
        case "sma": return { cfg, lines: [{ s: sma(close, p1), color }] };
        case "ema": return { cfg, lines: [{ s: ema(close, p1), color }] };
        case "bb": { const r = bollinger(close, p1, p2); return { cfg, lines: [{ s: r.mid, color, dash: [3, 4], width: 1 }, { s: r.upper, color, width: 1 }, { s: r.lower, color, width: 1 }], band: [r.upper, r.lower] }; }
        case "vwap": return { cfg, lines: [{ s: vwap(b), color }] };
        case "supertrend": { const r = supertrend(b, p1, p2); return { cfg, lines: [{ s: r.value, color, width: 2 }], trend: r.up }; }
        case "ichimoku": { const r = ichimoku(b, p1, p2, p3); return { cfg, lines: [{ s: r.conv, color, width: 1 }, { s: r.base, color: pens[3].id, width: 1 }], cloud: { a: r.a, b: r.b, shift: p2 } }; }
        case "volume": return { cfg, lines: [], hist: b.map(c => c.v) };
        case "rsi": return { cfg, lines: [{ s: rsi(close, p1), color }], range: [0, 100], guides: [30, 70] };
        case "macd": { const r = macd(close, p1, p2, p3); return { cfg, lines: [{ s: r.line, color }, { s: r.signal, color: pens[2].id }], hist: r.hist, guides: [0] }; }
        case "stoch": { const r = stochastic(b, p1, p2, p3); return { cfg, lines: [{ s: r.k, color }, { s: r.d, color: pens[2].id }], range: [0, 100], guides: [20, 80] }; }
        case "atr": return { cfg, lines: [{ s: atr(b, p1), color }] };
        case "wma": return { cfg, lines: [{ s: wma(close, p1), color }] };
        case "hma": return { cfg, lines: [{ s: hma(close, p1), color }] };
        case "keltner": case "donchian": { const r = cfg.kind === "keltner" ? keltner(b, p1, p2) : donchian(b, p1); return { cfg, lines: [{ s: r.mid, color, dash: [3, 4], width: 1 }, { s: r.upper, color, width: 1 }, { s: r.lower, color, width: 1 }], band: [r.upper, r.lower] }; }
        case "psar": { const r = psar(b, p1, p2); return { cfg, lines: [{ s: r.value, color }], dots: true }; }
        case "prevday": { if (TF_SECONDS[this.tf] >= 86_400) return { cfg, lines: [] }; const r = previousDay(b); return { cfg, lines: [{ s: r.high, color, width: 1 }, { s: r.low, color, width: 1, dash: [5, 4] }] }; }
        case "pivots": return { cfg, lines: TF_SECONDS[this.tf] >= 86_400 ? [] : pivots(b).map((v, i) => ({ s: v, color, width: 1, dash: i ? [4, 4] : [] })) };
        case "sessions": case "profile": return { cfg, lines: [] };
        case "adx": { const r = adx(b, p1); return { cfg, lines: [{ s: r.adx, color, width: 2 }, { s: r.plus, color: "up", width: 1 }, { s: r.minus, color: "down", width: 1, dash: [3, 3] }], guides: [25] }; }
        case "cci": return { cfg, lines: [{ s: cci(b, p1), color }], guides: [-100, 100] };
        case "willr": return { cfg, lines: [{ s: williams(b, p1), color }], range: [-100, 0], guides: [-80, -20] };
        case "obv": return { cfg, lines: [{ s: obv(b), color }] };
        case "mfi": return { cfg, lines: [{ s: mfi(b, p1), color }], range: [0, 100], guides: [20, 80] };
        case "roc": return { cfg, lines: [{ s: roc(close, p1), color }], guides: [0] };
      }
    });
  }

  /* ---------------------------------------------------------------- painting */

  private paint() {
    const g = this.g; if (!g || !this.w || this.dead) return;
    if (this.stale) this.compute();
    const t = this.theme; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.fillStyle = t.bg; g.fillRect(0, 0, this.w, this.h);
    if (!this.shown.length) { this.overlay(); return; }
    g.font = this.font; g.textBaseline = "middle"; g.lineJoin = "round";
    const own = this.comps.filter(c => indicatorSpec(c.cfg.kind).pane === "own"), room = this.h - TIME_H;
    const each = own.length ? Math.min(130, Math.max(54, Math.min(room * 0.2, (room * 0.55) / own.length))) : 0, main = room - each * own.length;
    this.panes = [{ top: 0, height: main, comp: null, lo: 0, hi: 1 }, ...own.map((comp, k) => ({ top: main + each * k, height: each, comp, lo: 0, hi: 1 }))];
    const lead = this.shown[this.shown.length - 1];
    g.font = this.bold; this.axisW = Math.ceil(Math.max(52, g.measureText(formatPrice(Math.max(lead.h, lead.c) * 1.01, this.digits)).width + 16)); g.font = this.font;
    for (const c of own) if (!c.range) { const v = c.lines[0].s[c.lines[0].s.length - 1]; if (v) this.axisW = Math.max(this.axisW, Math.ceil(g.measureText(`-${small(v * 4)}`).width + 16)); }

    const n = this.shown.length, pw = this.plotW(), from = Math.max(0, Math.floor(this.at(0)) - 1), to = Math.min(n - 1, Math.ceil(this.at(pw)) + 1);
    this.edges(from);
    if (this.auto) this.fit(from, to);

    this.grid(g, from, to);
    g.save(); g.beginPath(); g.rect(0, 0, pw, main); g.clip();
    for (const c of this.comps) if (c.cfg.kind === "volume") this.volume(g, c, from, to, main);
    for (const c of this.comps) { this.clouds(g, c, from, to); if (c.cfg.kind === "sessions") this.sessions(g, c, from, to, main); if (c.cfg.kind === "profile") this.profile(g, c, from, to); }
    this.series(g, from, to);
    for (const c of this.comps) if (!own.includes(c)) for (const l of c.lines) if (c.dots) this.dots(g, l.s, from, to, this.strokeInk(l.color)); else this.line(g, l.s, from, to, this.strokeInk(l.color), l.width ?? 1.5, v => this.y(v), c.trend, l.dash ?? penFor(l.color).dash);
    if (this.look.marks) this.arrows(g, from, to);
    if (!this.hideDrawings) for (const d of this.drawings) this.drawing(g, d, d.id === this.selected);
    if (this.draft) this.drawing(g, this.draft, true);
    g.restore();
    for (const p of this.panes.slice(1)) this.ownPane(g, p, from, to);
    this.priceTags(g);
    this.overlay();
  }

  private edges(from: number) {
    if (from <= 30 && this.replay === null && this.all.length && this.askedOlder !== this.all[0].t) { this.askedOlder = this.all[0].t; queueMicrotask(() => !this.dead && this.events.onNeedOlder?.()); }
    const away = this.right < this.bars.length - 1;
    if (away !== this.away) { this.away = away; queueMicrotask(() => !this.dead && this.events.onAway?.(away)); }
  }
  /** Loading older bars failed: allow the next scroll to ask again. */
  olderFailed() { this.askedOlder = 0; }

  private fit(from: number, to: number) {
    let lo = Infinity, hi = -Infinity;
    for (let i = from; i <= to; i++) { lo = Math.min(lo, this.shown[i].l); hi = Math.max(hi, this.shown[i].h); }
    if (!(hi >= lo)) { const c = this.shown[this.shown.length - 1].c; lo = c * 0.99; hi = c * 1.01; }
    lo = this.fn(lo); hi = this.fn(hi);
    const pad = (hi - lo) * 0.1 || Math.abs(hi) * 0.002 || 1;
    this.lo = lo - pad * (this.comps.some(c => c.cfg.kind === "volume") ? 1.9 : 1); this.hi = hi + pad * 1.4;
  }

  private parts(t: number) {
    const d = new Date(t * 1000);
    return this.zone === "utc" ? { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), i: d.getUTCMinutes(), w: d.getUTCDay() } : { y: d.getFullYear(), m: d.getMonth(), d: d.getDate(), h: d.getHours(), i: d.getMinutes(), w: d.getDay() };
  }
  /** Daily and weekly bars belong to a UTC date: never shift them into the day before. */
  private stamp(t: number, full: boolean): string {
    const daily = TF_SECONDS[this.tf] >= 86_400, z = this.zone; if (daily) this.zone = "utc";
    const p = this.parts(t); this.zone = z;
    const day = `${WEEK[p.w]} ${p.d} ${MONTHS[p.m]} ${p.y}`;
    return daily ? day : full ? `${day}  ${two(p.h)}:${two(p.i)}` : `${two(p.h)}:${two(p.i)}`;
  }

  private grid(g: CanvasRenderingContext2D, from: number, to: number) {
    const t = this.theme, pw = this.plotW(), sec = TF_SECONDS[this.tf], bottom = this.h - TIME_H, lines = this.look.grid;
    // Price levels
    g.strokeStyle = t.grid; g.lineWidth = 1; g.fillStyle = t.text; g.textAlign = "left";
    for (const p of this.levels(this.panes[0].height)) { const y = Math.round(this.y(p)) + 0.5; if (lines === "both" || lines === "horizontal") { g.beginPath(); g.moveTo(0, y); g.lineTo(pw, y); g.stroke(); } g.fillText(formatPrice(p, this.digits), pw + 8, y); }
    // Times
    const steps = [60, 300, 900, 1800, 3600, 10_800, 21_600, 43_200, 86_400, 172_800, 604_800, 2_592_000, 7_776_000, 31_536_000];
    const step = steps.find(s => s >= sec && (s / sec) * this.barW >= 76) ?? steps[steps.length - 1], daily = sec >= 86_400, z = this.zone; if (daily) this.zone = "utc";
    const zoneShift = this.zone === "utc" ? 0 : -new Date((this.shown[to]?.t ?? 0) * 1000).getTimezoneOffset() * 60;
    let lastX = -999, last: ReturnType<ChartEngine["parts"]> | null = null; g.textAlign = "center";
    const bucket = (time: number) => { if (step >= 2_592_000) { const p = this.parts(time); return Math.floor((p.y * 12 + p.m) / Math.round(step / 2_592_000 > 11 ? 12 : step / 2_592_000)); } return Math.floor((time + zoneShift) / step); };
    const end = Math.ceil(this.at(pw));
    for (let i = Math.max(from, 1); i <= end; i++) {
      const time = indexToTime(this.shown, i, sec), before = indexToTime(this.shown, i - 1, sec);
      if (bucket(time) === bucket(before)) continue;
      const x = this.x(i); if (x - lastX < 58 || x < 20 || x > pw - 8) continue;
      const p = this.parts(time), newDay = !last || last.d !== p.d || last.m !== p.m || last.y !== p.y;
      const label = !last || last.y !== p.y ? (last ? String(p.y) : daily ? `${MONTHS[p.m]} ${p.y}` : `${p.d} ${MONTHS[p.m]}`) : step >= 2_592_000 ? MONTHS[p.m] : newDay ? `${p.d} ${MONTHS[p.m]}` : `${two(p.h)}:${two(p.i)}`;
      if (lines === "both" || lines === "vertical") { g.strokeStyle = t.grid; g.beginPath(); g.moveTo(Math.round(x) + 0.5, 0); g.lineTo(Math.round(x) + 0.5, bottom); g.stroke(); }
      g.fillStyle = newDay && !daily ? t.strong : t.text; g.fillText(label, x, bottom + TIME_H / 2 + 1); lastX = x; last = p;
    }
    this.zone = z;
    g.strokeStyle = t.axis; g.beginPath(); g.moveTo(0, bottom + 0.5); g.lineTo(this.w, bottom + 0.5); g.moveTo(pw + 0.5, 0); g.lineTo(pw + 0.5, bottom); g.stroke();
  }

  private levels(height: number): number[] {
    const out: number[] = [], count = Math.max(2, Math.floor(height / 52));
    if (this.log) { for (let k = 0; k < count; k++) { const p = this.un(this.lo + ((k + 0.5) / count) * (this.hi - this.lo)), q = 10 ** (Math.floor(Math.log10(p)) - 2); out.push(Math.round(p / q) * q); } return out; }
    const step = nice((this.hi - this.lo) / count);
    for (let p = Math.ceil(this.lo / step) * step; p < this.hi; p += step) if (p > 0) out.push(p);
    return out;
  }

  private series(g: CanvasRenderingContext2D, from: number, to: number) {
    const t = this.theme, flat = ["line", "step", "area", "baseline", "columns"].includes(this.type), kind = this.closeOnly && !flat ? "line" : this.type;
    if (flat || kind === "line") {
      const m = this.panes[0], close = this.shown.map(b => b.c), accent = this.type === "area" || this.type === "line" || kind === "line" || kind === "step" ? t.strong : t.up;
      if (kind === "columns") {
        const w = Math.max(1, Math.floor(this.barW * 0.72));
        for (let i = from; i <= to; i++) { const y = this.y(close[i]); g.fillStyle = (i && close[i] < close[i - 1] ? t.down : t.up) + "cc"; g.fillRect(Math.round(this.x(i) - w / 2), y, w, Math.max(1, m.height - y)); }
        return;
      }
      if (to < from) return;
      const shape = (base: number) => { g.beginPath(); g.moveTo(this.x(from), base); for (let i = from; i <= to; i++) g.lineTo(this.x(i), this.y(close[i])); g.lineTo(this.x(to), base); g.closePath(); };
      if (kind === "baseline") {
        // Above and below the first price on screen.
        const base = this.y(close[from]);
        for (const [color, top, height] of [[t.up, 0, base], [t.down, base, m.height - base]] as const) {
          if (height <= 0) continue;
          g.save(); g.beginPath(); g.rect(0, top, this.plotW(), height); g.clip(); shape(base); g.fillStyle = color + "26"; g.fill(); this.line(g, close, from, to, color, 2, v => this.y(v)); g.restore();
        }
        g.strokeStyle = t.cross; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(0, Math.round(base) + 0.5); g.lineTo(this.plotW(), Math.round(base) + 0.5); g.stroke(); g.setLineDash([]); return;
      }
      if (kind === "area") { const f = g.createLinearGradient(0, m.top, 0, m.top + m.height); f.addColorStop(0, accent + "30"); f.addColorStop(1, accent + "00"); shape(m.height); g.fillStyle = f; g.fill(); }
      if (kind === "step") {
        g.strokeStyle = accent; g.lineWidth = 2; g.beginPath();
        for (let i = from; i <= to; i++) { const y = this.y(close[i]), x = this.x(i) - this.barW / 2; if (i === from) g.moveTo(x, y); else g.lineTo(x, y); g.lineTo(x + this.barW, y); }
        g.stroke(); return;
      }
      this.line(g, close, from, to, accent, 2, v => this.y(v)); return;
    }
    const body = Math.max(1, Math.floor(this.barW * 0.72)), half = body / 2;
    for (const up of [true, false]) {
      const color = up ? t.up : t.down, border = up ? t.upBorder : t.downBorder; g.strokeStyle = kind === "bars" ? color : up ? t.upWick : t.downWick; g.lineWidth = 1; g.beginPath();
      const boxes: [number, number, number, number][] = [], outline = (kind === "hollow" ? "up" : t.hollow) === (up ? "up" : "down");
      for (let i = from; i <= to; i++) {
        const b = this.shown[i], rising = b.c >= b.o; if (rising !== up) continue;
        const x = Math.round(this.x(i)) + 0.5, yo = this.y(b.o), yc = this.y(b.c), top = Math.min(yo, yc), bot = Math.max(yo, yc);
        if (kind === "bars") { g.moveTo(x, this.y(b.h)); g.lineTo(x, this.y(b.l)); if (this.barW > 3) { g.moveTo(x - half, Math.round(yo) + 0.5); g.lineTo(x, Math.round(yo) + 0.5); g.moveTo(x, Math.round(yc) + 0.5); g.lineTo(x + half, Math.round(yc) + 0.5); } continue; }
        g.moveTo(x, this.y(b.h)); g.lineTo(x, top); g.moveTo(x, bot); g.lineTo(x, this.y(b.l));
        if (this.barW > 2) boxes.push([Math.round(x - half), Math.round(top), body, Math.max(1, Math.round(bot) - Math.round(top))]); else { g.moveTo(x, top); g.lineTo(x, bot + 0.5); }
      }
      g.stroke(); g.strokeStyle = border;
      for (const [x, y, w, h] of boxes) {
        const room = w > 2 && h > 2; g.fillStyle = outline && room ? t.bg : color; g.fillRect(x, y, w, h);
        if (room && (outline || border !== color)) g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      }
    }
  }

  private dots(g: CanvasRenderingContext2D, s: Series, from: number, to: number, color: string) {
    g.fillStyle = color; const r = Math.min(2.2, Math.max(1, this.barW * 0.18));
    for (let i = from; i <= to; i++) { const v = s[i]; if (v === null || v === undefined) continue; g.beginPath(); g.arc(this.x(i), this.y(v), r, 0, Math.PI * 2); g.fill(); }
  }

  /** Shades the usual hours of Tokyo, London and New York on timeframes of an hour or less. */
  private sessions(g: CanvasRenderingContext2D, c: Computed, from: number, to: number, height: number) {
    const sec = TF_SECONDS[this.tf]; if (sec > 3600) return;
    const color = this.strokeInk(c.cfg.color); g.textAlign = "left";
    SESSIONS.forEach(([name, open, close], k) => {
      let first: number | null = null;
      for (let i = from; i <= to + 1; i++) {
        const b = i <= to ? this.shown[i] : null, hour = b ? (b.t % 86_400) / 3600 : -1, on = hour >= open && hour < close;
        if (on && first === null) first = i;
        if (!on && first !== null) {
          const x0 = this.x(first) - this.barW / 2, x1 = this.x(i - 1) + this.barW / 2, y = height - 7 - k * 15;
          g.fillStyle = color + ["0d", "12", "0d"][k]; g.fillRect(x0, 0, x1 - x0, height);
          g.fillStyle = color; g.fillRect(x0, y + 5, x1 - x0, 2); if (x1 - x0 > 60) g.fillText(name, Math.max(4, x0 + 4), y - 3);
          first = null;
        }
      }
    });
  }

  /** Volume at each price of the bars on screen, drawn from the right edge. */
  private profile(g: CanvasRenderingContext2D, c: Computed, from: number, to: number) {
    const p = volumeProfile(this.bars.slice(from, to + 1), c.cfg.params[0]); if (!p) return;
    const pw = this.plotW(), wide = Math.min(220, pw * 0.26), color = this.strokeInk(c.cfg.color);
    p.rows.forEach((r, i) => { const top = this.y(r.hi), h = Math.max(1, this.y(r.lo) - top - 1), w = (r.v / p.max) * wide; g.fillStyle = color + (i === p.poc ? "aa" : i >= p.area[0] && i <= p.area[1] ? "55" : "2a"); g.fillRect(pw - w, top, w, h); });
    const y = Math.round(this.y((p.rows[p.poc].lo + p.rows[p.poc].hi) / 2)) + 0.5; g.strokeStyle = color; g.lineWidth = 1; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(0, y); g.lineTo(pw, y); g.stroke(); g.setLineDash([]);
  }

  /** The trader's own buys and sells on their bars. */
  private arrows(g: CanvasRenderingContext2D, from: number, to: number) {
    const sec = TF_SECONDS[this.tf], t = this.theme, last = this.bars[this.bars.length - 1]; if (!last) return;
    for (const m of this.marks) {
      if (m.t > last.t + sec) continue; // not reached yet in a replay
      const i = Math.floor(timeToIndex(this.bars, m.t, sec)); if (i < from || i > to) continue;
      const buy = m.side === "buy", x = this.x(i), y = this.y(m.price), d = buy ? 1 : -1, color = buy ? t.up : t.down;
      g.beginPath(); g.moveTo(x, y + 2 * d); g.lineTo(x - 6, y + 12 * d); g.lineTo(x + 6, y + 12 * d); g.closePath(); g.fillStyle = color; g.fill(); g.lineWidth = 1.5; g.strokeStyle = t.bg; g.stroke();
      if (m.text && this.barW > 3) { g.textAlign = "center"; g.fillStyle = t.strong; g.fillText(m.text, x, y + 21 * d); }
    }
  }

  private strokeInk(key: string) { return key === "up" ? this.theme.up : key === "down" ? this.theme.down : ink(key, this.onDark); }

  private line(g: CanvasRenderingContext2D, s: Series, from: number, to: number, color: string, width: number, y: (v: number) => number, trend?: boolean[], dash: number[] = []) {
    g.setLineDash(dash);
    g.lineWidth = width; g.strokeStyle = color;
    let open = false, side: boolean | null = null; g.beginPath();
    for (let i = Math.max(0, from); i <= to; i++) {
      const v = s[i];
      if (v === null || v === undefined) { open = false; continue; }
      if (trend && trend[i] !== side) { g.stroke(); g.beginPath(); side = trend[i]; g.strokeStyle = side ? this.theme.up : this.theme.down; g.setLineDash(side ? [] : [5, 3]); open = false; }
      if (open) g.lineTo(this.x(i), y(v)); else { g.moveTo(this.x(i), y(v)); open = true; }
    }
    g.stroke(); g.setLineDash([]);
  }

  private clouds(g: CanvasRenderingContext2D, c: Computed, from: number, to: number) {
    const fill = (a: Series, b: Series, shift: number, up: string, down: string) => {
      for (let i = Math.max(1, from - shift); i <= to; i++) {
        const a0 = a[i - 1], a1 = a[i], b0 = b[i - 1], b1 = b[i]; if (a0 === null || a1 === null || b0 === null || b1 === null || a1 === undefined || b1 === undefined) continue;
        const x0 = this.x(i - 1 + shift), x1 = this.x(i + shift); g.fillStyle = a1 >= b1 ? up : down;
        g.beginPath(); g.moveTo(x0, this.y(a0)); g.lineTo(x1, this.y(a1)); g.lineTo(x1, this.y(b1)); g.lineTo(x0, this.y(b0)); g.closePath(); g.fill();
      }
    };
    if (c.band) fill(c.band[0], c.band[1], 0, this.strokeInk(c.cfg.color) + "14", this.strokeInk(c.cfg.color) + "14");
    if (c.cloud) fill(c.cloud.a, c.cloud.b, c.cloud.shift, this.theme.up + "24", this.theme.down + "24");
  }

  private volume(g: CanvasRenderingContext2D, c: Computed, from: number, to: number, height: number) {
    let max = 0; for (let i = from; i <= to; i++) max = Math.max(max, c.hist![i] ?? 0);
    if (!max) return;
    const area = Math.min(110, height * 0.18), w = Math.max(1, Math.floor(this.barW * 0.72));
    for (let i = from; i <= to; i++) { const v = c.hist![i] ?? 0, h = Math.max(1, (v / max) * area); g.fillStyle = (this.bars[i].c >= this.bars[i].o ? this.theme.up : this.theme.down) + "55"; g.fillRect(Math.round(this.x(i) - w / 2), height - h, w, h); }
  }

  private ownPane(g: CanvasRenderingContext2D, p: Pane, from: number, to: number) {
    const c = p.comp!, t = this.theme, pw = this.plotW();
    let lo = Infinity, hi = -Infinity;
    if (c.range) [lo, hi] = c.range; else {
      for (const s of [...c.lines.map(l => l.s), ...(c.hist ? [c.hist] : [])]) for (let i = from; i <= to; i++) { const v = s[i]; if (v !== null && v !== undefined) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
      if (!(hi >= lo)) { lo = 0; hi = 1; } if (hi === lo) { hi += Math.abs(hi) * 0.1 || 1; lo -= Math.abs(lo) * 0.1 || 1; } const pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
    }
    p.lo = lo; p.hi = hi;
    const y = (v: number) => p.top + 6 + ((hi - v) / (hi - lo)) * (p.height - 12);
    g.fillStyle = t.bg; g.fillRect(0, p.top, this.w, 1); g.strokeStyle = t.axis; g.lineWidth = 1; g.beginPath(); g.moveTo(0, p.top + 0.5); g.lineTo(this.w, p.top + 0.5); g.stroke();
    g.save(); g.beginPath(); g.rect(0, p.top, pw, p.height); g.clip();
    for (const v of c.guides ?? []) { g.setLineDash([4, 4]); g.strokeStyle = t.cross + "88"; g.beginPath(); g.moveTo(0, y(v)); g.lineTo(pw, y(v)); g.stroke(); g.setLineDash([]); }
    if (c.hist) { const w = Math.max(1, Math.floor(this.barW * 0.6)); for (let i = from; i <= to; i++) { const v = c.hist[i]; if (v === null || v === undefined) continue; g.fillStyle = (v >= 0 ? t.up : t.down) + "99"; const a = y(Math.max(0, v)), b = y(Math.min(0, v)); g.fillRect(Math.round(this.x(i) - w / 2), a, w, Math.max(1, b - a)); } }
    for (const l of c.lines) this.line(g, l.s, from, to, this.strokeInk(l.color), l.width ?? 1.5, y, undefined, l.dash ?? penFor(l.color).dash);
    g.restore();
    g.textAlign = "left"; g.fillStyle = t.text; g.fillText(indicatorTitle(c.cfg), 8, p.top + 13);
    const show = (v: number) => c.range ? String(v) : small(v);
    for (const v of c.range ? c.guides ?? [] : [hi - (hi - lo) * 0.15, lo + (hi - lo) * 0.15]) g.fillText(show(v), pw + 8, y(v));
  }

  private tag(g: CanvasRenderingContext2D, y: number, text: string, bg: string, fg: string, sub?: string) {
    const pw = this.plotW(), h = sub ? 30 : 18, m = this.panes[0]; if (y < m.top - 9 || y > this.h - TIME_H + 9) return;
    g.fillStyle = bg; g.fillRect(pw + 1, y - 9, this.axisW - 1, h); g.fillStyle = fg; g.textAlign = "left"; g.font = this.bold; g.fillText(text, pw + 8, y); g.font = this.font;
    if (sub) g.fillText(sub, pw + 8, y + 13);
  }

  private priceTags(g: CanvasRenderingContext2D) {
    const t = this.theme, pw = this.plotW(), m = this.panes[0], inside = (y: number) => y >= m.top && y <= m.top + m.height;
    const tones = { entry: t.strong, stop: t.down, target: t.up, order: t.text };
    const placed: { x: number; y: number; w: number }[] = [];
    for (const given of this.lines) {
      const l = this.held?.id === given.id ? { ...given, price: this.held.price } : given, y = this.y(l.price); if (!inside(y)) continue;
      const c = tones[l.tone]; g.strokeStyle = c; g.lineWidth = 1; g.setLineDash(orderPattern[l.tone]); g.beginPath(); g.moveTo(0, Math.round(y) + 0.5); g.lineTo(pw, Math.round(y) + 0.5); g.stroke(); g.setLineDash([]);
      const text = l.drag ? `⇕ ${l.label}` : l.label, w = g.measureText(text).width + 12, right = y - 10 < this.covered;
      // Under the price text the label moves to the right edge; labels at the same height sit side by side.
      let x = right ? pw - w - 8 : 8;
      for (const o of placed) if (Math.abs(o.y - y) < 19 && x < o.x + o.w && x + w > o.x) x = right ? o.x - w - 4 : o.x + o.w + 4;
      placed.push({ x, y, w });
      g.fillStyle = c; g.fillRect(x, y - 9, w, 18); g.fillStyle = textOn(c); g.textAlign = "left"; g.fillText(text, x + 6, y);
      this.tag(g, y, formatPrice(l.price, this.digits), c, textOn(c));
    }
    const last = this.bars[this.bars.length - 1], y = this.y(last.c); if (!inside(y)) return;
    const c = last.c >= last.o ? t.up : t.down;
    if (this.look.lastLine) { g.strokeStyle = c; g.setLineDash([2, 3]); g.lineWidth = 1; g.beginPath(); g.moveTo(0, Math.round(y) + 0.5); g.lineTo(pw, Math.round(y) + 0.5); g.stroke(); g.setLineDash([]); }
    const left = this.replay === null && !this.closeOnly ? last.t + TF_SECONDS[this.tf] - Date.now() / 1000 : 0;
    this.tag(g, y, formatPrice(last.c, this.digits), c, textOn(c), this.look.countdown && left > 0 && left <= TF_SECONDS[this.tf] ? countdown(left) : undefined);
  }

  private drawing(g: CanvasRenderingContext2D, d: Drawing, active: boolean) {
    const pts = d.points.map(a => this.px(a)), t = this.theme, pw = this.plotW(), ph = this.panes[0].height; if (!pts.length) return;
    const [a, b, c] = pts, paint = this.strokeInk(d.color);
    g.setLineDash(penFor(d.color).dash);
    g.strokeStyle = paint; g.fillStyle = paint; g.lineWidth = d.width; g.textAlign = "left";
    const seg = (p: Pt, q: Pt) => { g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); };
    const label = (text: string, x: number, y: number, bg: string) => { g.font = this.bold; const w = g.measureText(text).width + 14, left = clamp(x - w / 2, 4, Math.max(4, pw - w - 4)), top = clamp(y, 4, ph - 24); g.fillStyle = bg; round(g, left, top, w, 20, 5); g.fill(); g.fillStyle = textOn(bg); g.textAlign = "left"; g.fillText(text, left + 7, top + 10.5); g.font = this.font; };
    switch (d.tool) {
      case "trend": if (b) seg(a, b); break;
      case "ray": case "extended": if (b) seg(...extendLine(a, b, pw, ph, d.tool === "extended")); break;
      case "arrow": if (b) { seg(a, b); const r = Math.atan2(b.y - a.y, b.x - a.x), s = 8 + d.width * 2; g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x - s * Math.cos(r - 0.45), b.y - s * Math.sin(r - 0.45)); g.lineTo(b.x - s * Math.cos(r + 0.45), b.y - s * Math.sin(r + 0.45)); g.closePath(); g.fill(); } break;
      case "hline": seg({ x: 0, y: a.y }, { x: pw, y: a.y }); g.textAlign = "right"; g.fillText(formatPrice(d.points[0].p, this.digits), pw - 6, a.y - 9); break;
      case "vline": seg({ x: a.x, y: 0 }, { x: a.x, y: ph }); g.fillText(this.stamp(d.points[0].t, true), a.x + 6, ph - 12); break;
      case "rect": if (b) { g.fillStyle = paint + "22"; g.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); g.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); } break;
      case "channel": if (b) { seg(a, b); if (c) { const off = c.y - lineY(a, b, c.x), a2 = { x: a.x, y: a.y + off }, b2 = { x: b.x, y: b.y + off }; g.fillStyle = paint + "1c"; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(b2.x, b2.y); g.lineTo(a2.x, a2.y); g.closePath(); g.fill(); seg(a2, b2); g.setLineDash([5, 5]); g.lineWidth = 1; seg({ x: a.x, y: a.y + off / 2 }, { x: b.x, y: b.y + off / 2 }); g.setLineDash([]); } } break;
      case "fib": if (b) {
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), hues = FIB_LEVELS.map((_, i) => i % 2 ? t.text : paint);
        g.setLineDash([4, 4]); g.lineWidth = 1; seg(a, b); g.setLineDash([]); let prev: number | null = null;
        FIB_LEVELS.forEach((l, k) => { const p = d.points[1].p + (d.points[0].p - d.points[1].p) * l; if (p <= 0) return; const y = this.y(p); if (prev !== null) { g.fillStyle = hues[k] + "16"; g.fillRect(x0, Math.min(prev, y), x1 - x0, Math.abs(y - prev)); } g.strokeStyle = hues[k]; g.lineWidth = d.width > 2 ? 2 : 1; seg({ x: x0, y }, { x: x1, y }); g.fillStyle = hues[k]; g.fillText(`${l}  ${formatPrice(p, this.digits)}`, x0 + 5, y - 8); prev = y; });
      } break;
      case "measure": if (b) { const up = d.points[1].p >= d.points[0].p, col = up ? t.up : t.down; g.fillStyle = col + "26"; g.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); g.strokeStyle = col; g.lineWidth = 1; const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; seg({ x: mx, y: a.y }, { x: mx, y: b.y }); seg({ x: a.x, y: my }, { x: b.x, y: my }); const bars = timeToIndex(this.bars, d.points[1].t, TF_SECONDS[this.tf]) - timeToIndex(this.bars, d.points[0].t, TF_SECONDS[this.tf]); label(measureText(d.points[0], d.points[1], bars, this.digits, this.tf), mx, up ? b.y - 26 : b.y + 6, col); } break;
      case "long": case "short": if (b && c) {
        const x0 = Math.min(a.x, b.x), w = Math.abs(b.x - a.x), f = positionFigures(d)!;
        g.fillStyle = t.up + "2b"; g.fillRect(x0, Math.min(a.y, b.y), w, Math.abs(b.y - a.y)); g.fillStyle = t.down + "2b"; g.fillRect(x0, Math.min(a.y, c.y), w, Math.abs(c.y - a.y));
        g.lineWidth = 1; g.setLineDash(orderPattern.target); g.strokeStyle = t.up; seg({ x: x0, y: b.y }, { x: x0 + w, y: b.y }); g.setLineDash(orderPattern.stop); g.strokeStyle = t.down; seg({ x: x0, y: c.y }, { x: x0 + w, y: c.y }); g.setLineDash([]); g.strokeStyle = t.text; seg({ x: x0, y: a.y }, { x: x0 + w, y: a.y });
        const up = d.tool === "long", mid = x0 + w / 2;
        label(`Target ${formatPrice(d.points[1].p, this.digits)} (${f.rewardPct.toFixed(2)}%)`, mid, up ? b.y - 24 : b.y + 4, t.up); label(`Stop ${formatPrice(d.points[2].p, this.digits)} (${f.riskPct.toFixed(2)}%)`, mid, up ? c.y + 4 : c.y - 24, t.down);
        label(f.ratio === null ? "Move the stop to the other side" : `Reward/risk ${f.ratio.toFixed(2)}`, mid, a.y - 10, t.tag);
      } break;
      case "brush": g.lineCap = "round"; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke(); g.lineCap = "butt"; break;
      case "text": g.font = `600 ${11 + d.width * 1.5}px Inter, system-ui, sans-serif`; g.textBaseline = "alphabetic"; g.fillText(d.text ?? "", a.x, a.y); g.textBaseline = "middle"; g.font = this.font; break;
    }
    g.setLineDash([]);
    if (active && d.tool !== "brush") for (const p of pts) { g.beginPath(); g.arc(p.x, p.y, 5, 0, Math.PI * 2); g.fillStyle = t.bg; g.fill(); g.lineWidth = 2; g.strokeStyle = paint; g.stroke(); }
  }

  private overlay() {
    const g = this.o; if (!g) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.h);
    const c = this.cursor, n = this.shown.length;
    if (!n || !this.panes.length) { this.events.onHover?.(null); return; }
    const pw = this.plotW(), bottom = this.h - TIME_H, on = !!c && c.x < pw && c.y < bottom && this.mode !== "pan" && this.mode !== "pinch";
    const index = on ? clamp(Math.round(this.at(c!.x)), 0, n - 1) : n - 1, bar = this.shown[index];
    if (on) {
      const t = this.theme, i = Math.round(this.at(c!.x)), x = Math.round(this.x(i)) + 0.5, y = Math.round(c!.y) + 0.5;
      g.strokeStyle = t.cross; g.lineWidth = 1; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, bottom); g.moveTo(0, y); g.lineTo(pw, y); g.stroke(); g.setLineDash([]);
      g.font = this.font; g.textBaseline = "middle";
      const pane = this.panes.find(p => c!.y >= p.top && c!.y < p.top + p.height);
      if (pane && pane === this.panes[0]) this.tag(g, c!.y, formatPrice(this.price(c!.y), this.digits), t.tag, textOn(t.tag));
      else if (pane) { const v = pane.hi - ((c!.y - pane.top - 6) / (pane.height - 12)) * (pane.hi - pane.lo); this.tag(g, c!.y, Math.abs(v) >= 1000 ? compact(v) : v.toFixed(Math.abs(v) >= 10 ? 1 : 5), t.tag, textOn(t.tag)); }
      const text = this.stamp(indexToTime(this.shown, i, TF_SECONDS[this.tf]), true), w = g.measureText(text).width + 16, left = clamp(x - w / 2, 0, pw - w);
      g.fillStyle = t.tag; g.fillRect(left, bottom + 2, w, TIME_H - 5); g.fillStyle = textOn(t.tag); g.textAlign = "center"; g.fillText(text, left + w / 2, bottom + TIME_H / 2 + 0.5);
    }
    const values = this.comps.map(k => {
      const nums = k.cfg.kind === "volume" ? [this.bars[index]?.v ?? 0] : k.lines.map(l => l.s[index]).filter((v): v is number => v !== null && v !== undefined);
      const osc = ["rsi", "stoch", "adx", "cci", "willr", "mfi"].includes(k.cfg.kind), text = nums.map(v => k.cfg.kind === "volume" || k.cfg.kind === "obv" ? compact(v) : k.cfg.kind === "roc" ? `${v.toFixed(2)}%` : osc ? v.toFixed(1) : v.toFixed(this.digits)).join("  ");
      return { id: k.cfg.id, text: text || (k.cfg.kind === "sessions" || k.cfg.kind === "profile" ? "" : "—"), color: this.strokeInk(k.cfg.color) };
    });
    this.events.onHover?.({ bar, prev: this.shown[index - 1] ?? null, index, live: !on, values });
  }

  /* ---------------------------------------------------------------- input */

  private point(e: { clientX: number; clientY: number }): Pt { const r = this.host.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private inPlot(p: Pt) { return p.x < this.plotW() && p.y < (this.panes[0]?.height ?? 0); }

  private zoomAt(factor: number, x: number) {
    const i = this.at(x), next = clamp(this.barW * factor, MIN_BAR, MAX_BAR);
    this.barW = next; this.right = i + (this.plotW() - x) / next; this.bound(); this.draw();
  }
  private bound() { const n = this.bars.length, room = this.plotW() / this.barW; this.right = clamp(this.right, Math.min(4, n - 1), n - 1 + room * 0.85); }

  private hit(p: Pt, touch: boolean): { d: Drawing; handle: number } | null {
    if (this.hideDrawings) return null;
    const grab = touch ? 20 : 9, near = touch ? 14 : 6, pw = this.plotW(), ph = this.panes[0]?.height ?? 0, sel = this.current();
    if (sel && sel.tool !== "brush") { const k = sel.points.findIndex(a => { const q = this.px(a); return Math.hypot(q.x - p.x, q.y - p.y) <= grab; }); if (k >= 0) return { d: sel, handle: k }; }
    let best: Drawing | null = null, dist = near;
    for (const d of this.drawings) { const v = hitDistance(d, d.points.map(a => this.px(a)), p, pw, ph); if (v <= dist) { dist = v; best = d; } }
    return best ? { d: best, handle: -1 } : null;
  }

  private down = (e: PointerEvent) => {
    if (!this.shown.length || !this.panes.length || (e.pointerType === "mouse" && e.button !== 0)) return;
    this.host.focus?.({ preventScroll: true });
    cancelAnimationFrame(this.glide); this.speed = 0;
    const p = this.point(e), touch = e.pointerType !== "mouse"; this.pointers.set(e.pointerId, p);
    try { this.host.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    clearTimeout(this.pressTimer);
    if (this.pointers.size === 2 && !this.draft) {
      const [a, b] = [...this.pointers.values()]; this.mode = "pinch"; this.cursor = null; this.touchCross = false;
      this.start = { ...this.start, span: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), barW: this.barW, mid: this.at((a.x + b.x) / 2), moved: true }; return;
    }
    if (this.pointers.size > 1) return;
    this.start = { ...this.start, x: p.x, y: p.y, right: this.right, barW: this.barW, lo: this.lo, hi: this.hi, moved: false, handle: -1 };
    this.lastMove = { x: p.x, at: e.timeStamp };
    if (p.x >= this.plotW()) { this.mode = p.y < this.panes[0].height ? "scaleY" : null; return; }
    if (p.y >= this.h - TIME_H) { this.mode = "scaleX"; return; }
    if (this.tool && this.inPlot(p)) { this.beginDraw(p); return; }
    const line = this.inPlot(p) ? this.lineAt(p, touch) : null;
    if (line) { this.mode = "line"; this.held = { id: line.id, price: line.price }; return; }
    const found = this.inPlot(p) ? this.hit(p, touch) : null;
    if (found && !found.d.locked && (found.handle >= 0 || found.d.id === this.selected || !touch)) {
      this.start.before = JSON.stringify(this.drawings); this.start.anchors = found.d.points.map(a => ({ ...a })); this.start.handle = found.handle; this.start.at = this.anchor(p);
      this.select(found.d.id); this.mode = found.handle >= 0 ? "handle" : "move"; return;
    }
    if (this.touchCross) { this.mode = "cross"; this.cursor = p; this.drawTop(); return; }
    this.mode = "pan";
    if (touch) this.pressTimer = setTimeout(() => { if (this.mode === "pan" && !this.start.moved) { this.mode = "cross"; this.touchCross = true; this.cursor = p; this.drawTop(); } }, 320);
  };

  private move = (e: PointerEvent) => {
    const p = this.point(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
    else if (e.pointerType !== "mouse") return;
    const dx = p.x - this.start.x, dy = p.y - this.start.y;
    if (this.mode && Math.hypot(dx, dy) > (e.pointerType === "mouse" ? 3 : 7)) this.start.moved = true;
    switch (this.mode) {
      case "pinch": {
        if (this.pointers.size < 2) return;
        const [a, b] = [...this.pointers.values()], x = (a.x + b.x) / 2;
        this.barW = clamp(this.start.barW * (Math.hypot(a.x - b.x, a.y - b.y) / this.start.span), MIN_BAR, MAX_BAR); this.right = this.start.mid + (this.plotW() - x) / this.barW; this.bound(); this.draw(); return;
      }
      case "pan": {
        if (!this.start.moved) return;
        clearTimeout(this.pressTimer); this.cursor = null;
        this.right = this.start.right - dx / this.barW; this.bound();
        if (!this.auto) { const shift = (dy / this.panes[0].height) * (this.start.hi - this.start.lo); this.lo = this.start.lo + shift; this.hi = this.start.hi + shift; }
        const dt = e.timeStamp - this.lastMove.at; if (dt > 0) this.speed = 0.7 * ((p.x - this.lastMove.x) / dt) + 0.3 * this.speed; this.lastMove = { x: p.x, at: e.timeStamp };
        this.draw(); return;
      }
      case "scaleY": { if (!this.start.moved) return; if (this.auto) this.setAuto(false); const k = Math.exp(dy / 180), mid = (this.start.lo + this.start.hi) / 2, half = ((this.start.hi - this.start.lo) / 2) * k; this.lo = mid - half; this.hi = mid + half; this.draw(); return; }
      case "scaleX": { this.barW = clamp(this.start.barW * Math.exp(-dx / 160), MIN_BAR, MAX_BAR); this.right = this.start.right; this.draw(); return; }
      case "draw": this.cursor = p; this.extendDraft(p); this.draw(); return;
      case "line": if (this.held && this.start.moved && this.lines.find(l => l.id === this.held!.id)?.drag) { this.held.price = Number(this.price(clamp(p.y, 4, this.panes[0].height - 4)).toFixed(this.digits)); this.draw(); } return;
      case "handle": case "move": this.dragDrawing(p); return;
      case "cross": this.cursor = p; this.drawTop(); return;
    }
    // Mouse moving with no button pressed
    this.cursor = p;
    if (this.draft) { this.extendDraft(p); this.draw(); } else this.drawTop();
    if (!this.tool) this.host.style.cursor = p.x >= this.plotW() ? "ns-resize" : p.y >= this.h - TIME_H ? "ew-resize" : this.inPlot(p) && this.hit(p, false) ? "pointer" : "crosshair";
  };

  private up = (e: PointerEvent) => {
    const p = this.point(e), mode = this.mode, touch = e.pointerType !== "mouse"; this.pointers.delete(e.pointerId); clearTimeout(this.pressTimer);
    if (mode === "pinch") { if (this.pointers.size === 0) this.mode = null; return; }
    if (this.pointers.size) return;
    this.mode = null;
    if (mode === "line") { const h = this.held, moved = this.start.moved, can = this.lines.find(l => l.id === h?.id)?.drag; if (h && !moved) { this.held = null; this.events.onLineTap?.(h.id); } else if (h && can) this.events.onLineMove?.(h.id, h.price); else this.held = null; this.draw(); return; }
    if (mode === "draw") { this.endPress(p); if (touch) this.cursor = null; this.draw(); return; }
    if (mode === "handle" || mode === "move") {
      if (this.start.moved) { this.remember(this.start.before); this.commit(); } return;
    }
    if (mode === "pan" && !this.start.moved) {
      // A tap: pick a drawing, or let go of the current one.
      const found = this.inPlot(p) ? this.hit(p, touch) : null; this.select(found?.d.id ?? null);
      if (found?.d.tool === "text" && found.d.id === this.selected && !found.d.locked && e.detail > 1) this.events.onTextNeeded?.({ ...found.d });
      return;
    }
    if (mode === "cross" && !this.start.moved && this.start.x === p.x) { this.touchCross = false; this.cursor = null; this.drawTop(); return; }
    if (mode === "pan" && touch && Math.abs(this.speed) > 0.25 && e.timeStamp - this.lastMove.at < 60) this.coast();
  };
  private coast() {
    let last = performance.now();
    const go = (now: number) => {
      const dt = Math.min(40, now - last); last = now; const before = this.right;
      this.right -= (this.speed * dt) / this.barW; this.speed *= Math.exp(-dt / 260); this.bound(); this.paint();
      if (!this.dead && Math.abs(this.speed) > 0.02 && this.right !== before) this.glide = requestAnimationFrame(go);
    };
    this.glide = requestAnimationFrame(go);
  }
  private cancel = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId); clearTimeout(this.pressTimer);
    if (this.mode === "handle" || this.mode === "move") { this.drawings = JSON.parse(this.start.before); }
    if (this.mode === "draw" && this.draft?.tool === "brush") this.draft = null;
    if (!this.pointers.size) this.mode = null; this.draw();
  };
  private leave = (e: PointerEvent) => { if (e.pointerType === "mouse" && !this.mode) { this.cursor = null; this.drawTop(); } };
  private menu = (e: Event) => { if (this.pointers.size || this.touchCross) e.preventDefault(); };
  /** While the crosshair, a drawing or a pinch is active, the page must not scroll underneath. */
  private touchMove = (e: TouchEvent) => { if (e.cancelable && (this.mode === "cross" || this.mode === "draw" || this.mode === "handle" || this.mode === "move" || this.mode === "line" || this.mode === "pinch" || e.touches.length > 1)) e.preventDefault(); };
  private wheel = (e: WheelEvent) => {
    if (!this.shown.length) return; e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : 1, dx = e.deltaX * unit, dy = e.deltaY * unit, p = this.point(e);
    if (p.x >= this.plotW()) { const k = Math.exp(dy / 600), mid = (this.lo + this.hi) / 2, half = ((this.hi - this.lo) / 2) * k; if (this.auto) this.setAuto(false); this.lo = mid - half; this.hi = mid + half; this.draw(); return; }
    if (Math.abs(dx) > Math.abs(dy) || e.shiftKey) { this.right += (dx || dy) / this.barW; this.bound(); this.draw(); } else this.zoomAt(Math.exp(-dy / 420), p.x);
  };
  private double = (e: MouseEvent) => {
    const p = this.point(e); if (p.x >= this.plotW()) return this.setAuto(true); if (p.y >= this.h - TIME_H) { this.barW = 8; this.toNewest(); return; }
    const found = this.inPlot(p) ? this.hit(p, false) : null; if (found?.d.tool === "text" && !found.d.locked) this.events.onTextNeeded?.({ ...found.d });
  };
  private key = (e: KeyboardEvent) => {
    const cmd = e.ctrlKey || e.metaKey, k = e.key;
    if (cmd && k.toLowerCase() === "z") { if (e.shiftKey) this.redo(); else this.undo(); }
    else if (cmd && k.toLowerCase() === "y") this.redo();
    else if (cmd || e.altKey) return;
    else if (k === "Delete" || k === "Backspace") this.removeSelected();
    else if (k === "Escape") { if (this.draft || this.tool) { this.setTool(null); this.events.onToolDone?.(); } else if (this.selected) this.select(null); else return; }
    else if (k === "ArrowLeft" || k === "ArrowRight") { this.right += (k === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 20 : 3); this.bound(); this.draw(); }
    else if (k === "+" || k === "=") this.zoom(1.2); else if (k === "-") this.zoom(1 / 1.2); else if (k === "End") this.toNewest();
    else return;
    e.preventDefault(); e.stopPropagation();
  };

  /* ---------------------------------------------------------------- making and moving drawings */

  private beginDraw(p: Pt) {
    this.mode = "draw"; this.cursor = p;
    const tool = this.tool!, a = this.anchor(p);
    if (tool === "brush") { this.draft = { id: newId(), tool, points: [a], color: this.color, width: this.width }; return; }
    if (this.draft) { this.draft.points[this.draft.points.length - 1] = a; this.draw(); return; }
    if (toolSpec(tool).clicks === 1) return;
    this.draft = { id: newId(), tool, points: [a, { ...a }], color: this.color, width: this.width }; this.draw();
  }
  private extendDraft(p: Pt) {
    const d = this.draft; if (!d) return;
    if (d.tool === "brush") {
      if (this.mode !== "draw" || d.points.length >= 600) return;
      const i = this.at(p.x), t = timeAt(this.bars, i, TF_SECONDS[this.tf]), last = this.px(d.points[d.points.length - 1]);
      if (Math.hypot(last.x - p.x, last.y - p.y) > 2) d.points.push({ t, p: Math.max(this.price(p.y), 1e-12) }); return;
    }
    d.points[d.points.length - 1] = this.anchor(p);
  }
  /** Finger or button released: place a point. Press-drag-release places two at once. */
  private endPress(p: Pt) {
    const tool = this.tool; if (!tool) return;
    const spec = toolSpec(tool), a = this.anchor(p);
    if (tool === "brush") { if (this.draft && this.draft.points.length > 2) this.finish(this.draft); else this.draft = null; return; }
    if (tool === "long" || tool === "short") return this.finish(this.position(tool, a));
    if (spec.clicks === 1) { if (this.inPlot(p)) this.finish({ id: newId(), tool, points: [a], color: this.color, width: this.width, ...(tool === "text" ? { text: "" } : {}) }); return; }
    const d = this.draft; if (!d) return;
    d.points[d.points.length - 1] = a;
    // The first tap only sets the start; the next tap (or the end of a drag) sets the following point.
    const first = d.points.length === 2 && !this.start.moved && d.points[0].t === a.t && Math.abs(this.y(d.points[0].p) - p.y) < 6; if (first) return;
    if (d.points.length < spec.clicks) { d.points.push({ ...a }); return; }
    this.finish(d);
  }
  private position(tool: "long" | "short", a: Anchor): Drawing {
    const span = this.fn(a.p), step = (this.hi - this.lo) * 0.12, dir = tool === "long" ? 1 : -1, wide = Math.max(8, Math.round(Math.min(130, this.plotW() * 0.4) / this.barW));
    const end = indexToTime(this.bars, timeToIndex(this.bars, a.t, TF_SECONDS[this.tf]) + wide, TF_SECONDS[this.tf]);
    return { id: newId(), tool, color: tool === "long" ? pens[0].id : pens[3].id, width: 1, points: [a, { t: end, p: this.un(span + dir * step * 2) }, { t: a.t, p: this.un(span - dir * step) }] };
  }
  private finish(d: Drawing) {
    this.remember(); this.drawings = [...this.drawings, d]; this.draft = null;
    if (!this.stay || d.tool === "text") { this.tool = null; this.setTouch(); this.events.onToolDone?.(); this.select(d.tool === "brush" ? null : d.id); }
    this.commit(); if (d.tool === "text") this.events.onTextNeeded?.({ ...d });
  }
  private dragDrawing(p: Pt) {
    const d = this.current(); if (!d || !this.start.moved) return;
    const sec = TF_SECONDS[this.tf], a = this.anchor(p);
    if (this.mode === "handle") {
      const k = this.start.handle, pts = this.start.anchors.map(x => ({ ...x }));
      if (d.tool === "long" || d.tool === "short") {
        if (k === 0) { const di = a.p; pts[0] = { t: a.t, p: di }; pts[2].t = a.t; } else if (k === 1) pts[1] = a; else pts[2] = { t: pts[0].t, p: a.p };
      } else pts[k] = a;
      d.points = pts;
    } else {
      const di = Math.round(timeToIndex(this.bars, a.t, sec) - timeToIndex(this.bars, this.start.at.t, sec)), dv = this.fn(a.p) - this.fn(this.start.at.p);
      d.points = this.start.anchors.map(q => ({ t: timeAt(this.bars, timeToIndex(this.bars, q.t, sec) + di, sec), p: this.un(this.fn(q.p) + dv) })).map(q => ({ t: q.t, p: Math.max(q.p, 1e-12) }));
    }
    this.cursor = p; this.draw();
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** Short number for indicator scales: three meaningful figures. */
const small = (v: number) => (Math.abs(v) >= 1000 ? compact(v) : v === 0 ? "0" : v.toFixed(Math.min(10, Math.max(0, 2 - Math.floor(Math.log10(Math.abs(v)))))));
const two = (n: number) => String(n).padStart(2, "0");
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
function nice(raw: number): number { const e = 10 ** Math.floor(Math.log10(raw || 1)), f = raw / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; }
function countdown(s: number): string { const n = Math.floor(s), d = Math.floor(n / 86_400), h = Math.floor((n % 86_400) / 3600), m = Math.floor((n % 3600) / 60); return d ? `${d}d ${h}h` : h ? `${h}:${two(m)}:${two(n % 60)}` : `${two(m)}:${two(n % 60)}`; }
function round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
/** Like indexToTime, but keeps the fraction (brush strokes and moved drawings stay smooth). */
function timeAt(bars: readonly Candle[], i: number, sec: number): number {
  const n = bars.length; if (!n) return 0; if (i >= n - 1) return bars[n - 1].t + (i - n + 1) * sec; if (i < 0) return bars[0].t + i * sec;
  const k = Math.floor(i); return bars[k].t + (i - k) * (bars[k + 1].t - bars[k].t);
}

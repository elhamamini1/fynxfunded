import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { Pause, Play } from "lucide-react";
import { formatPrice, priceDigits } from "@/trade-chart/bars";
import { cn } from "@/lib/utils";
import { joined, type BoardRow } from "./stage";
import { ring } from "./shared";

interface Dot { x: number; y: number; tx: number; ty: number; shade: number; ease: number; phase: number; size: number }
type Shape = "mark" | "line" | "candles";
const HOLD = 7000;
function rng(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

/** Sends every dot to its place in a shape. Shades: 0 faint, 1 grey, 2 bright, 3 mint. */
function aim(dots: Dot[], shape: Shape, w: number, h: number, line: readonly number[]) {
  const r = rng(99 + shape.length), spread = () => (r() + r() + r() - 1.5) / 1.5, lo = Math.min(...line), hi = Math.max(...line), at = (v: number) => (hi - v) / (hi - lo || 1);
  const bars = shape === "candles" ? joined(line, 4) : [], entry = Math.round(line.length * 0.3);
  for (const d of dots) {
    let x = 0, y = 0, shade = 1;
    if (shape === "mark") {
      // The three bars of the FYNX mark, cut by one slanted edge.
      const s = Math.min(w * 0.8, h * 0.9); let v = 0, edge = 0;
      do { v = [0, 0.365, 0.73][Math.floor(r() * 3)] + r() * 0.255; edge = 1 - 0.62 * v; x = r(); } while (x > edge);
      if (r() < 0.07) { x += spread() * 0.16; v += spread() * 0.1; }
      x = (w - s) / 2 + x * s; y = (h - s) / 2 + v * s; shade = r() < 0.5 ? 1 : 2;
    } else if (shape === "line") {
      const u = r() * (line.length - 1), i = Math.min(line.length - 2, Math.floor(u)), price = line[i] + (line[i + 1] - line[i]) * (u - i);
      x = (u / (line.length - 1)) * w; y = h * (0.08 + at(price) * 0.6);
      if (r() < 0.5) { x += spread() * 2; y += spread() * 2.6; shade = u > entry ? 3 : 2; } else { const t = r(); y += t * t * (h * 0.97 - y); shade = t < 0.3 ? 1 : 0; }
    } else {
      const i = Math.floor(r() * bars.length), [o, top, low, c] = bars[i], each = w / bars.length, mid = (i + 0.5) * each, up = c >= o, place = (v: number) => h * (0.06 + at(v) * 0.86);
      if (r() < 0.16) { x = mid + spread() * 1.2; y = place(top) + r() * (place(low) - place(top)); } else { const a = Math.min(place(o), place(c)); x = mid + (r() - 0.5) * each * 0.56; y = a + r() * Math.max(h * 0.03, Math.abs(place(o) - place(c))); }
      shade = up ? (r() < 0.6 ? 3 : 2) : r() < 0.7 ? 1 : 0;
    }
    d.tx = x; d.ty = y; d.shade = shade;
  }
}

/**
 * Points of light that form the FYNX mark, then today's real Bitcoin price as a
 * line and as candles. Without prices only the mark is shown. Stands still when
 * the visitor asks for less motion.
 */
export default function Field({ row }: { row?: BoardRow }) {
  const { resolvedTheme } = useTheme(), dark = resolvedTheme !== "light", canvas = useRef<HTMLCanvasElement>(null), bars = useRef<(HTMLSpanElement | null)[]>([]);
  const line = useMemo(() => row?.line ?? [], [row?.line]), priced = line.length > 8, [shape, setShape] = useState(0), [playing, setPlaying] = useState(true);
  const shapes: { id: Shape; label: string; text: string }[] = [{ id: "mark", label: "FYNX Trade", text: "Stocks, crypto, forex and more in one place" }];
  if (priced && row) { const up = (row.change ?? 0) >= 0; shapes.push({ id: "line", label: row.name, text: `${row.name}, last 24 hours: ${formatPrice(row.price!, Math.min(2, priceDigits(row.price!)))}, ${up ? "up" : "down"} ${Math.abs(row.change ?? 0).toFixed(2)}%` }, { id: "candles", label: "Candles", text: "The same 24 hours, drawn as two-hour candles" }); }
  const now = shapes[Math.min(shape, shapes.length - 1)], live = useRef({ shape, count: shapes.length, playing, dark, id: now.id, line, since: 0, pick: setShape }); Object.assign(live.current, { shape, count: shapes.length, playing, dark, id: now.id, line });
  const again = useRef<() => void>(() => {});

  useEffect(() => {
    const c = canvas.current; if (!c || typeof IntersectionObserver === "undefined" || typeof ResizeObserver === "undefined") return;
    const g = c.getContext("2d"); if (!g) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)"); let w = 0, h = 0, dots: Dot[] = [], frame = 0, seen = true, mouse = [-999, -999];
    const draw = (t: number) => {
      const s = live.current, still = calm.matches, tint = s.dark ? ["#4b524e", "#98a09c", "#f3f5f4", "#8fe8c2"] : ["#c3cac6", "#7c8580", "#0c0f0d", "#0d7a54"]; g.clearRect(0, 0, w, h);
      for (const d of dots) {
        if (still) { d.x = d.tx; d.y = d.ty; continue; }
        d.x += (d.tx - d.x) * d.ease; d.y += (d.ty - d.y) * d.ease;
        const dx = d.x - mouse[0], dy = d.y - mouse[1], near = dx * dx + dy * dy; if (near < 3600) { const f = (1 - near / 3600) * 3; d.x += (dx / 60) * f; d.y += (dy / 60) * f; }
      }
      tint.forEach((color, k) => { g.fillStyle = color; const sway = still ? 0 : 0.9; for (const d of dots) if (d.shade === k) g.fillRect(d.x + Math.sin(t / 900 + d.phase) * sway, d.y + Math.cos(t / 1100 + d.phase) * sway, d.size, d.size); });
    };
    const step = (t: number) => {
      const s = live.current; if (!s.since) s.since = t;
      if (!s.playing || calm.matches || s.count < 2) s.since = t;
      const share = s.playing && !calm.matches && s.count > 1 ? (t - s.since) / HOLD : 1;
      if (share >= 1 && s.playing && !calm.matches && s.count > 1) { s.since = t; s.pick(i => (i + 1) % s.count); }
      bars.current.forEach((b, i) => { if (b) b.style.transform = `scaleX(${i === s.shape ? Math.min(1, share) : 0})`; });
      draw(t); frame = seen && !calm.matches ? requestAnimationFrame(step) : 0;
    };
    const run = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(step); };
    const place = () => { aim(dots, live.current.id, w, h, live.current.line); live.current.since = 0; run(); };
    const fit = () => {
      if (!c.offsetWidth || (c.offsetWidth === w && c.offsetHeight === h)) return;
      w = c.offsetWidth; h = c.offsetHeight; const d = Math.min(2, window.devicePixelRatio || 1), r = rng(4242); c.width = w * d; c.height = h * d; g.setTransform(d, 0, 0, d, 0, 0);
      dots = Array.from({ length: w < 500 ? 3600 : 7600 }, () => ({ x: 0, y: 0, tx: 0, ty: 0, shade: 1, ease: 0.03 + r() * 0.07, phase: r() * 6.28, size: r() < 0.16 ? 1.9 : 1.25 }));
      aim(dots, live.current.id, w, h, live.current.line); for (const d of dots) { d.x = d.tx; d.y = d.ty; } run();
    };
    again.current = place;
    const size = new ResizeObserver(fit), view = new IntersectionObserver(e => { seen = e[0].isIntersecting; if (seen) run(); }), move = (e: PointerEvent) => { const b = c.getBoundingClientRect(); mouse = [e.clientX - b.left, e.clientY - b.top]; }, leave = () => { mouse = [-999, -999]; };
    size.observe(c); view.observe(c); c.addEventListener("pointermove", move); c.addEventListener("pointerleave", leave); calm.addEventListener("change", run); fit();
    return () => { cancelAnimationFrame(frame); size.disconnect(); view.disconnect(); c.removeEventListener("pointermove", move); c.removeEventListener("pointerleave", leave); calm.removeEventListener("change", run); again.current = () => {}; };
  }, []);
  useEffect(() => { again.current(); }, [now.id, dark, playing]);
  useEffect(() => { if (shape >= shapes.length) setShape(0); }, [shape, shapes.length]);

  return <div className="min-w-0">
    <canvas ref={canvas} role="img" aria-label="Points of light that form the FYNX mark, the Bitcoin price of the last 24 hours, and candles" className="block h-[clamp(250px,34vw,490px)] w-full" />
    {shapes.length > 1 && <div className="mt-3.5 flex items-start gap-2.5"><div className="grid flex-1 grid-cols-3 gap-2.5">{shapes.map((s, i) => <button key={s.id} type="button" aria-pressed={i === shape} onClick={() => setShape(i)} className={cn("min-h-11 text-left text-sm", i === shape ? "text-foreground" : "text-muted-foreground hover:text-foreground", ring)}><span className="mb-2.5 block h-0.5 bg-border"><span ref={e => { bars.current[i] = e; }} className="block h-0.5 origin-left bg-foreground" style={{ transform: "scaleX(0)" }} /></span>{s.label}</button>)}</div>
      <button type="button" onClick={() => setPlaying(v => !v)} aria-label={playing ? "Pause animation" : "Play animation"} className={cn("-mr-3 grid h-11 w-11 place-items-center", ring)}>{playing ? <Pause size={15} /> : <Play size={15} />}</button></div>}
    <p className="mt-1 text-sm text-muted-foreground">{now.text}</p>
  </div>;
}

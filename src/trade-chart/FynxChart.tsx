import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowUpRight, Brush, Camera, ChevronDown, Copy, Eye, EyeOff, Lock, Magnet, Maximize2, Minimize2, Minus, MousePointer2, MoveDiagonal, MoveUpRight, Pause, Pencil, Play,
  Redo2, Repeat, RotateCcw, Rows3, Ruler, Search, Settings2, SkipForward, SlidersHorizontal, Square, SeparatorVertical, StepForward, Trash2, TrendingDown, TrendingUp, Type, Undo2, Unlock, X,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { compact, formatPrice } from "./bars";
import { loadDrawings, saveDrawings, TOOLS, toolSpec } from "./drawings";
import { COLOR_PENS, ink, pens, penFor, textOn } from "./ink";
import { ChartEngine, type HoverInfo } from "./engine";
import { FeedError, loadBars, subscribe, type FeedState } from "./feeds";
import { indicatorSpec, INDICATORS, indicatorTitle } from "./indicators";
import ChartSettings from "./ChartSettings";
import MarketPicker from "./MarketPicker";
import { rememberToken } from "./markets";
import { colorsOf, type ChartColors } from "./palettes";
import { onLook, readPrefs, saveLook, savePrefs, usableTimeframe, type ChartPrefs } from "./prefs";
import { CHART_TYPES, TIMEFRAMES, type ChartType, type Drawing, type IndicatorConfig, type Market, type PriceLine, type Timeframe, type ToolId, type TradeMark } from "./types";

const TOOL_ICONS: Record<ToolId, ReactNode> = {
  trend: <MoveDiagonal size={17} />, ray: <ArrowUpRight size={17} />, extended: <MoveDiagonal size={17} className="rotate-12" strokeWidth={1.4} />, arrow: <MoveUpRight size={17} />,
  hline: <Minus size={17} />, vline: <SeparatorVertical size={17} />, channel: <Repeat size={17} />, rect: <Square size={16} />, fib: <Rows3 size={17} />,
  long: <TrendingUp size={17} />, short: <TrendingDown size={17} />, measure: <Ruler size={17} />, brush: <Brush size={17} />, text: <Type size={17} />,
};
const RANGES: readonly { label: string; seconds: number; tf: Timeframe }[] = [
  { label: "1D", seconds: 86_400, tf: "5m" }, { label: "5D", seconds: 5 * 86_400, tf: "15m" }, { label: "1M", seconds: 30 * 86_400, tf: "1H" },
  { label: "3M", seconds: 91 * 86_400, tf: "4H" }, { label: "1Y", seconds: 365 * 86_400, tf: "1D" }, { label: "5Y", seconds: 5 * 365 * 86_400, tf: "1W" },
];
const STATE_TEXT: Record<FeedState, string> = { connecting: "Connecting", live: "Live", polling: "Updates every 20 s", daily: "Daily rate", retrying: "Reconnecting" };
const MAX_BARS = 20_000;

export interface FynxChartProps {
  market: Market;
  onMarket: (m: Market) => void;
  dark: boolean;
  /** Levels from the trader's own account on this market. */
  lines?: PriceLine[];
  /** Offered when the source has daily prices only. */
  onOtherChart?: () => void;
  /** The trader dragged a stop, target or order line; resolve false to put it back. */
  onLineMove?: (id: string, price: number) => Promise<boolean>;
  onLineTap?: (id: string) => void;
  /** The newest price while the chart is live. */
  onPrice?: (marketId: string, price: number) => void;
  /** The trader's own buys and sells on this market. */
  marks?: TradeMark[];
  /** Charts beside the first one (1, 2, 3) remember their own timeframe and indicators. */
  slot?: number;
  /** A small chart beside others: short toolbar and labels. */
  compact?: boolean;
  /** Extra controls at the end of the toolbar. */
  extra?: ReactNode;
}

/**
 * The FYNX chart: our own engine, drawing tools, indicators, replay and market
 * search. Prices come from public sources and are for display only.
 */
export default function FynxChart({ market, onMarket, dark, lines, onOtherChart, onLineMove, onLineTap, onPrice, marks, slot = 0, compact = false, extra }: FynxChartProps) {
  const host = useRef<HTMLDivElement>(null), engine = useRef<ChartEngine | null>(null), root = useRef<HTMLElement>(null);
  useEffect(() => { if (engine.current) engine.current.covered = (root.current?.querySelector<HTMLElement>("[data-testid=chart-legend]")?.offsetHeight ?? 0) + 8; });
  const [prefs, setPrefs] = useState<ChartPrefs>(() => readPrefs(slot));
  const change = useCallback((next: Partial<ChartPrefs>) => setPrefs(p => { const v = { ...p, ...next }; savePrefs(v, slot); return v; }), [slot]);
  const [settings, setSettings] = useState(false), colors = useMemo(() => colorsOf(prefs.look, dark), [prefs.look, dark]);
  useEffect(() => onLook(look => setPrefs(p => ({ ...p, look }))), []);
  const tf = usableTimeframe(prefs.timeframe, market.timeframes);
  const [status, setStatus] = useState<"loading" | "ready" | "empty" | "error">("loading"), [problem, setProblem] = useState(""), [attempt, setAttempt] = useState(0);
  const [feed, setFeed] = useState<FeedState>("connecting");
  const [tool, setTool] = useState<ToolId | null>(null), [drawOpen, setDrawOpen] = useState(false), [hidden, setHidden] = useState(false);
  const [selected, setSelected] = useState<Drawing | null>(null), [note, setNote] = useState<{ id: string; text: string } | null>(null);
  const [picker, setPicker] = useState(false), [indicators, setIndicators] = useState(false), [full, setFull] = useState(false);
  const [auto, setAuto] = useState(true), [away, setAway] = useState(false);
  const [replay, setReplay] = useState<{ on: boolean; playing: boolean; speed: number }>({ on: false, playing: false, speed: 2 }), [message, setMessage] = useState("");
  const hover = useRef<((h: HoverInfo | null) => void) | null>(null), older = useRef<() => void>(() => {}), marketId = useRef(market.id), span = useRef<number | null>(null);
  marketId.current = market.id;
  const outside = useRef({ onLineMove, onLineTap, onPrice }); outside.current = { onLineMove, onLineTap, onPrice };

  useEffect(() => {
    if (!host.current) return;
    const e = new ChartEngine(host.current, {
      onHover: h => hover.current?.(h), onSelect: setSelected, onAuto: setAuto, onAway: setAway, onToolDone: () => setTool(null),
      onDrawings: list => saveDrawings(marketId.current, list), onNeedOlder: () => older.current(), onTextNeeded: d => setNote({ id: d.id, text: d.text ?? "" }),
      onLineTap: id => outside.current.onLineTap?.(id),
      onLineMove: (id, price) => { const move = outside.current.onLineMove; if (!move) e.releaseLine(); else void move(id, price).then(ok => { if (!ok) e.releaseLine(); }); },
    });
    engine.current = e;
    return () => { e.destroy(); engine.current = null; };
  }, []);
  useEffect(() => { engine.current?.setTheme(dark); }, [dark]);
  useEffect(() => { engine.current?.setLook(prefs.look); }, [prefs.look]);
  useEffect(() => { engine.current?.setMarks(marks ?? []); }, [marks]);
  useEffect(() => { engine.current?.setType(prefs.type); }, [prefs.type]);
  useEffect(() => { engine.current?.setIndicators(prefs.indicators); }, [prefs.indicators]);
  useEffect(() => { engine.current?.setZone(prefs.zone); }, [prefs.zone]);
  useEffect(() => { engine.current?.setLog(prefs.log); }, [prefs.log]);
  useEffect(() => { engine.current?.setMagnet(prefs.magnet); engine.current?.setStay(prefs.stay); }, [prefs.magnet, prefs.stay]);
  useEffect(() => { engine.current?.setHideDrawings(hidden); }, [hidden]);
  useEffect(() => { engine.current?.setTool(tool); }, [tool]);
  useEffect(() => { engine.current?.setLines(lines ?? []); }, [lines]);
  useEffect(() => { engine.current?.setDrawings(loadDrawings(market.id)); setNote(null); setTool(null); }, [market.id]);

  // Bars: load a page of history, then follow the live prices.
  useEffect(() => {
    let active = true, stop: (() => void) | undefined, loadingOlder = false, more = true;
    const e = engine.current; if (!e) return;
    setStatus("loading"); setFeed("connecting"); setReplay(r => ({ ...r, on: false, playing: false }));
    e.setData([], { tf, digits: market.digits, closeOnly: market.closeOnly }); older.current = () => {};
    loadBars(market, tf).then(page => {
      if (!active) return;
      if (!page.bars.length) { setStatus("empty"); return; }
      more = page.more; e.setData(page.bars, { tf, digits: market.digits, closeOnly: market.closeOnly }); setStatus("ready");
      let count = page.bars.length;
      const wanted = span.current; span.current = null;
      if (wanted) {
        e.showSpan(wanted);
        // A long period can need a few more pages of history.
        const since = page.bars[page.bars.length - 1].t - wanted;
        void (async () => {
          for (let i = 0; i < 4 && more && e.firstTime !== null && e.firstTime > since; i++) {
            loadingOlder = true;
            const p = await loadBars(market, tf, e.firstTime).catch(() => null); if (!active) return;
            loadingOlder = false; if (!p) return;
            more = p.more && p.bars.length > 0; count += p.bars.length; e.prepend(p.bars); e.showSpan(wanted);
          }
        })();
      }
      older.current = () => {
        const first = e.firstTime; if (loadingOlder || !more || first === null || count >= MAX_BARS) return;
        loadingOlder = true;
        loadBars(market, tf, first).then(p => { if (!active) return; more = p.more && p.bars.length > 0; count += p.bars.length; e.prepend(p.bars); }).catch(() => { if (active) setTimeout(() => active && e.olderFailed(), 5000); }).finally(() => { loadingOlder = false; });
      };
      let told = 0;
      const tell = () => { const now = Date.now(); if (now - told < 700 || e.replaying) return; told = now; const last = e.newest; if (last) outside.current.onPrice?.(market.id, last.c); };
      stop = subscribe(market, tf, { onBars: b => { if (active) { e.push(b); tell(); } }, onState: s => active && setFeed(s) });
    }).catch(err => { if (active) { setStatus("error"); setProblem(err instanceof FeedError ? err.message : "Prices could not load. Try again."); } });
    return () => { active = false; stop?.(); };
    // The market object is rebuilt with fresh prices; its id decides whether this is a new market.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market.id, tf, attempt]);

  useEffect(() => {
    if (!replay.playing) return;
    const t = setInterval(() => { if (!engine.current?.stepReplay()) setReplay(r => ({ ...r, playing: false })); }, 1000 / replay.speed);
    return () => clearInterval(t);
  }, [replay.playing, replay.speed]);

  // Fullscreen covers the page itself, which also works on iPhones.
  useEffect(() => {
    engine.current?.setFull(full); if (!full) return;
    const before = document.body.style.overflow; document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) setFull(false); }; window.addEventListener("keydown", key);
    return () => { document.body.style.overflow = before; window.removeEventListener("keydown", key); };
  }, [full]);
  useEffect(() => { if (!message) return; const t = setTimeout(() => setMessage(""), 3500); return () => clearTimeout(t); }, [message]);

  const pickMarket = (m: Market) => { rememberToken(m); change({ recent: [m.id, ...prefs.recent.filter(id => id !== m.id)].slice(0, 8) }); onMarket(m); };
  const range = (r: (typeof RANGES)[number]) => { const next = usableTimeframe(r.tf, market.timeframes); if (next === tf) engine.current?.showSpan(r.seconds); else { span.current = r.seconds; change({ timeframe: next }); } };
  const startReplay = () => { if (engine.current?.startReplay()) setReplay(r => ({ ...r, on: true, playing: false })); else setMessage("Replay needs more bars. Pick a smaller timeframe."); };
  const stopReplay = () => { engine.current?.stopReplay(); setReplay(r => ({ ...r, on: false, playing: false })); };
  const snapshot = () => {
    const c = engine.current?.picture(`${market.symbol} · ${tf}`); if (!c) return;
    c.toBlob(blob => { if (!blob) return; const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = `FYNX-${market.symbol.replace(/[^A-Za-z0-9]+/g, "-")}-${tf}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); });
  };
  const style = (color: string, width: number) => { change({ color, width }); engine.current?.setStyle(color, width); setSelected(s => (s ? { ...s, color, width } : s)); };
  useEffect(() => { engine.current?.setStyle(prefs.color, prefs.width); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const active = tool ? toolSpec(tool) : null;

  const button = "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";
  const toolButtons = <>
    <button type="button" className={cn(`${button} w-9 px-0 ${tool ? "" : "bg-secondary text-foreground"}`)} aria-pressed={!tool} aria-label="Pointer" title="Pointer" onClick={() => setTool(null)}><MousePointer2 size={16} /></button>
    {TOOLS.map(t => <button key={t.id} type="button" className={cn(`${button} w-9 px-0 ${tool === t.id ? "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground" : ""}`)} aria-pressed={tool === t.id} aria-label={t.label} title={t.label} onClick={() => setTool(v => (v === t.id ? null : t.id))}>{TOOL_ICONS[t.id]}</button>)}
  </>;
  const toolSettings = <>
    <button type="button" className={cn(`${button} w-9 px-0 ${prefs.magnet ? "text-primary" : ""}`)} aria-pressed={prefs.magnet} aria-label="Magnet: snap to bar prices" title="Magnet: snap to bar prices" onClick={() => change({ magnet: !prefs.magnet })}><Magnet size={16} /></button>
    <button type="button" className={cn(`${button} w-9 px-0 ${prefs.stay ? "text-primary" : ""}`)} aria-pressed={prefs.stay} aria-label="Keep the tool on after drawing" title="Keep the tool on after drawing" onClick={() => change({ stay: !prefs.stay })}><Pencil size={15} /></button>
    <button type="button" className={cn(`${button} w-9 px-0`)} aria-pressed={hidden} aria-label={hidden ? "Show drawings" : "Hide drawings"} title={hidden ? "Show drawings" : "Hide drawings"} onClick={() => setHidden(v => !v)}>{hidden ? <EyeOff size={16} /> : <Eye size={16} />}</button>
    <button type="button" className={cn(`${button} w-9 px-0`)} aria-label="Delete all drawings" title="Delete all drawings (undo brings them back)" onClick={() => { engine.current?.clearDrawings(); setMessage("Drawings deleted. Undo brings them back."); }}><Trash2 size={16} /></button>
  </>;

  return <section ref={root} data-testid="fynx-chart" aria-label={`${market.symbol} chart`} style={{ "--chart-bg": colors.bg, "--chart-ink": colors.strong } as CSSProperties} className={`flex flex-col bg-card text-foreground ${full ? "fixed inset-0 z-[45] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]" : "absolute inset-0"}`}>
    {/* Toolbar */}
    <div className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b px-1.5 py-1 [scrollbar-width:none]" role="toolbar" aria-label="Chart toolbar">
      <button type="button" className={cn(`${button} bg-secondary text-sm font-semibold text-foreground`)} aria-label={`Change market, now ${market.symbol}`} onClick={() => setPicker(true)}><Search size={14} aria-hidden="true" />{market.symbol}</button>
      <DropdownMenu><DropdownMenuTrigger className={cn(button, "text-primary", !compact && "sm:hidden")} aria-label={`Timeframe ${tf}, change`}>{tf}<ChevronDown size={13} aria-hidden="true" /></DropdownMenuTrigger>
        <DropdownMenuContent className="fynx-terminal" align="start"><DropdownMenuRadioGroup value={tf} onValueChange={v => change({ timeframe: v as Timeframe })}>{TIMEFRAMES.map(t => <DropdownMenuRadioItem key={t} value={t} disabled={!market.timeframes.includes(t)} className="py-2">{t}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup></DropdownMenuContent></DropdownMenu>
      <div className={cn("hidden shrink-0", !compact && "sm:flex")} role="group" aria-label="Chart timeframe">
        {TIMEFRAMES.map(t => <button key={t} type="button" disabled={!market.timeframes.includes(t)} aria-pressed={t === tf} onClick={() => change({ timeframe: t })} className={cn(`${button} px-2 ${t === tf ? "bg-primary/15 text-primary hover:bg-primary/15 hover:text-primary" : ""}`)}>{t}</button>)}
      </div>
      <button type="button" className={cn(`${button} ${slot ? "" : "lg:hidden"} ${drawOpen || tool ? "bg-primary/15 text-primary" : ""}`)} aria-expanded={drawOpen} onClick={() => setDrawOpen(v => !v)}><Pencil size={15} aria-hidden="true" />Draw</button>
      <button type="button" className={button} onClick={() => setIndicators(true)}><SlidersHorizontal size={15} aria-hidden="true" />Indicators</button>
      <DropdownMenu><DropdownMenuTrigger className={button}>{CHART_TYPES.find(t => t.id === prefs.type)!.label}<ChevronDown size={13} aria-hidden="true" /></DropdownMenuTrigger>
        <DropdownMenuContent className="fynx-terminal" align="start"><DropdownMenuRadioGroup value={prefs.type} onValueChange={v => change({ type: v as ChartType })}>{CHART_TYPES.map(t => <DropdownMenuRadioItem key={t.id} value={t.id}>{t.label}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup></DropdownMenuContent></DropdownMenu>
      <button type="button" className={cn(`${button} w-9 px-0`)} aria-label="Undo drawing" title="Undo" onClick={() => engine.current?.undo()}><Undo2 size={16} /></button>
      <button type="button" className={cn(`${button} w-9 px-0`)} aria-label="Redo drawing" title="Redo" onClick={() => engine.current?.redo()}><Redo2 size={16} /></button>
      <button type="button" className={cn(`${button} ${replay.on ? "bg-primary/15 text-primary" : ""}`)} disabled={status !== "ready"} aria-pressed={replay.on} onClick={() => (replay.on ? stopReplay() : startReplay())}><RotateCcw size={15} aria-hidden="true" />Replay</button>
      <button type="button" className={cn(`${button} w-9 px-0`)} disabled={status !== "ready"} aria-label="Save a picture of the chart" title="Save a picture" onClick={snapshot}><Camera size={16} /></button>
      <button type="button" className={cn(`${button} w-9 px-0`)} aria-label="Chart settings" title="Colors and settings" onClick={() => setSettings(true)}><Settings2 size={16} /></button>
      <button type="button" className={cn(`${button} ml-auto w-9 px-0`)} aria-label={full ? "Leave fullscreen" : "Fullscreen"} title={full ? "Leave fullscreen" : "Fullscreen"} onClick={() => setFull(v => !v)}>{full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
      {extra}
    </div>
    {drawOpen && <div className={cn("flex shrink-0 gap-0.5 overflow-x-auto border-b px-1.5 py-1 [scrollbar-width:none]", !slot && "lg:hidden")} role="toolbar" aria-label="Drawing tools">{toolButtons}{toolSettings}</div>}

    <div className="flex min-h-0 flex-1">
      <div className={cn("hidden w-11 shrink-0 flex-col border-r [&_button]:h-8", !slot && "lg:flex")} role="toolbar" aria-label="Drawing tools" aria-orientation="vertical"><div className="flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto py-1 [scrollbar-width:thin]">{toolButtons}</div><div className="flex shrink-0 flex-col items-center gap-0.5 border-t py-1">{toolSettings}</div></div>
      <div className="relative min-w-0 flex-1">
        <div ref={host} tabIndex={0} role="group" aria-label={`${market.symbol} price chart, ${tf} bars. Arrow keys scroll, plus and minus zoom.`} className="absolute inset-0 select-none overflow-hidden outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring [-webkit-touch-callout:none] [-webkit-user-select:none]" />
        <Legend compact={compact} market={market} tf={tf} type={prefs.type} colors={colors} feed={status === "ready" ? feed : null} replaying={replay.on} indicators={prefs.indicators} bind={f => { hover.current = f; }} digits={() => engine.current?.priceDigits ?? 2} onRemove={id => change({ indicators: prefs.indicators.filter(i => i.id !== id) })} />

        {status === "loading" && <div role="status" className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Loading {market.symbol} prices</div>}
        {(status === "error" || status === "empty") && <div role="alert" className="absolute inset-0 grid place-items-center p-6 text-center"><div className="max-w-xs"><p className="text-sm font-medium">{status === "empty" ? `No ${tf} prices for ${market.symbol} right now.` : problem}</p><button type="button" className="mt-3 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground" onClick={() => setAttempt(n => n + 1)}>Try again</button></div></div>}

        {active && <p className="pointer-events-none absolute inset-x-0 bottom-9 mx-auto w-fit rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground" role="status">{active.label}: {active.hint.toLowerCase()}</p>}
        {message && !active && <p className="pointer-events-none absolute inset-x-0 bottom-9 mx-auto w-fit rounded-md border bg-card px-3 py-1.5 text-xs" role="status">{message}</p>}
        {away && status === "ready" && !tool && !selected && <button type="button" className="absolute bottom-9 right-20 grid h-9 w-9 place-items-center rounded-full border bg-card shadow-md hover:bg-secondary" aria-label="Go to the newest bar" title="Go to the newest bar" onClick={() => engine.current?.toNewest()}><SkipForward size={16} /></button>}

        {selected && !tool && !note && <div className="absolute inset-x-0 bottom-9 mx-auto flex w-fit max-w-[calc(100%-1rem)] items-center gap-0.5 overflow-x-auto rounded-lg border bg-card p-1 shadow-lg [scrollbar-width:none]" role="toolbar" aria-label={`${toolSpec(selected.tool).label} options`}>
          {!selected.locked && <PenPicker value={selected.color} label="Drawing line style" onChange={c => style(c, selected.width)} />}
          {!selected.locked && <button type="button" className={cn(`${button} h-8`)} aria-label={`Line width ${selected.width}, change`} onClick={() => style(selected.color, (selected.width % 4) + 1)}>{selected.width}px</button>}
          {selected.tool === "text" && !selected.locked && <button type="button" className={cn(`${button} h-8`)} onClick={() => setNote({ id: selected.id, text: selected.text ?? "" })}>Edit</button>}
          <button type="button" className={cn(`${button} h-8 w-8 px-0`)} aria-label="Duplicate" title="Duplicate" onClick={() => engine.current?.duplicateSelected()}><Copy size={15} /></button>
          <button type="button" className={cn(`${button} h-8 w-8 px-0`)} aria-pressed={!!selected.locked} aria-label={selected.locked ? "Unlock" : "Lock in place"} title={selected.locked ? "Unlock" : "Lock in place"} onClick={() => engine.current?.toggleLock()}>{selected.locked ? <Lock size={15} /> : <Unlock size={15} />}</button>
          <button type="button" className={cn(`${button} h-8 w-8 px-0 hover:bg-foreground hover:text-background`)} disabled={selected.locked} aria-label="Delete drawing" title="Delete" onClick={() => engine.current?.removeSelected()}><Trash2 size={15} /></button>
        </div>}

        {note && <form className="absolute inset-x-0 top-16 mx-auto flex w-[min(92%,360px)] gap-2 rounded-lg border bg-card p-2 shadow-lg" onSubmit={e => { e.preventDefault(); engine.current?.setText(note.id, note.text); setNote(null); }}>
          <input autoFocus value={note.text} maxLength={200} aria-label="Note text" placeholder="Write a note" onChange={e => setNote({ ...note, text: e.target.value })} onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); engine.current?.setText(note.id, selected?.text ?? ""); setNote(null); } }} className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-base outline-none sm:text-sm" />
          <button type="submit" className="rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground">Save</button>
        </form>}

        {replay.on && <div className="absolute inset-x-0 top-16 mx-auto flex w-fit items-center gap-0.5 rounded-lg border bg-card p-1 shadow-lg" role="toolbar" aria-label="Replay">
          <button type="button" className={cn(`${button} w-9 px-0 text-foreground`)} aria-label={replay.playing ? "Pause" : "Play"} onClick={() => setReplay(r => ({ ...r, playing: !r.playing }))}>{replay.playing ? <Pause size={16} /> : <Play size={16} />}</button>
          <button type="button" className={cn(`${button} w-9 px-0 text-foreground`)} aria-label="Next bar" title="Next bar" onClick={() => { if (!engine.current?.stepReplay()) setMessage("That was the newest bar."); }}><StepForward size={16} /></button>
          <button type="button" className={cn(`${button} tabular-nums`)} aria-label={`Speed ${replay.speed} bars a second, change`} onClick={() => setReplay(r => ({ ...r, speed: r.speed >= 10 ? 1 : r.speed === 1 ? 2 : r.speed === 2 ? 5 : 10 }))}>{replay.speed}×</button>
          <button type="button" className={cn(`${button} w-9 px-0`)} aria-label="End replay" title="End replay" onClick={stopReplay}><X size={16} /></button>
        </div>}
      </div>
    </div>

    {market.closeOnly && status === "ready" && <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t bg-secondary/40 px-3 py-2 text-xs"><span>{market.symbol} has one official price a day.</span>{onOtherChart && <button type="button" className="font-medium underline underline-offset-2" onClick={onOtherChart}>Open the TradingView chart for minute prices (TradingView gets your connection details)</button>}</div>}
    <div className={cn("flex shrink-0 items-center gap-0.5 overflow-x-auto border-t px-1.5 py-0.5 text-[11px] [scrollbar-width:none]", compact && "hidden")}>
      <div className="flex shrink-0" role="group" aria-label="Show a period">{RANGES.map(r => <button key={r.label} type="button" className={cn(`${button} h-8 px-2`)} onClick={() => range(r)}>{r.label}</button>)}</div>
      <span className="ml-auto shrink-0 whitespace-nowrap pl-3 pr-1.5 text-muted-foreground">{market.provider === "gecko" ? <a href="https://www.geckoterminal.com" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">Powered by GeckoTerminal</a> : market.kind}</span>
    </div>

    <MarketPicker open={picker} onOpenChange={setPicker} onPick={pickMarket} recent={prefs.recent} current={market.id} />
    <ChartSettings open={settings} onOpenChange={setSettings} dark={dark} look={prefs.look} onLook={saveLook} auto={auto} onAuto={v => engine.current?.setAuto(v)} log={prefs.log} onLog={log => change({ log })} zone={prefs.zone} onZone={zone => change({ zone })} />
    <IndicatorDialog open={indicators} onOpenChange={setIndicators} list={prefs.indicators} onChange={v => change({ indicators: v })} />
  </section>;
}

/** Name, status and the values under the crosshair. Keeps its own state so moving the mouse never redraws the toolbar. */
function Legend({ compact: small, market, tf, type, colors, feed, replaying, indicators, bind, digits, onRemove }: { compact: boolean; market: Market; tf: Timeframe; type: ChartType; colors: ChartColors; feed: FeedState | null; replaying: boolean; indicators: IndicatorConfig[]; bind: (f: ((h: HoverInfo | null) => void) | null) => void; digits: () => number; onRemove: (id: string) => void }) {
  const [h, setH] = useState<HoverInfo | null>(null), latest = useRef("");
  useEffect(() => {
    bind(next => { const key = next ? `${next.bar.t}|${next.bar.c}|${next.bar.h}|${next.bar.l}|${next.bar.v}|${next.values.map(v => v.id + v.text).join()}` : ""; if (key !== latest.current) { latest.current = key; setH(next); } });
    return () => bind(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const d = digits(), b = h?.bar, base = b ? (market.closeOnly || !h?.prev ? h?.prev?.c ?? b.o : h.prev.c) : 0, move = b && base ? b.c - base : 0, tone = move >= 0 ? colors.up : colors.down;
  const outline = type === "hollow" ? "up" : colors.hollow;
  const values = useMemo(() => new Map(h?.values.map(v => [v.id, v.text])), [h]);
  return <div className="pointer-events-none absolute left-2 right-20 top-1.5 flex flex-col items-start text-xs leading-5 [&>div]:rounded [&>div]:bg-[color-mix(in_srgb,var(--chart-bg)_88%,transparent)] [&>div]:px-1" style={{ color: colors.strong }} data-testid="chart-legend">
    <div className="flex flex-wrap items-center gap-x-2"><span className="font-semibold">{market.name}</span><span className="opacity-70">{tf}</span>
      {replaying ? <span className="font-medium ">Replay</span> : feed && <span className={`inline-flex items-center gap-1 ${feed === "live" ? "font-semibold" : "opacity-70"}`} data-testid="feed-state"><span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />{STATE_TEXT[feed]}</span>}</div>
    {b && !market.closeOnly && ["candles", "heikin", "hollow"].includes(type) && outline !== "none" && <div className="flex items-center gap-1.5 text-[11px]">
      <span aria-hidden className="h-2.5 w-1.5 border" style={{ borderColor: colors.upBorder, background: outline === "up" ? "transparent" : colors.up }} />Up
      <span aria-hidden className="ml-1 h-2.5 w-1.5 border" style={{ borderColor: colors.downBorder, background: outline === "down" ? "transparent" : colors.down }} />Down
    </div>}
    {b && <div className="flex flex-wrap gap-x-2 tabular-nums">
      {!market.closeOnly && !small && <><span><span className="opacity-70">O </span>{formatPrice(b.o, d)}</span><span><span className="opacity-70">H </span>{formatPrice(b.h, d)}</span><span><span className="opacity-70">L </span>{formatPrice(b.l, d)}</span></>}
      <span><span className="opacity-70">{market.closeOnly ? "Rate " : "C "}</span>{formatPrice(b.c, d)}</span>
      <span className="font-semibold" style={{ color: tone }}>{move >= 0 ? "+" : "−"}{Math.abs(move).toFixed(d)} ({move >= 0 ? "+" : "−"}{Math.abs(base ? (move / base) * 100 : 0).toFixed(2)}%)</span>
      {b.v > 0 && !small && <span className="hidden sm:inline"><span className="opacity-70">Vol </span>{compact(b.v)}</span>}
    </div>}
    {b && !small && indicators.filter(i => indicatorSpec(i.kind).pane === "price" && !(i.kind === "volume" && !(b.v > 0)) && i.kind !== "sessions" && i.kind !== "profile").map(i => <div key={i.id} className="flex items-center gap-1.5 tabular-nums">{i.kind !== "volume" && <StrokeSample value={i.color} dark={textOn(colors.bg) === "#ffffff"} />}<span className="font-medium">{indicatorTitle(i)}</span><span className="opacity-70">{values.get(i.id)}</span><button type="button" className="pointer-events-auto grid h-5 w-5 place-items-center rounded opacity-70 hover:bg-secondary " aria-label={`Remove ${indicatorTitle(i)}`} onClick={() => onRemove(i.id)}><X size={12} /></button></div>)}
  </div>;
}

function StrokeSample({ value, dark }: { value: string; dark: boolean }) {
  const pen = penFor(value);
  return <svg width="25" height="10" role="img" aria-label={pen.name} className="shrink-0">
    <path d="M0 5H25" stroke={ink(value, dark)} strokeDasharray={pen.dash.join(" ") || "none"} strokeWidth="2" />
  </svg>;
}

function PenPicker({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const dark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
  return <label className="flex h-9 shrink-0 items-center gap-1 rounded-md border px-2 text-xs">
    <StrokeSample value={value} dark={dark} />
    <select className="max-w-24 cursor-pointer bg-card py-1 text-foreground" aria-label={label} value={penFor(value).id} onChange={e => onChange(e.target.value)}>
      <optgroup label="Colors">{pens.filter(p => COLOR_PENS.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
      <optgroup label="Black and white">{pens.filter(p => !COLOR_PENS.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
    </select>
  </label>;
}

function IndicatorDialog({ open, onOpenChange, list, onChange }: { open: boolean; onOpenChange: (v: boolean) => void; list: IndicatorConfig[]; onChange: (l: IndicatorConfig[]) => void }) {
  const add = (kind: IndicatorConfig["kind"]) => {
    const spec = indicatorSpec(kind), same = list.filter(i => i.kind === kind).length, palette = [spec.color, ...COLOR_PENS.filter(c => c !== spec.color)];
    // A second moving average starts at a different length, so it does not hide behind the first one.
    const params = spec.params.map((p, i) => (i === 0 && same && (kind === "ema" || kind === "sma") ? Math.min(p.max, [50, 100, 200][same - 1] ?? 200) : p.value));
    onChange([...list, { id: `${kind}-${Date.now().toString(36)}`, kind, params, color: palette[same % palette.length] }]);
  };
  const single = new Set(["volume", "vwap", "ichimoku", "supertrend", "prevday", "pivots", "sessions", "profile", "obv"]), [find, setFind] = useState("");
  const offered = INDICATORS.filter(s => !(single.has(s.kind) && list.some(i => i.kind === s.kind)) && `${s.label} ${s.about}`.toLowerCase().includes(find.trim().toLowerCase()));
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="fynx-terminal flex max-h-[86dvh] max-w-md flex-col gap-0 overflow-hidden p-0">
    <DialogTitle className="px-4 pt-4 text-base">Indicators</DialogTitle><DialogDescription className="px-4 pb-3 pt-0.5 text-xs">{INDICATORS.length} to choose from, up to 12 at a time.</DialogDescription>
    <label className="relative mx-4 mb-3"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><input value={find} onChange={e => setFind(e.target.value)} aria-label="Find an indicator" placeholder="Find an indicator" className="w-full rounded-md border bg-background py-2.5 pl-9 pr-3 text-base outline-none focus:ring-2 focus:ring-ring sm:text-sm" /></label>
    <div className="min-h-0 flex-1 overflow-y-auto border-t">
      {list.length > 0 && <ul aria-label="On the chart">{list.map(i => { const spec = indicatorSpec(i.kind); return <li key={i.id} className="flex flex-wrap items-end gap-x-3 gap-y-2 border-b px-4 py-3"><span className="flex flex-wrap items-center gap-2 self-center text-sm font-semibold">{i.kind !== "volume" && <PenPicker value={i.color} label={indicatorTitle(i) + " line style"} onChange={color => onChange(list.map(x => (x.id === i.id ? { ...x, color } : x)))} />}{spec.label}</span>
        {spec.params.map((p, k) => <label key={p.label} className="text-xs text-muted-foreground">{p.label}<NumberBox value={i.params[k]} min={p.min} max={p.max} step={p.step ?? 1} onChange={v => onChange(list.map(x => (x.id === i.id ? { ...x, params: x.params.map((y, n) => (n === k ? v : y)) } : x)))} /></label>)}
        <button type="button" className="grid h-9 w-9 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label={`Remove ${indicatorTitle(i)}`} onClick={() => onChange(list.filter(x => x.id !== i.id))}><Trash2 size={15} /></button></li>; })}</ul>}
      {([["price", "On the price"], ["own", "Below the chart"]] as const).map(([pane, title]) => { const rows = offered.filter(s => s.pane === pane); return rows.length > 0 && <section key={pane} aria-label={title}><h3 className="border-b bg-secondary/50 px-4 py-2 text-xs font-medium text-muted-foreground">{title}</h3><ul aria-label={pane === "price" ? "Add an indicator" : "Add a study below"}>{rows.map(s => <li key={s.kind}><button type="button" disabled={list.length >= 12} onClick={() => add(s.kind)} className="flex w-full items-center justify-between gap-3 border-b px-4 py-3 text-left hover:bg-secondary disabled:opacity-40"><span><span className="block text-sm">{s.label}</span><span className="block text-xs text-muted-foreground">{s.about}</span></span><span className="shrink-0 text-xs font-semibold text-primary">Add</span></button></li>)}</ul></section>; })}
      {!offered.length && <p className="px-4 py-8 text-center text-sm text-muted-foreground">No indicator matches “{find}”.</p>}
    </div></DialogContent></Dialog>;
}

/** Number field that only passes on values inside the allowed range, so half-typed numbers never reach the chart. */
function NumberBox({ value, min, max, step, onChange }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value)), n = Number(text), ok = text.trim() !== "" && Number.isFinite(n) && n >= min && n <= max;
  return <input type="number" inputMode="decimal" min={min} max={max} step={step} value={text} aria-invalid={!ok} onChange={e => { setText(e.target.value); const v = Number(e.target.value); if (e.target.value.trim() && v >= min && v <= max) onChange(step === 1 ? Math.round(v) : v); }} onBlur={() => { if (!ok) setText(String(value)); }} className={`mt-1 block w-[68px] rounded-md border bg-background px-2 py-1.5 text-base text-foreground sm:text-sm ${ok ? "" : "border-foreground ring-1 ring-foreground"}`} />;
}

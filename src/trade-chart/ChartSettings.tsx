import type { ReactNode } from "react";
import { Check, RotateCcw } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { colorsOf, CUSTOM_PARTS, defaultLook, PALETTES, type ChartColors, type ChartLook, type GridLines } from "./palettes";

/** Candles in a palette's own colors: open, high, low, close from 0 (top) to 40 (bottom). */
const SAMPLE = [[30, 22, 36, 24], [24, 12, 27, 15], [15, 11, 29, 26], [26, 20, 34, 31], [31, 14, 33, 18], [18, 5, 20, 8], [8, 6, 19, 16]] as const;
function Candles({ c }: { c: ChartColors }) {
  return <svg viewBox="0 0 92 40" className="block h-14 w-full" style={{ background: c.bg }} aria-hidden="true">
    {[10, 20, 30].map(y => <line key={y} x1="0" x2="92" y1={y} y2={y} stroke={c.grid} />)}
    {SAMPLE.map(([o, h, l, cl], i) => {
      const up = cl < o, x = 10 + i * 12, line = c.hollow === (up ? "up" : "down");
      return <g key={i}><line x1={x} x2={x} y1={h} y2={l} stroke={up ? c.upWick : c.downWick} /><rect x={x - 3.5} y={Math.min(o, cl)} width="7" height={Math.abs(o - cl)} fill={line ? c.bg : up ? c.up : c.down} stroke={up ? c.upBorder : c.downBorder} /></g>;
    })}
  </svg>;
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex min-h-12 items-center justify-between gap-4 py-1.5 text-sm"><span>{label}</span>{children}</div>;
function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return <Row label={label}><span className="flex flex-wrap justify-end gap-1" role="group" aria-label={label}>{options.map(([v, text]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={cn("min-h-9 rounded-md border px-2.5 text-xs font-medium", value === v ? "border-foreground bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary")}>{text}</button>)}</span></Row>;
}
function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 text-sm">{label}<input type="checkbox" checked={on} onChange={e => onChange(e.target.checked)} className="h-5 w-5 shrink-0" /></label>;
}

interface Props {
  open: boolean; onOpenChange: (v: boolean) => void; dark: boolean; look: ChartLook; onLook: (l: ChartLook) => void;
  auto: boolean; onAuto: (v: boolean) => void; log: boolean; onLog: (v: boolean) => void; zone: "local" | "utc"; onZone: (v: "local" | "utc") => void;
}
/** Colors, candles, lines and scales of the chart. Every change shows at once behind the window. */
export default function ChartSettings({ open, onOpenChange, dark, look, onLook, auto, onAuto, log, onLog, zone, onZone }: Props) {
  const set = (v: Partial<ChartLook>) => onLook({ ...look, ...v }), now = colorsOf(look, dark), changed = Object.keys(look.custom).length > 0 || look.hollow !== "palette";
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="fynx-terminal flex max-h-[90dvh] max-w-xl flex-col gap-0 overflow-hidden p-0">
    <div className="border-b px-5 py-4"><DialogTitle className="text-lg">Chart settings</DialogTitle><DialogDescription className="mt-0.5 text-sm">Saved on this device, for every chart.</DialogDescription></div>
    <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-5 py-5">
      <section aria-labelledby="set-colors"><h3 id="set-colors" className="font-semibold">Colors</h3>
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="group" aria-label="Color themes">{PALETTES.map(p => {
          const on = look.palette === p.id, c = colorsOf({ ...defaultLook(), palette: p.id }, dark);
          return <button key={p.id} type="button" aria-pressed={on} title={p.about} onClick={() => set({ palette: p.id, custom: {}, hollow: "palette" })} className={cn("overflow-hidden rounded-lg border text-left transition", on ? "border-foreground ring-1 ring-foreground" : "hover:border-foreground/50")}><Candles c={c} /><span className="flex items-center justify-between gap-2 border-t px-2.5 py-2 text-xs font-medium">{p.name}{on && <Check size={14} aria-hidden="true" />}</span></button>;
        })}</div>
      </section>
      <section aria-labelledby="set-own"><div className="flex items-center justify-between gap-3"><h3 id="set-own" className="font-semibold">Your own colors</h3>{changed && <button type="button" className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium underline underline-offset-4" onClick={() => set({ custom: {}, hollow: "palette" })}>Undo my colors</button>}</div>
        <div className="mt-2 grid grid-cols-2 gap-x-6 sm:grid-cols-3">{CUSTOM_PARTS.map(([part, text]) => <label key={part} className="flex min-h-12 cursor-pointer items-center justify-between gap-3 text-sm">{text}<input type="color" value={now[part]} onChange={e => set({ custom: { ...look.custom, [part]: e.target.value.toLowerCase() } })} className="h-8 w-9 shrink-0 cursor-pointer rounded border bg-transparent p-0.5" /></label>)}</div>
        <Choice label="Outline only" value={look.hollow} options={[["palette", "Theme"], ["none", "None"], ["up", "Up"], ["down", "Down"]] as const} onChange={hollow => set({ hollow })} />
      </section>
      <section aria-labelledby="set-lines"><h3 id="set-lines" className="font-semibold">Lines and labels</h3><div className="mt-1 divide-y">
        <Choice<GridLines> label="Grid" value={look.grid} options={[["both", "Both"], ["horizontal", "Across"], ["vertical", "Down"], ["none", "None"]]} onChange={grid => set({ grid })} />
        <Choice label="Text size" value={look.text} options={[10, 11, 12, 13, 14].map(n => [n, String(n)] as const)} onChange={text => set({ text })} />
        <Toggle label="Line at the last price" on={look.lastLine} onChange={lastLine => set({ lastLine })} />
        <Toggle label="Countdown to the next bar" on={look.countdown} onChange={countdown => set({ countdown })} />
        <Toggle label="Arrows where I bought and sold" on={look.marks} onChange={marks => set({ marks })} />
      </div></section>
      <section aria-labelledby="set-scale"><h3 id="set-scale" className="font-semibold">Scales</h3><div className="mt-1 divide-y">
        <Toggle label="Fit prices automatically" on={auto} onChange={onAuto} />
        <Toggle label="Logarithmic scale" on={log} onChange={onLog} />
        <Choice label="Times" value={zone} options={[["local", "My time zone"], ["utc", "UTC"]] as const} onChange={onZone} />
      </div></section>
    </div>
    <div className="flex items-center justify-between gap-3 border-t px-5 py-3"><button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground" onClick={() => onLook(defaultLook())}><RotateCcw size={15} aria-hidden="true" />Reset</button><button type="button" className="min-h-11 rounded-md bg-primary px-6 text-sm font-semibold text-primary-foreground" onClick={() => onOpenChange(false)}>Done</button></div>
  </DialogContent></Dialog>;
}

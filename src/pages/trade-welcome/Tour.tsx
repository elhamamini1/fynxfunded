import { useState } from "react";
import { cn } from "@/lib/utils";
import { h2, ring, wrap } from "./shared";

/** Four jobs in the terminal. Each one moves the same real screenshot to the part it describes: [zoom, x %, y %]. */
const STEPS: { title: string; points: [string, string][]; wide: [number, number, number]; tall: [number, number, number] }[] = [
  { title: "Place a trade", wide: [1.7, 100, 78], tall: [1, 50, 0], points: [["Buy or sell in one tap", "Set your volume and tap. The trade appears on the chart with its profit in dollars."], ["Start from what you can lose", "Type an amount in dollars. The terminal finds the stop price for you."]] },
  { title: "Manage it", wide: [1.75, 48, 28], tall: [1, 50, 82], points: [["Drag your stop and target", "Move the lines with your finger or mouse. The order changes when you let go."], ["Your limits are checked", "Practice the challenge and see each rule measured line by line."]] },
  { title: "Read the market", wide: [1.75, 0, 30], tall: [1.25, 0, 22], points: [["Draw, measure, replay", "14 drawing tools, 11 indicators, 8 timeframes, and a replay that plays past bars one by one."], ["See what is moving", "Every market type with today’s biggest moves up and down."]] },
  { title: "Stay informed", wide: [1.75, 46, 100], tall: [1, 50, 100], points: [["News beside your trade", "Headlines for the market you are looking at, from FYNX News."], ["Hear about a price", "Set an alert and drag it on the chart. You are told when the market gets there."]] },
];
const move = ([zoom, x, y]: [number, number, number]) => ({ transform: `scale(${zoom})`, transformOrigin: `${x}% ${y}%` });

export default function Tour() {
  const [on, setOn] = useState(0), step = STEPS[on];
  const key = (e: React.KeyboardEvent) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const next = (on + d + STEPS.length) % STEPS.length; setOn(next); document.getElementById(`tour-${next}`)?.focus(); };
  return <section id="platform" className="scroll-mt-16 border-b" aria-labelledby="platform-title"><div className={cn(wrap, "py-16 lg:py-24")}>
    <h2 id="platform-title" className={h2}>Trade from the chart, not around it.</h2>
    <div role="tablist" aria-label="What the terminal does" onKeyDown={key} className="mt-9 grid grid-cols-2 border sm:grid-cols-4">{STEPS.map((s, i) => <button key={s.title} id={`tour-${i}`} type="button" role="tab" aria-selected={on === i} aria-controls="tour-panel" tabIndex={on === i ? 0 : -1} onClick={() => setOn(i)} className={cn("min-h-[56px] border-r px-3 text-[15px] font-semibold even:border-r-0 sm:even:border-r sm:last:border-r-0 [&:nth-child(-n+2)]:border-b sm:[&:nth-child(-n+2)]:border-b-0", on === i ? "bg-foreground text-background" : "hover:bg-secondary", ring, "focus-visible:ring-inset focus-visible:ring-offset-0")}>{s.title}</button>)}</div>
    <div id="tour-panel" role="tabpanel" aria-labelledby={`tour-${on}`} className="grid border border-t-0 lg:grid-cols-[1.9fr_1fr]">
      <div className="overflow-hidden border-b bg-black lg:border-b-0 lg:border-r">
        <img src="/images/fynx-trade-desktop.webp" width="1600" height="965" loading="lazy" alt={`The FYNXnews Trade terminal: ${step.title.toLowerCase()}`} style={move(step.wide)} className="hidden h-full w-full object-cover grayscale transition-transform duration-700 ease-out motion-reduce:transition-none sm:block" />
        <div className="h-[400px] overflow-hidden sm:hidden"><img src="/images/fynx-trade-phone.webp" width="780" height="1400" loading="lazy" alt={`The FYNXnews Trade terminal on a phone: ${step.title.toLowerCase()}`} style={{ ...move(step.tall), objectPosition: `50% ${step.tall[2]}%` }} className="h-full w-full object-cover grayscale transition-all duration-700 ease-out motion-reduce:transition-none" /></div>
      </div>
      <div className="flex flex-col justify-center px-5 py-8 sm:px-8"><dl className="space-y-7 lg:space-y-9">{step.points.map(([t, d]) => <div key={t}><dt className="text-xl font-semibold tracking-[-0.02em]">{t}</dt><dd className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{d}</dd></div>)}</dl><p className="mt-8 text-[13px] text-muted-foreground">The demo terminal, shown with example prices.</p></div>
    </div>
  </div></section>;
}

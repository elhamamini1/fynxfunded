import { useMemo, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import ChartRound from "./ChartRound";
import { finishLesson, finishRound, PLAN, todayOf, week, type Learning } from "./learning";
import { feed, LESSONS, type Lesson } from "./lessons";
import type { StyleId } from "./specs";

const TONE = { gain: "var(--trade-gain, currentColor)", loss: "var(--trade-loss, currentColor)", plain: "currentColor" };
/** The small drawing of a lesson. */
export function Drawing({ lesson }: { lesson: Lesson }) {
  const all = [...lesson.path, ...(lesson.lines ?? []).map(l => l[0])], lo = Math.min(...all), hi = Math.max(...all), x = (i: number) => 4 + (i / (lesson.path.length - 1)) * 292, y = (v: number) => 14 + ((hi - v) / (hi - lo || 1)) * 122;
  // A label sits at the end where the line of prices is further away from it.
  const far = (v: number, part: number[]) => Math.min(...part.map(p => Math.abs(p - v))), right = (v: number) => far(v, lesson.path.slice(-3)) > far(v, lesson.path.slice(0, 3));
  return <svg viewBox="0 0 300 150" className="mx-auto block max-h-[210px] w-full" role="img" aria-label={`Drawing for: ${lesson.title}`}>
    {lesson.lines?.map(([v, text, tone], i) => <g key={i} style={{ color: TONE[tone] }}><line x1="0" x2="300" y1={y(v)} y2={y(v)} stroke="currentColor" strokeDasharray="4 4" strokeOpacity={tone === "plain" ? .4 : .9} /><text x={right(v) ? 298 : 2} textAnchor={right(v) ? "end" : "start"} y={y(v) - 5} fontSize="10" fill="currentColor">{text}</text></g>)}
    <polyline points={lesson.path.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke="var(--mint)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" pathLength={1} className="learn-line" />
    <circle cx={x(lesson.path.length - 1)} cy={y(lesson.path.at(-1)!)} r="4" fill="var(--mint)" />
  </svg>;
}

function LessonCard({ lesson, done, onDone, last }: { lesson: Lesson; done: boolean; onDone: () => void; last: boolean }) {
  const [picked, setPicked] = useState<number | null>(null), right = picked === lesson.right;
  return <article className="flex h-full shrink-0 snap-start snap-always flex-col overflow-y-auto px-5 pb-4 pt-5" aria-labelledby={`l-${lesson.id}`}>
    <p className="flex items-center justify-between text-xs text-muted-foreground"><span>{lesson.topic}</span>{done && <span className="inline-flex items-center gap-1"><Check size={13} aria-hidden="true" />Done</span>}</p>
    <h3 id={`l-${lesson.id}`} className="mt-2 text-balance text-[26px] font-medium leading-[1.12] tracking-[-0.03em]">{lesson.title}</h3>
    <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{lesson.text}</p>
    <div className="my-auto py-4"><Drawing lesson={lesson} /></div>
    <p className="text-[15px] font-medium">{lesson.question}</p>
    <div className="mt-3 space-y-2">{lesson.answers.map((a, i) => { const on = picked === i, good = picked !== null && i === lesson.right; return <button key={a} type="button" disabled={picked !== null && right} onClick={() => { setPicked(i); if (i === lesson.right) onDone(); }} className={cn("flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border px-4 py-2 text-left text-[15px]", good ? "border-[var(--mint)] bg-secondary" : on ? "border-foreground/50" : "hover:border-foreground/40")}>{a}{good ? <Check size={17} className="shrink-0 text-[var(--mint)]" aria-label="Right" /> : on ? <X size={17} className="shrink-0" aria-label="Not this one" /> : null}</button>; })}</div>
    <p role="status" className="mt-3 min-h-[44px] text-sm leading-relaxed text-muted-foreground">{picked !== null && lesson.why}</p>
    {!last && <p className="flex items-center justify-center gap-1 text-xs text-muted-foreground" aria-hidden="true">Swipe up for the next<ChevronDown size={14} /></p>}
  </article>;
}

/** Lessons to swipe through, chart rounds, and a small plan for the day. */
export default function LearnPanel({ learn, style, dark, onChange, onNotes }: { learn: Learning; style?: StyleId; dark: boolean; onChange: (f: (l: Learning) => Learning) => void; onNotes: () => void }) {
  const [view, setView] = useState<"lessons" | "rounds">("lessons"), now = Date.now(), today = todayOf(learn, now), days = week(learn, now), complete = PLAN.every(([k]) => today[k] > 0);
  // The order is fixed while the panel is open, so an answer does not move the card away.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => feed(learn.done, style), [style]), finished = learn.done.filter(d => LESSONS.some(l => l.id === d)).length;
  return <div className="flex h-full min-h-0 flex-col" data-testid="learn">
    <div className="shrink-0 border-b px-5 py-3">
      <div className="flex items-center justify-between gap-4"><div className="flex gap-1 rounded-lg bg-secondary p-1" role="group" aria-label="What to learn with">{([["lessons", "Lessons"], ["rounds", "Chart rounds"]] as const).map(([v, text]) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cn("min-h-9 rounded-md px-3 text-sm font-medium", view === v ? "bg-background shadow-sm" : "text-muted-foreground")}>{text}</button>)}</div>
        <div className="flex gap-1" role="img" aria-label={`You learned on ${days.filter(d => d.on).length} of the last 7 days`}>{days.map(d => <span key={d.day} className={cn("h-2.5 w-2.5 rounded-full", d.on ? "bg-[var(--mint)]" : "bg-border")} />)}</div></div>
      <details className="mt-2 text-sm"><summary className="flex min-h-9 cursor-pointer list-none items-center justify-between text-muted-foreground [&::-webkit-details-marker]:hidden"><span>{complete ? "Today’s plan is done. See you tomorrow." : `Today’s plan: ${PLAN.filter(([k]) => today[k] > 0).length} of ${PLAN.length}`}</span><span className="tabular-nums">{view === "lessons" ? `${finished} of ${LESSONS.length} lessons` : `${learn.rounds.played} ${learn.rounds.played === 1 ? "round" : "rounds"}, ${learn.rounds.r > 0 ? "+" : learn.rounds.r < 0 ? "−" : ""}${Math.abs(learn.rounds.r).toFixed(1)}R`}</span></summary>
        <ul className="space-y-1 pb-1 pt-1">{PLAN.map(([k, text]) => <li key={k}><button type="button" onClick={() => (k === "notes" ? onNotes() : setView(k))} className="flex min-h-10 w-full items-center gap-3 text-left"><span className={cn("grid h-5 w-5 place-items-center rounded-full border", today[k] > 0 && "border-[var(--mint)] bg-[var(--mint)] text-[var(--mint-ink)]")}>{today[k] > 0 && <Check size={13} strokeWidth={3} aria-label="Done" />}</span>{text}</button></li>)}</ul></details>
    </div>
    {view === "lessons" ? <div className="min-h-0 flex-1 snap-y snap-mandatory overflow-y-auto overscroll-contain" tabIndex={0} aria-label="Lessons">{list.map((l, i) => <LessonCard key={l.id} lesson={l} last={i === list.length - 1} done={learn.done.includes(l.id)} onDone={() => onChange(x => finishLesson(x, l.id, Date.now()))} />)}</div>
      : <div className="min-h-0 flex-1 overflow-y-auto p-5"><ChartRound dark={dark} style={style} onResult={(good, r) => onChange(l => finishRound(l, good, r, Date.now()))} /></div>}
  </div>;
}

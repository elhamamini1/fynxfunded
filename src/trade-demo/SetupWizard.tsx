import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { getRulePlan, PROGRAMS, type ProgramId } from "@/lib/ruleCalculator";
import { cn } from "@/lib/utils";
import { money as cents } from "./format";
import { DEMO_SIZES, demoRules, phasesOf, RISKS, STYLES, type DemoPlan, type StyleId } from "./specs";

/** Round amounts without the cents. */
const money = (n: number) => cents(n).replace(/\.00$/, "");
const STEPS = ["Size", "Program", "Style", "Risk", "Review"] as const;
const PROGRAM_TEXT: Record<ProgramId, string> = { "1-phase": "One target, tighter loss limits", "2-phase": "Two targets, the classic path", "3-phase": "Three smaller targets, more room" };
type Pick = "free" | ProgramId;

function Option({ on, onPick, title, children, side }: { on: boolean; onPick: () => void; title: string; children?: ReactNode; side?: ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onPick} className={cn("flex w-full items-start gap-4 rounded-xl border p-4 text-left transition-colors sm:p-5", on ? "border-[var(--mint)] bg-secondary" : "hover:border-foreground/40")}>
    <span className={cn("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border", on && "border-[var(--mint)] bg-[var(--mint)] text-[var(--mint-ink)]")} aria-hidden="true">{on && <Check size={13} strokeWidth={3} />}</span>
    <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-3"><span className="text-[17px] font-medium">{title}</span>{side}</span>{children && <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{children}</span>}</span>
  </button>;
}

/**
 * Opens a demo account the way a FYNX Funded account is chosen: size, program,
 * trading style, risk and a last look. Everything is free and can be changed by
 * starting a new demo.
 */
export default function SetupWizard({ first, onStart, compact }: { first?: DemoPlan; onStart: (p: DemoPlan) => void; /** Inside a dialog. */ compact?: boolean }) {
  const [step, setStep] = useState(0), [size, setSize] = useState(first?.size ?? 100_000), [program, setProgram] = useState<Pick>(first?.mode === "challenge" ? first.program ?? "2-phase" : "free");
  const [style, setStyle] = useState<StyleId>(first?.style ?? "day"), [risk, setRisk] = useState(first?.risk ?? 1), title = useRef<HTMLHeadingElement>(null), moved = useRef(false);
  useEffect(() => { if (moved.current) title.current?.focus(); }, [step]);
  const go = (n: number) => { moved.current = true; setStep(n); };
  const plan: DemoPlan = program === "free" ? { size, mode: "free", style, risk } : { size, mode: "challenge", program, phase: 1, style, risk };
  const rules = demoRules(plan), challenge = plan.mode === "challenge", loss = size * risk / 100, styleName = STYLES.find(s => s.id === style)!;
  const heading = (text: string, sub: string) => <><h2 ref={title} tabIndex={-1} className="text-2xl font-medium tracking-[-0.025em] outline-none sm:text-[28px]">{text}</h2><p className="mt-2 text-[15px] text-muted-foreground">{sub}</p></>;
  const review: [string, string][] = [
    ["Balance", `${money(size)} demo money`], ["Currency", "USD"], ["Program", challenge ? `${program}, phase 1 of ${phasesOf(plan)}` : "Free practice"],
    ...(challenge ? [["Profit target", `${rules.profitTargetPercent}% (${money(size * rules.profitTargetPercent! / 100)})`], ["Daily loss limit", `${rules.dailyLossPercent}% (${money(size * rules.dailyLossPercent / 100)})`], ["Maximum loss", `${rules.maxLossPercent}% (${money(size * rules.maxLossPercent / 100)})`], ["Trading days", `${rules.minTradingDays} or more`], ["Best day", `At most ${rules.consistencyPercent}% of the profit`]] as [string, string][] : [["Limits", "None"]] as [string, string][]),
    ["Style", `${styleName.name}, opens on ${styleName.timeframe} bars`], ["Risk per trade", `${risk}% (${money(loss)})`],
  ];
  return <div>
    <ol className="flex gap-1.5" aria-label="Steps">{STEPS.map((s, i) => <li key={s} className="flex-1"><button type="button" disabled={i > step} aria-current={i === step ? "step" : undefined} onClick={() => go(i)} className="w-full text-left text-xs disabled:cursor-default"><span className={cn("mb-2 block h-1 rounded-full", i <= step ? "bg-[var(--mint)]" : "bg-border")} /><span className={i === step ? "font-medium" : "text-muted-foreground"}>{s}</span></button></li>)}</ol>
    <div className={cn("mt-8", !compact && "sm:min-h-[430px]")}>
      {step === 0 && <>{heading("Choose your account size", "It is demo money, so pick the size you would really trade.")}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">{DEMO_SIZES.map(s => <button key={s} type="button" aria-pressed={size === s} onClick={() => setSize(s)} className={cn("rounded-xl border px-4 py-5 text-left transition-colors", size === s ? "border-[var(--mint)] bg-secondary" : "hover:border-foreground/40")}><span className="block text-[28px] font-medium leading-none tracking-[-0.03em]">${s / 1000}K</span><span className="mt-2 block text-[13px] text-muted-foreground">1% is {money(s / 100)}</span></button>)}</div></>}
      {step === 1 && <>{heading("Choose your program", "Practice freely, or with the same targets and limits as a FYNX Funded challenge.")}
        <div className="mt-6 space-y-3"><Option on={program === "free"} onPick={() => setProgram("free")} title="Free practice">No target and no loss limits. Best for learning the platform.</Option>
          {PROGRAMS.map(p => { const r = getRulePlan(size, p); return <Option key={p} on={program === p} onPick={() => setProgram(p)} title={p} side={<span className="text-sm text-muted-foreground">Target {r.phases.map(x => `${x.targetPercent}%`).join(", then ")}</span>}>{PROGRAM_TEXT[p]}. Daily loss {r.dailyLossPercent}%, maximum loss {r.maxLossPercent}%, {r.minDays} trading days.</Option>; })}</div></>}
      {step === 2 && <>{heading("How long do you hold a trade?", "This sets your first chart and the lessons you see. You can trade any way you like.")}
        <div className="mt-6 space-y-3">{STYLES.map(s => <Option key={s.id} on={style === s.id} onPick={() => setStyle(s.id)} title={s.name} side={<span className="text-sm text-muted-foreground">{s.timeframe} bars</span>}>{s.about}</Option>)}</div></>}
      {step === 3 && <>{heading("How much can one trade lose?", "The order panel uses this to work out your size. Many traders stay at 1% or less.")}
        <div className="mt-6 grid grid-cols-4 gap-2">{RISKS.map(r => <button key={r} type="button" aria-pressed={risk === r} onClick={() => setRisk(r)} className={cn("rounded-xl border py-4 text-lg font-medium", risk === r ? "border-[var(--mint)] bg-secondary" : "hover:border-foreground/40")}>{r}%</button>)}</div>
        <p className="mt-8 text-[44px] font-medium leading-none tracking-[-0.04em]">{money(loss)}</p><p className="mt-3 max-w-md text-[15px] text-muted-foreground">is the most you plan to lose on one trade. Ten losses in a row would leave you with {money(size * (1 - risk / 100) ** 10)}{challenge && 1 - (1 - risk / 100) ** 10 >= rules.maxLossPercent / 100 ? ", which is past the maximum loss of this program" : ""}.</p></>}
      {step === 4 && <>{heading("Your demo account", "Check it, then start. You can open a new one at any time.")}
        <dl className="mt-6 divide-y rounded-xl border px-4 sm:px-5">{review.map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-3 text-[15px]"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}</dl></>}
    </div>
    <div className="mt-8 flex items-center justify-between gap-3">
      {step > 0 ? <button type="button" onClick={() => go(step - 1)} className="inline-flex min-h-12 items-center gap-2 rounded-lg px-3 text-[15px] text-muted-foreground hover:text-foreground"><ArrowLeft size={17} aria-hidden="true" />Back</button> : <span />}
      {step < 4 ? <button type="button" onClick={() => go(step + 1)} className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-primary px-6 text-[15px] font-medium text-primary-foreground hover:opacity-90">Continue<ArrowRight size={17} aria-hidden="true" /></button>
        : <button type="button" onClick={() => onStart(plan)} className="min-h-12 flex-1 rounded-lg bg-primary px-6 text-[15px] font-medium text-primary-foreground hover:opacity-90 sm:flex-none">Start demo trading</button>}
    </div>
    <p className="mt-6 text-xs leading-relaxed text-muted-foreground">Demo money has no value and cannot be paid out. Passing a practice challenge does not give you a funded account.</p>
  </div>;
}

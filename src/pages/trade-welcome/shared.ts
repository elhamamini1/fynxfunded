export const DEMO = "/trade/demo", CHARTS = "/trade/charts", FUNDED = "/trade/access";
export const chartOf = (id: string) => `${CHARTS}?m=${encodeURIComponent(id)}`;
export const ring = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mint)] focus-visible:ring-offset-2 focus-visible:ring-offset-background";
export const primary = `inline-flex min-h-[50px] items-center justify-center gap-2 rounded-[10px] bg-primary px-[22px] text-base font-medium text-primary-foreground transition-opacity hover:opacity-85 ${ring}`;
export const ghost = `inline-flex min-h-[50px] items-center justify-center gap-2 rounded-[10px] border bg-card px-[22px] text-base font-medium transition-colors hover:border-[var(--mint)] ${ring}`;
export const wrap = "mx-auto max-w-[1344px] px-5 sm:px-8";
export const h2 = "text-balance text-[clamp(28px,2.6vw,36px)] font-medium leading-[1.15] tracking-[-0.028em]";
export const section = "scroll-mt-16 border-t", pad = `${wrap} py-14 lg:py-24`;
export const under = `border-b border-foreground/35 pb-0.5 transition-colors hover:border-[var(--mint)] ${ring}`;
/** One button of a small group: filled when it is on. */
export const pill = (on: boolean) => `min-h-11 shrink-0 rounded-[10px] border px-4 text-[15px] transition-colors ${on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:border-foreground/40 hover:text-foreground"} ${ring}`;

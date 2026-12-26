export const DEMO = "/trade/demo", CHARTS = "/trade/charts", FUNDED = "/trade/access";
export const chartOf = (id: string) => `${CHARTS}?m=${encodeURIComponent(id)}`;
export const ring = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background";
export const primary = `inline-flex min-h-[48px] items-center justify-center gap-2 bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-opacity hover:opacity-85 ${ring}`;
export const ghost = `inline-flex min-h-[48px] items-center justify-center gap-2 border border-foreground/40 px-6 text-[15px] font-semibold transition-colors hover:border-foreground hover:bg-secondary ${ring}`;
export const wrap = "mx-auto max-w-[1360px] px-5 sm:px-8";
export const h2 = "text-balance text-[2rem] font-semibold leading-[1.06] tracking-[-0.035em] sm:text-[3.25rem]";

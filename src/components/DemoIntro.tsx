import { Link } from "react-router-dom";
import { ArrowUpRight, CandlestickChart, MonitorSmartphone, Wallet } from "lucide-react";
import { marketFromId } from "@/trade-chart/markets";
import { chartOf } from "@/pages/trade-welcome/shared";
import { FYNX_NEWS } from "@/lib/ecosystem";

/** Only a public instrument identifier crosses sites. Credentials stay in FYNX's login form. */
export default function DemoIntro({ destination, returning = false }: { destination: string; returning?: boolean }) {
  const market = marketFromId(new URL(destination, "https://www.fynxfunded.com").searchParams.get("m"));
  const chart = chartOf(market?.id || "HL:BTC");
  return <aside className="space-y-3 md:space-y-8" aria-label="Practice account">
    <div>
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">
        <Wallet size={16} aria-hidden /> Virtual starting balance
      </p>
      <p className="mt-2 text-[clamp(2.3rem,6vw,4.7rem)] text-foreground tabular-nums font-semibold leading-none tracking-[-.065em]">$100,000</p>
      <p className="mt-2 max-w-sm text-sm leading-snug md:mt-3 md:leading-relaxed text-muted-foreground">
        {returning ? <>Sign in to resume your existing portfolio.<span className="hidden md:inline"> Open positions may change in value while you are away.</span></> : <>No payment and no card. Virtual money only.<span className="hidden md:inline"> Demo balances have no cash value.</span></>}
      </p>
    </div>
    <div className="divide-y border-y">
      <Link to={chart} className="flex items-center gap-3 py-2.5 text-left hover:underline md:py-5">
        <CandlestickChart size={20} aria-hidden />
        <span className="min-w-0 flex-1 text-sm font-medium">
          {market ? `Preview ${market.symbol}` : "Preview the charts"}
          <span className="block text-xs font-normal leading-relaxed text-muted-foreground">
            {market?.kind || "Stock contracts, crypto and forex"}
          </span>
        </span><ArrowUpRight size={16} aria-hidden />
      </Link>
      <div className="hidden items-center gap-3 py-5 md:flex"><MonitorSmartphone size={20} aria-hidden />
        <p className="flex-1 text-sm">Continue on iPhone or computer<span className="block text-xs leading-relaxed text-muted-foreground">Use the same verified FYNX account on both devices.</span></p>
      </div>
    </div>
    <a href={FYNX_NEWS + "/trade"} className="hidden text-sm font-medium underline underline-offset-4 md:inline-block">Back to FYNX News</a>
  </aside>;
}

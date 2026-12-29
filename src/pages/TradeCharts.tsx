import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTheme } from "next-themes";
import EcosystemSwitch from "@/components/EcosystemSwitch";
import ThemeToggle from "@/components/ThemeToggle";
import TradeMark from "@/components/TradeMark";
import FynxChart from "@/trade-chart/FynxChart";
import LiveGate, { PRICE_SOURCES, readChartConsent, saveChartConsent } from "@/trade-chart/LiveGate";
import { marketFromId } from "@/trade-chart/markets";
import type { Market } from "@/trade-chart/types";

/** The FYNX chart on its own page: no account needed, view only. The market is kept in the address (?m=HL:BTC). */
export default function TradeCharts() {
  const [params, setParams] = useSearchParams(), { resolvedTheme } = useTheme();
  const [live, setLive] = useState(readChartConsent), [picked, setPicked] = useState<Market | null>(null);
  const id = params.get("m"), market = picked && picked.id === id ? picked : marketFromId(id) ?? marketFromId("HL:BTC")!;
  const choose = (m: Market) => { setPicked(m); setParams({ m: m.id }, { replace: true }); };
  const allow = (on: boolean) => { saveChartConsent(on); setLive(on); };
  return <div className="fynx-terminal flex h-[100dvh] flex-col bg-background text-foreground antialiased">
    <header className="flex shrink-0 items-center justify-between gap-1 border-b bg-card px-3 py-2">
      <TradeMark />
      <h1 className="sr-only">{market.symbol} live chart</h1>
      <div className="flex items-center gap-1"><Link to={`/trade/demo?m=${encodeURIComponent(market.id)}`} className="whitespace-nowrap rounded-md bg-primary px-2 py-2 text-xs sm:text-sm font-semibold text-primary-foreground hover:opacity-90">Trade<span className="hidden sm:inline"> on demo</span></Link><ThemeToggle /><EcosystemSwitch align="right" /></div>
    </header>
    <main className="relative min-h-0 flex-1 bg-card">{live ? <FynxChart market={market} onMarket={choose} dark={resolvedTheme !== "light"} /> : <LiveGate onAllow={() => allow(true)} />}</main>
    <footer className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 border-t bg-card px-3 py-1 text-[11px] text-muted-foreground"><span title={`Prices from ${PRICE_SOURCES}`}>View only. Prices can differ from your broker and are not advice.</span>{live && <button type="button" className="py-1 underline" onClick={() => allow(false)}>Turn off live prices</button>}</footer>
  </div>;
}

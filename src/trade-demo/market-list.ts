import { useEffect, useState } from "react";
import { loadHyperliquid, loadRates, type FeedDeps, type Rates } from "@/trade-chart/feeds";
import { FOREX_MARKETS, isCross, STARTER_MARKETS } from "@/trade-chart/markets";
import type { Market, MarketGroup } from "@/trade-chart/types";

/** Every market that can be traded on demo, with its price and how far it moved. */
export interface MarketList { markets: Market[]; state: "loading" | "ready" | "failed" }

/** Forex pairs with price and change since midnight UTC (dollar/yen: 24 hours, its source has no midnight price). */
export function forexRows(r: Rates | null, yen: Market | undefined): Market[] {
  const now: Record<string, number> = { USD: 1 }, start: Record<string, number> = { USD: 1 };
  if (yen?.price) { now.JPY = 1 / yen.price; if (yen.change !== undefined) start.JPY = 1 / (yen.price / (1 + yen.change / 100)); }
  for (const [code, [bid, ask]] of Object.entries(r?.pairs ?? {})) {
    const mid = (bid + ask) / 2, open = r?.open?.[code], base = code.slice(0, 3), quote = code.slice(3);
    if (quote === "USD") { now[base] = mid; if (open) start[base] = open; } else if (base === "USD") { now[quote] = 1 / mid; if (open) start[quote] = 1 / open; }
  }
  return FOREX_MARKETS.filter(m => !m.closeOnly).map(m => {
    const direct = isCross(m.code) ? undefined : r?.pairs[m.code], a = m.code.slice(0, 3), b = m.code.slice(3);
    const price = direct ? (direct[0] + direct[1]) / 2 : now[a] && now[b] ? now[a] / now[b] : undefined;
    const open = direct ? r?.open?.[m.code] : start[a] && start[b] ? start[a] / start[b] : undefined;
    return { ...m, ...(price ? { price } : {}), ...(price && open ? { change: (price / open - 1) * 100 } : {}) };
  });
}
export async function loadMarketList(deps: FeedDeps = {}): Promise<Market[]> {
  const [contracts, rates] = await Promise.all([loadHyperliquid(deps).catch(() => [] as Market[]), loadRates(deps).catch(() => null)]);
  if (!contracts.length && !rates) throw Error("no prices");
  // The yen contract is already in the list as USD/JPY.
  return [...forexRows(rates, contracts.find(m => m.code === "xyz:JPY")), ...(contracts.length ? contracts : STARTER_MARKETS).filter(m => m.group !== "Forex")];
}

/** The biggest moves among markets that really trade: at least a million dollars in 24 hours. */
export function movers(list: readonly Market[], group: MarketGroup | "All" = "All", count = 8): { up: Market[]; down: Market[] } {
  const rows = list.filter(m => (group === "All" || m.group === group) && m.change !== undefined && Number.isFinite(m.change) && (m.group === "Forex" || (m.volume ?? 0) >= 1_000_000)).sort((a, b) => b.change! - a.change!);
  return { up: rows.filter(m => m.change! > 0).slice(0, count), down: rows.filter(m => m.change! < 0).reverse().slice(0, count) };
}

let kept: Market[] = [];
/** Loads the list now and every minute while `active` and the page is visible. */
export function useMarketList(active: boolean): MarketList {
  const [list, setList] = useState<MarketList>(() => ({ markets: kept, state: kept.length ? "ready" : "loading" }));
  useEffect(() => {
    if (!active) return;
    let on = true;
    const run = () => { if (document.visibilityState !== "visible") return; loadMarketList().then(m => { kept = m; if (on) setList({ markets: m, state: "ready" }); }, () => { if (on) setList(l => (l.markets.length ? l : { markets: [], state: "failed" })); }); };
    run(); const t = setInterval(run, 60_000); document.addEventListener("visibilitychange", run);
    return () => { on = false; clearInterval(t); document.removeEventListener("visibilitychange", run); };
  }, [active]);
  return list;
}

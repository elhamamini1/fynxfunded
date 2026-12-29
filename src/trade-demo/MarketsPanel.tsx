import { useRef, useState } from "react";
import { Search, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatPrice, priceDigits } from "@/trade-chart/bars";
import { marketFromId, rememberToken } from "@/trade-chart/markets";
import type { Market, MarketGroup } from "@/trade-chart/types";
import type { DemoDesk, DeskView } from "./desk";
import { movers, useMarketList } from "./market-list";

type View = "mine" | "movers" | Exclude<MarketGroup, "Tokens">;
const VIEWS: readonly [View, string][] = [["mine", "My list"], ["movers", "Movers"], ["Forex", "Forex"], ["Stocks", "Stocks"], ["Indices", "Indices"], ["Commodities", "Commodities"], ["Crypto", "Crypto"]];
const rising = "text-foreground font-semibold", falling = "text-foreground/80";

export default function MarketsPanel({ desk, view, current, active, onPick, onSearch }: { desk: DemoDesk; view: DeskView; current: string; active: boolean; onPick: (m: Market) => void; onSearch: () => void }) {
  const [show, setShow] = useState<View>("mine"), [limit, setLimit] = useState(60), list = useMarketList(active), last = useRef(new Map<string, { price: number; up: boolean | null }>());
  const watch = view.save!.watch, byId = new Map(list.markets.map(m => [m.id, m]));
  const row = (m: Market, live = false) => {
    const info = byId.get(m.id) ?? m, q = live || !info.price ? desk.quote(m) : null, price = q ? q.quote.bid : info.price, digits = q?.demo.digits ?? info.digits ?? (price ? priceDigits(price) : 2), on = watch.includes(m.id);
    const was = last.current.get(m.id), up = q ? (was && was.price !== q.quote.bid ? q.quote.bid > was.price : was?.up ?? null) : null;
    if (q) last.current.set(m.id, { price: q.quote.bid, up });
    return <li key={m.id} className={cn("flex items-center border-b", m.id === current && "bg-secondary")}>
      <button type="button" onClick={() => onPick(m)} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-3 text-left hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none">
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{m.symbol}</span><span className="block truncate text-xs text-muted-foreground">{m.name}</span></span>
        {price ? <span className="shrink-0 text-right font-mono tabular-nums"><span className={cn("block text-[13px]", up === null ? "" : up ? rising : falling)}>{up !== null && <span aria-label={up ? "Rising" : "Falling"} className="mr-1 text-[10px]">{up ? "▴" : "▾"}</span>}{formatPrice(price, digits)}</span>{info.change !== undefined ? <span className={cn("block text-xs", Math.abs(info.change) < 0.005 ? "text-muted-foreground" : info.change > 0 ? rising : falling)}>{Math.abs(info.change) < 0.005 ? "" : info.change > 0 ? "+" : "−"}{Math.abs(info.change).toFixed(2)}%</span> : <span className="block text-xs text-muted-foreground">{q ? formatPrice(q.quote.ask, digits) : ""}</span>}</span> : <span className="text-xs text-muted-foreground">{m.closeOnly ? "Chart only" : "Waiting"}</span>}
      </button>
      <button type="button" aria-pressed={on} aria-label={on ? `Remove ${m.symbol} from my list` : `Add ${m.symbol} to my list`} className="grid h-11 w-11 shrink-0 place-items-center text-muted-foreground hover:text-foreground" onClick={() => { rememberToken(m); desk.toggleWatch(m.id); }}><Star size={16} className={on ? "fill-current text-foreground" : ""} /></button>
    </li>;
  };
  const group = show === "mine" || show === "movers" ? null : show, rows = group ? list.markets.filter(m => m.group === group) : [], best = show === "movers" ? movers(list.markets) : null;
  const heading = (text: string) => <h3 className="border-b bg-secondary/40 px-3 py-2 text-xs font-medium text-muted-foreground">{text}</h3>;
  return <>
    <div className="shrink-0 border-b"><div className="flex items-center gap-2 px-3 pt-2.5"><h2 className="sr-only">Markets</h2><button type="button" onClick={onSearch} className="flex w-full items-center gap-2 rounded-md border px-3 py-2.5 text-left text-sm text-muted-foreground hover:bg-secondary"><Search size={15} aria-hidden="true" />Find any market</button></div>
      <div className="flex gap-1 overflow-x-auto px-3 py-2 [scrollbar-width:none] lg:flex-wrap" role="group" aria-label="Kind of market">{VIEWS.map(([v, l]) => <button key={v} type="button" aria-pressed={show === v} onClick={() => { setShow(v); setLimit(60); }} className={cn("shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium", show === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary")}>{l}</button>)}</div></div>
    <div className="min-h-0 flex-1 overflow-y-auto">
      {show === "mine" && <ul aria-label="My markets">{watch.map(marketFromId).filter((m): m is Market => !!m).map(m => row(m, true))}{!watch.length && <li className="p-6 text-center text-sm text-muted-foreground">Tap the star next to a market to keep it here.</li>}</ul>}
      {show !== "mine" && list.state === "loading" && <p role="status" className="p-6 text-center text-sm text-muted-foreground">Loading markets</p>}
      {show !== "mine" && list.state === "failed" && <p role="status" className="p-6 text-center text-sm text-muted-foreground">The prices did not load. They are tried again every minute.</p>}
      {best && list.state === "ready" && <>{heading("Going up")}<ul aria-label="Going up">{best.up.map(m => row(m))}</ul>{heading("Going down")}<ul aria-label="Going down">{best.down.map(m => row(m))}</ul></>}
      {group && list.state === "ready" && <ul aria-label={group}>{rows.slice(0, limit).map(m => row(m))}{rows.length > limit && <li><button type="button" className="w-full py-3 text-sm underline" onClick={() => setLimit(n => n + 100)}>Show more ({rows.length - limit})</button></li>}</ul>}
      <p className="px-3 py-3 text-[11px] leading-relaxed text-muted-foreground">Change over 24 hours; forex since midnight UTC. {show === "mine" ? "Prices refresh every 5 to 25 seconds." : "This list refreshes every minute."}</p>
    </div></>;
}

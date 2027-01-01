import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { compact, formatPrice, priceDigits } from "@/trade-chart/bars";
import { flow, subscribeBook, type Book, type Level, type Print } from "@/trade-chart/book";
import type { Market } from "@/trade-chart/types";

const ROWS = 11, KEEP = 400, WINDOW = 300_000;
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false });

/** Who is waiting to buy and sell, and every trade as it happens. Tap a price to put it in a limit order. */
export default function DepthPanel({ market, onPrice }: { market: Market; onPrice?: (price: number) => void }) {
  const [book, setBook] = useState<Book | null>(null), [trades, setTrades] = useState<Print[]>([]), [live, setLive] = useState(false), pending = useRef<{ book: Book | null; trades: Print[] }>({ book: null, trades: [] });
  const has = market.provider === "hyperliquid";
  useEffect(() => {
    setBook(null); setTrades([]); setLive(false); pending.current = { book: null, trades: [] }; if (!has) return;
    const stop = subscribeBook(market.code, { onState: setLive, onBook: b => { pending.current.book = b; }, onTrades: t => { pending.current.trades.push(...t); } });
    // A busy market sends many changes a second: show them four times a second.
    const t = setInterval(() => { const p = pending.current; if (p.book) { setBook(p.book); p.book = null; } if (p.trades.length) { const fresh = p.trades.sort((a, b) => b.time - a.time); p.trades = []; setTrades(old => [...fresh, ...old].slice(0, KEEP)); } }, 250);
    return () => { stop(); clearInterval(t); };
  }, [market.code, has]);

  if (!has) return <p className="p-5 text-sm leading-relaxed text-muted-foreground">{market.symbol} has no public order book. Open a stock, index, commodity or crypto market, such as Gold or Bitcoin, to see its depth.</p>;
  if (!book) return <p role="status" className="p-5 text-sm text-muted-foreground">Opening the {market.symbol} order book</p>;
  const digits = Math.max(priceDigits(book.bids[0].price), ...[...book.bids, ...book.asks].slice(0, 8).map(l => String(l.price).split(".")[1]?.length ?? 0)), asks = book.asks.slice(0, ROWS), bids = book.bids.slice(0, ROWS), most = Math.max(asks.at(-1)?.total ?? 1, bids.at(-1)?.total ?? 1);
  const spread = book.asks[0].price - book.bids[0].price, f = flow(trades, Date.now(), WINDOW), sizes = trades.slice(0, 120).map(t => t.size * t.price).sort((a, b) => a - b), big = sizes.length > 20 ? sizes[Math.floor(sizes.length * 0.95)] : Infinity;
  const row = (l: Level, buy: boolean) => <li key={l.price}><button type="button" onClick={() => onPrice?.(l.price)} title="Put this price in a limit order" className="relative grid h-[25px] w-full grid-cols-3 items-center px-4 text-right font-mono text-xs tabular-nums hover:bg-secondary">
    <span aria-hidden="true" className={cn("absolute inset-y-px right-0 opacity-20", buy ? "bg-trade-gain" : "bg-trade-loss")} style={{ width: `${(l.total / most) * 100}%` }} />
    <span className={cn("relative text-left", buy ? "trade-gain" : "trade-loss")}>{formatPrice(l.price, digits)}</span><span className="relative">{compact(l.size)}</span><span className="relative text-muted-foreground">{compact(l.total)}</span></button></li>;
  return <div data-testid="depth">
    <div className="grid grid-cols-3 px-4 py-2 text-right text-[11px] text-muted-foreground"><span className="text-left">Price</span><span>Size</span><span>Total</span></div>
    <ul aria-label="Sellers">{[...asks].reverse().map(l => row(l, false))}</ul>
    <p className="flex justify-between border-y px-4 py-2 font-mono text-xs tabular-nums"><span className="font-sans text-muted-foreground">Spread</span><span>{formatPrice(spread, digits)} ({((spread / book.bids[0].price) * 100).toFixed(3)}%)</span></p>
    <ul aria-label="Buyers">{bids.map(l => row(l, true))}</ul>
    <section aria-label="Bought and sold" className="border-t px-4 py-4"><div className="flex justify-between text-xs"><span>Bought {f.share === null ? "—" : `${Math.round(f.share * 100)}%`}</span><span>Sold {f.share === null ? "—" : `${100 - Math.round(f.share * 100)}%`}</span></div>
      <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-trade-loss"><span className="bg-trade-gain" style={{ width: `${(f.share ?? 0.5) * 100}%` }} /></div><p className="mt-2 text-[11px] text-muted-foreground">Trades at the market in the last 5 minutes, since you opened this panel: ${compact(f.buy + f.sell)}</p></section>
    <section aria-label="Latest trades" className="border-t"><h3 className="flex justify-between px-4 py-2 text-[11px] text-muted-foreground"><span>Latest trades</span><span>{live ? "Live" : "Reconnecting"}</span></h3>
      <ul className="font-mono text-xs tabular-nums">{trades.slice(0, 40).map(t => { const large = t.size * t.price >= big; return <li key={t.id} className={cn("grid grid-cols-3 px-4 py-1 text-right", large && "bg-secondary font-semibold")}><span className={cn("text-left", t.buy ? "trade-gain" : "trade-loss")}>{formatPrice(t.price, digits)}</span><span>{compact(t.size)}</span><span className="text-muted-foreground">{clock(t.time)}</span></li>; })}</ul></section>
    <p className="px-4 py-4 text-[11px] leading-relaxed text-muted-foreground">Orders and trades of the Hyperliquid contract. Your demo orders are filled by the FYNX engine and do not appear here.</p>
  </div>;
}

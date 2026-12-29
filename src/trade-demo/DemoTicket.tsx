import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { marginUsd } from "@/engine/core";
import type { OrderType, Side } from "@/engine/types";
import { cn } from "@/lib/utils";
import { formatPrice } from "@/trade-chart/bars";
import type { Market } from "@/trade-chart/types";
import type { DemoDesk } from "./desk";
import { roundTo, startLots } from "./specs";
import { lotsForRisk, orderPrices, parseAmount, resultAt, stepLots, type StopUnit, type TicketInput } from "./ticket";
import { errorText, money, signed } from "./format";
import { toast } from "./notify";

const field = "w-full rounded-md border bg-background px-3 py-2.5 font-mono text-base tabular-nums outline-none focus:ring-2 focus:ring-ring sm:text-sm";

/** Order panel for any market. The market is fixed: give it a new `key` to change market. */
export default function DemoTicket({ desk, market, balance, freeMargin, disabled, lots, setLots, onDone }: { desk: DemoDesk; market: Market; balance: number; freeMargin: number; disabled: boolean; lots: string; setLots: (v: string) => void; onDone?: () => void }) {
  const [type, setType] = useState<OrderType>("market"), [price, setPrice] = useState(""), [stop, setStop] = useState(""), [target, setTarget] = useState(""), [unit, setUnit] = useState<StopUnit>("usd"), [busy, setBusy] = useState<Side | null>(null);
  const q = desk.quote(market), usd = q ? desk.usd(q.spec.quote) : null;
  const first = q && usd && !lots ? startLots(q.spec, q.quote.ask, usd, balance) : null;
  useEffect(() => { if (first) setLots(String(first)); }, [first, setLots]);
  const volume = parseAmount(lots) ?? 0, input: TicketInput = { type, lots: volume, price: parseAmount(price), stop: parseAmount(stop), target: parseAmount(target), unit };
  const ready = !!q && !!usd && volume >= 0.01 && (type === "market" || input.price !== null);
  const plan = (side: Side) => (ready ? orderPrices(side, input, q!.spec, q!.quote, usd!) : null), buy = plan("buy"), sell = plan("sell");
  const digits = q?.demo.digits ?? 2, unitName = market.id.startsWith("FX:") ? market.symbol.slice(0, 3) : market.group === "Crypto" || market.group === "Tokens" ? market.symbol.split(/[\s/]/)[0] : market.group === "Stocks" ? "share equivalents" : "units";
  let margin: number | null = null; if (q && volume) try { margin = marginUsd(q.spec, volume, { ...(desk.view.snapshot?.quotes ?? {}), [q.quote.symbol]: q.quote }); } catch { margin = null; }
  const riskOne = () => {
    if (!q || !usd || !input.stop) return;
    const distance = unit === "price" ? Math.abs((input.price ?? (q.quote.bid + q.quote.ask) / 2) - input.stop) : null, n = distance ? lotsForRisk(balance * 0.01, distance, q.spec, usd) : null;
    if (n) setLots(String(n)); else toast("The stop is too far away for a 1% risk at the smallest volume.");
  };
  const send = async (side: Side) => {
    const p = plan(side); if (!p || busy) return;
    setBusy(side);
    try {
      const snap = await desk.place(market, { side, type, lots: volume, ...(type === "market" ? {} : { price: p.entry }), ...(p.stopLoss !== undefined ? { stopLoss: p.stopLoss } : {}), ...(p.takeProfit !== undefined ? { takeProfit: p.takeProfit } : {}) });
      const opened = snap.state.positions[snap.state.positions.length - 1];
      toast.success(type === "market" && opened ? `${side === "buy" ? "Bought" : "Sold"} ${volume} ${market.symbol} at ${formatPrice(opened.entryPrice, digits)}` : `${side === "buy" ? "Buy" : "Sell"} ${type} placed at ${formatPrice(p.entry, digits)}`);
      setStop(""); setTarget(""); onDone?.();
    } catch (e) { toast.error(errorText(e)); } finally { setBusy(null); }
  };
  const figure = (label: string, value: string, tone = "") => <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{label}</dt><dd className={cn("font-mono tabular-nums", tone)}>{value}</dd></div>;

  if (market.closeOnly) return <p className="p-4 text-sm text-muted-foreground" data-testid="demo-ticket">{market.symbol} is for charts only: it has one official price a day.</p>;

  return <div className="space-y-4 p-4" data-testid="demo-ticket">
    <div className="grid grid-cols-3 gap-1 rounded-lg bg-secondary p-1" role="group" aria-label="Order type">{([["market", "Market"], ["limit", "Limit"], ["stop", "Stop"]] as const).map(([id, text]) => <button key={id} type="button" aria-pressed={type === id} onClick={() => { setType(id); if (id !== "market" && !price && q) setPrice(((q.quote.bid + q.quote.ask) / 2).toFixed(digits)); }} className={cn("rounded-md py-2 text-xs font-semibold", type === id ? "bg-background shadow-sm" : "text-muted-foreground")}>{text}</button>)}</div>
    {type !== "market" && <label className="block text-xs text-muted-foreground">{type === "limit" ? "Buy lower or sell higher than now, at" : "Buy higher or sell lower than now, at"}<input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} className={cn(field, "mt-1 text-foreground")} /></label>}
    <div>
      <label htmlFor="demo-lots" className="text-xs text-muted-foreground">Volume (lots)</label>
      <div className="mt-1 flex gap-2"><button type="button" aria-label="Less volume" className="grid w-12 shrink-0 place-items-center rounded-md border hover:bg-secondary" onClick={() => q && setLots(String(stepLots(volume || 0.01, false, q.spec)))}><Minus size={16} /></button><input id="demo-lots" inputMode="decimal" value={lots} onChange={e => setLots(e.target.value)} className={cn(field, "text-center font-semibold")} /><button type="button" aria-label="More volume" className="grid w-12 shrink-0 place-items-center rounded-md border hover:bg-secondary" onClick={() => q && setLots(String(stepLots(volume || 0.01, true, q.spec)))}><Plus size={16} /></button></div>
      {q && volume > 0 && <p className="mt-1.5 text-xs text-muted-foreground">{(volume * q.spec.contractSize).toLocaleString("en-US", { maximumFractionDigits: 2 })} {unitName}</p>}
    </div>
    <fieldset>
      <legend className="flex w-full items-center justify-between text-xs text-muted-foreground"><span>Stop loss and take profit</span><span className="flex rounded-md bg-secondary p-0.5" role="group" aria-label="Enter stops as">{([["usd", "$"], ["price", "Price"]] as const).map(([id, text]) => <button key={id} type="button" aria-pressed={unit === id} onClick={() => { setUnit(id); setStop(""); setTarget(""); }} className={cn("min-w-9 rounded px-2 py-1 text-[11px] font-semibold", unit === id && "bg-background text-foreground shadow-sm")}>{text}</button>)}</span></legend>
      <div className="mt-1.5 grid grid-cols-2 gap-2">
        <input aria-label={unit === "usd" ? "Stop loss in dollars" : "Stop loss price"} inputMode="decimal" value={stop} onChange={e => setStop(e.target.value)} placeholder={unit === "usd" ? "Max loss $" : "Stop price"} className={field} />
        <input aria-label={unit === "usd" ? "Take profit in dollars" : "Take profit price"} inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} placeholder={unit === "usd" ? "Take profit $" : "Target price"} className={field} />
      </div>
      {unit === "price" && input.stop !== null && <button type="button" className="mt-2 text-xs font-medium underline underline-offset-2" onClick={riskOne}>Set the volume so this stop risks 1% ({money(balance * 0.01)})</button>}
    </fieldset>
    <dl className="space-y-1.5 rounded-lg border p-3 text-xs">
      {figure("Trade value", q && usd && volume ? money(((q.quote.bid + q.quote.ask) / 2) * volume * q.spec.contractSize * usd) : "—")}
      {figure(`Margin needed (1:${q?.spec.leverage ?? "—"})`, margin === null ? "—" : money(margin), margin !== null && margin > freeMargin ? "font-bold underline decoration-dashed underline-offset-4" : "")}
      {figure("Free margin", money(freeMargin))}
      {(["buy", "sell"] as const).map(side => { const p = side === "buy" ? buy : sell; if (!p || !q || !usd || (p.stopLoss === undefined && p.takeProfit === undefined)) return null; const at = (v?: number) => v === undefined ? "off" : `${formatPrice(v, digits)} (${signed(resultAt(side, p.entry, v, q.spec, volume, usd))})`; return <div key={side} className="border-t pt-1.5">{figure(`${side === "buy" ? "Buy" : "Sell"} stop`, at(p.stopLoss))}{figure(`${side === "buy" ? "Buy" : "Sell"} target`, at(p.takeProfit))}</div>; })}
    </dl>
    <div className="grid grid-cols-2 gap-2">{(["sell", "buy"] as const).map(side => <button key={side} type="button" disabled={!ready || disabled || !!busy} onClick={() => void send(side)} className={cn("rounded-lg py-3 font-semibold transition active:scale-[.98] disabled:opacity-40", side === "sell" ? "trade-sell" : "trade-buy")}>{side === "sell" ? "Sell" : "Buy"}{type === "market" ? "" : ` ${type}`}<span className="block font-mono text-xs font-normal tabular-nums">{q ? formatPrice(type === "market" ? (side === "sell" ? q.quote.bid : q.quote.ask) : input.price ?? NaN, digits) : "Waiting for a price"}</span></button>)}</div>
    <p className="text-[11px] leading-relaxed text-muted-foreground">Demo money. The spread and leverage are typical examples, not the terms of a funded account.</p>
    <PriceAlerts desk={desk} market={market} digits={digits} />
  </div>;
}

/** Tells the trader when a price is reached, without opening a trade. */
function PriceAlerts({ desk, market, digits }: { desk: DemoDesk; market: Market; digits: number }) {
  const [text, setText] = useState(""), mine = (desk.view.save?.alerts ?? []).filter(a => a.marketId === market.id);
  const add = () => { const p = parseAmount(text); if (!p) { toast.error("Type the price you want to hear about."); return; } try { desk.addAlert(market, roundTo(p, digits)); setText(""); toast.success(`You will hear when ${market.symbol} reaches ${formatPrice(p, digits)}.`); } catch (e) { toast.error(errorText(e)); } };
  return <section aria-label="Price alerts" className="border-t pt-4"><form className="flex gap-2" onSubmit={e => { e.preventDefault(); add(); }}><input inputMode="decimal" aria-label="Alert me at this price" placeholder="Alert me at price" value={text} onChange={e => setText(e.target.value)} className={cn(field, "min-w-0 flex-1")} /><button type="submit" className="shrink-0 rounded-md border px-4 text-sm font-medium hover:bg-secondary">Set alert</button></form>
    {mine.length > 0 && <ul className="mt-2 divide-y text-sm">{mine.map(a => <li key={a.id} className="flex items-center justify-between py-1.5"><span className="font-mono tabular-nums">{a.above ? "Up to" : "Down to"} {formatPrice(a.price, digits)}</span><button type="button" className="px-2 py-1.5 text-xs underline underline-offset-2" onClick={() => desk.removeAlert(a.id)}>Remove</button></li>)}</ul>}
    <p className="mt-2 text-[11px] text-muted-foreground">Alerts work while this page is open.</p></section>;
}

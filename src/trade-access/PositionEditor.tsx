import { useMemo, useState } from 'react';
import type { Position } from '@/engine/types';
import type { Snapshot } from '@/engine/venue';
import { findPair } from './instruments';
import { breakEvenChange, breakEvenErrors, breakEvenPreview, closeSidePrice, levelErrors, parseBreakEven, levelOutcome, parseCloseLots, parseLevel, parseTrailing, partialTakeChange, partialTakeErrors, protectionChange, trailingPreview, type PartialTakeDraft } from './protection';
import type { EngineHandle } from './useEngine';
import { closedSentence, type PairMarket } from './market-hours';
import { editorRiskProblem, tradeRiskFromSnapshot } from './trade-risk';
import { reverseBlocked } from './reverse';
import { closeByAllPlan, closeByCandidates, closeByPreview } from './close-by';

const money = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(n);
const signedPips = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)} pips`;

/**
 * Change the stop loss / take profit of an open position, or close part of it.
 * Shows the dollar result at each level and how a stop compares with the room
 * left before the account's loss limit, switch a trailing stop on or off, and
 * set a partial take profit (close part at a first level, optionally moving
 * the stop of the rest to break-even), and an automatic break-even (the stop
 * moves to the entry, plus optional locked pips, once the price is far enough
 * in profit).
 * The engine validates again on send.
 */
export default function PositionEditor({ position: p, snapshot, engine, onDone, hours, now = Date.now() }: { position: Position; snapshot: Snapshot; engine: EngineHandle; onDone: (message: string) => void; hours?: PairMarket; now?: number }) {
  const closed = !!hours && !hours.open;
  const pair = findPair(p.symbol);
  const digits = pair?.digits ?? 5;
  const [slText, setSl] = useState(p.stopLoss === undefined ? '' : p.stopLoss.toFixed(digits));
  const [tpText, setTp] = useState(p.takeProfit === undefined ? '' : p.takeProfit.toFixed(digits));
  const [trailText, setTrail] = useState(p.trailingStop ? String(p.trailingStop.pips) : '');
  const [partPriceText, setPartPrice] = useState(p.partialTake ? p.partialTake.price.toFixed(digits) : '');
  const [partLotsText, setPartLots] = useState(p.partialTake ? p.partialTake.lots.toFixed(2) : '');
  const [partBreakEven, setPartBreakEven] = useState(p.partialTake ? !!p.partialTake.breakEven : true);
  const [beText, setBe] = useState(p.breakEven ? String(p.breakEven.pips) : '');
  const [beLockText, setBeLock] = useState(p.breakEven?.lockPips ? String(p.breakEven.lockPips) : '');
  const [closeText, setCloseText] = useState('');
  const [closeError, setCloseError] = useState('');
  const quote = snapshot.quotes[p.symbol];
  const closing = quote ? closeSidePrice(p.side, quote) : undefined;
  const sl = parseLevel(slText, digits, 'Stop loss'), tp = parseLevel(tpText, digits, 'Take profit');
  const slValue = sl.ok ? sl.value : null, tpValue = tp.ok ? tp.value : null;
  const trail = parseTrailing(trailText);
  const trailValue = trail.ok ? trail.value : null;
  // Partial take profit: empty price and volume = none.
  const partPrice = parseLevel(partPriceText, digits, 'Partial take profit');
  const partLotsRaw = partLotsText.trim().replace(',', '.');
  const partLots = partLotsRaw ? Number(partLotsRaw) : null;
  const partEmpty = partPrice.ok && partPrice.value === null && partLots === null;
  const partDraft: PartialTakeDraft | null = !partEmpty && partPrice.ok && partPrice.value !== null && partLots !== null && Number.isFinite(partLots) ? { price: partPrice.value, lots: Math.round(partLots * 100) / 100, breakEven: partBreakEven } : null;
  const partChange = partEmpty ? partialTakeChange(p.partialTake, null) : partDraft ? partialTakeChange(p.partialTake, partDraft) : undefined;
  const partErrors = partEmpty ? [] : 'error' in partPrice ? [partPrice.error] : !partDraft ? ['Partial take profit: type both the price and the volume to close (e.g. 0.50), or clear both.'] : tp.ok ? partialTakeErrors(p.side, p.entryPrice, partChange !== undefined ? closing : undefined, p.lots, tpValue, partDraft, digits) : [];
  // Automatic break-even: a new or changed setting is checked like the engine does; a kept one is left alone.
  const be = parseBreakEven(beText, beLockText);
  const beDraft = be.ok ? be.value : null;
  const beChange = be.ok ? breakEvenChange(p.breakEven, beDraft) : undefined;
  const beErrors = 'error' in be ? [be.error] : pair && beChange && sl.ok ? breakEvenErrors(pair, p.side, p.entryPrice, closing, { pips: beChange.pips, lockPips: beChange.lockPips ?? 0 }, slValue) : [];
  const bePreview = pair && beDraft ? breakEvenPreview(pair, p.side, p.entryPrice, beDraft) : null;
  const errors = [...('error' in sl ? [sl.error] : []), ...('error' in tp ? [tp.error] : []), ...('error' in trail ? [trail.error] : []), ...(sl.ok && tp.ok ? levelErrors(p.side, closing, slValue, tpValue, digits) : []), ...partErrors, ...beErrors];
  const change: { stopLoss?: number | null; takeProfit?: number | null; trailingPips?: number | null; partialTake?: PartialTakeDraft | null; breakEven?: { pips: number; lockPips?: number } | null } = sl.ok && tp.ok && trail.ok ? protectionChange(p, { stopLoss: slValue, takeProfit: tpValue }) : {};
  if (sl.ok && tp.ok && trail.ok && (p.trailingStop?.pips ?? null) !== trailValue) change.trailingPips = trailValue;
  if (sl.ok && tp.ok && trail.ok && partChange !== undefined) change.partialTake = partChange;
  if (sl.ok && tp.ok && trail.ok && beChange !== undefined) change.breakEven = beChange;
  const preview = pair && trailValue !== null ? trailingPreview(pair, p.side, p.entryPrice, closing, trailValue, slValue) : null;
  const changed = Object.keys(change).length > 0;

  const outcome = (level: number | null) => (pair && level !== null ? levelOutcome(pair, p.side, p.lots, p.entryPrice, level, snapshot.quotes) : null);
  const atStop = outcome(slValue), atTarget = outcome(tpValue);
  const atPartial = partDraft && pair ? levelOutcome(pair, p.side, partDraft.lots, p.entryPrice, partDraft.price, snapshot.quotes) : null;
  const restLots = partDraft ? Math.round((p.lots - partDraft.lots) * 100) / 100 : null;
  const halfLots = Math.floor((p.lots / 2) * 100) / 100;
  // Optional "stop loss required" / "maximum risk per trade" (the server checks again with its exact prices).
  const riskRule = tradeRiskFromSnapshot(snapshot);
  const lossAt = (o: ReturnType<typeof outcome>) => (o && o.dollars !== null ? Math.max(0, -o.dollars) : null);
  const riskProblem = sl.ok ? editorRiskProblem(riskRule, { hasStop: p.stopLoss !== undefined, risk: lossAt(outcome(p.stopLoss ?? null)) }, { hasStop: slValue !== null, risk: lossAt(atStop) }, snapshot.metrics.balance, 'trade') : null;
  if (riskProblem) errors.push(riskProblem);
  const floating = useMemo(() => (pair && closing !== undefined ? levelOutcome(pair, p.side, p.lots, p.entryPrice, closing, snapshot.quotes).dollars : null), [pair, closing, p, snapshot.quotes]);
  const moreLoss = atStop?.dollars !== null && atStop?.dollars !== undefined && floating !== null ? Math.max(0, floating - atStop.dollars) : null;
  // Room before the loss limit is only shown while every open trade has a price (see metricsGaps).
  const roomKnown = !snapshot.metrics.unpriced?.length;
  const room = snapshot.metrics.roomToFloor;
  const canBreakEven = closing !== undefined && (p.side === 'buy' ? closing > p.entryPrice : closing < p.entryPrice);
  const id = `edit-${p.id}`;
  // Reverse: close all of it and open the same volume the other way in one server step.
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reverseKey, setReverseKey] = useState('');
  const newSide = p.side === 'buy' ? 'sell' : 'buy';
  const reverseBlock = reverseBlocked({ position: p, positions: snapshot.state.positions, stopRequired: !!riskRule, hedgingAllowed: snapshot.hedging?.allowed !== false });
  const reverse = async () => {
    if (closed || reverseBlock) return;
    const ok = await engine.run(g => g.reversePosition(snapshot.state.accountId, p.id, reverseKey));
    if (ok) onDone(`Reversed ${p.symbol} ${p.id}: closed ${p.lots.toFixed(2)} lots ${p.side.toUpperCase()} and opened ${p.lots.toFixed(2)} lots ${newSide.toUpperCase()} at ${closing === undefined ? 'the market price' : closing.toFixed(digits)}. Set a stop loss on the new trade.`);
  };

  // Close by: close against an opposite trade on the same pair, at the two entry prices (no spread).
  const opposites = closeByCandidates(p, snapshot.state.positions);
  const [closeByOpen, setCloseByOpen] = useState(false);
  const [closeById, setCloseById] = useState('');
  const opposite = opposites.find(x => x.id === closeById) ?? opposites[0];
  const byPreview = pair && opposite ? closeByPreview(pair, p, opposite, snapshot.quotes) : null;
  // "Close opposite": every buy/sell pair on this symbol at once (oldest first, same as the Positions tab bar).
  // Offered here only when it does more than the single close by above (two or more pairs).
  const allPlan = pair && opposites.length ? closeByAllPlan(pair, snapshot.state.positions, snapshot.quotes) : null;
  const allOffered = allPlan !== null && allPlan.rounds.length > 1;
  const doCloseByAll = async () => {
    if (closed || !allPlan || !allOffered) return;
    const plan = allPlan;
    const ok = await engine.run(g => g.closeByAll(snapshot.state.accountId, plan.symbol));
    if (ok) onDone(`Closed ${plan.rounds.length} opposite pairs on ${plan.symbol} (${plan.lots.toFixed(2)} lots each way) at the entry prices${plan.dollars === null ? '' : `: ${money(plan.dollars)} before commission`}. ${plan.left ? `${plan.left.lots.toFixed(2)} lots ${plan.left.side.toUpperCase()} stay open.` : `No ${plan.symbol} trades are left open.`}`);
  };
  const doCloseBy = async () => {
    if (closed || !opposite || !byPreview) return;
    const ok = await engine.run(g => g.closeBy(snapshot.state.accountId, p.id, opposite.id));
    if (ok) onDone(`Closed ${byPreview.lots.toFixed(2)} lots ${p.side.toUpperCase()} #${p.id} against ${byPreview.lots.toFixed(2)} lots ${opposite.side.toUpperCase()} #${opposite.id} on ${p.symbol}${byPreview.dollars === null ? '' : `: ${money(byPreview.dollars)} before commission`}.${byPreview.left ? ` #${byPreview.left.id} stays open with ${byPreview.left.lots.toFixed(2)} lots.` : ' Both trades are closed.'}`);
  };

  const save = async () => {
    if (errors.length || !changed || closed) return;
    const ok = await engine.run(g => g.modifyPosition(snapshot.state.accountId, p.id, change));
    const partText = partDraft ? `, partial take profit ${partDraft.lots.toFixed(2)} lots at ${partDraft.price.toFixed(digits)}${partDraft.breakEven ? ' then stop to break-even' : ''}` : partEmpty && p.partialTake ? ', partial take profit removed' : '';
    const beText2 = beDraft && bePreview ? `, automatic break-even at +${beDraft.pips} pips (stop to ${bePreview.stopAt.toFixed(digits)})` : !beDraft && p.breakEven ? ', automatic break-even off' : '';
    if (ok) onDone(`${p.symbol} ${p.id}: stop loss ${slValue === null ? 'removed' : slValue.toFixed(digits)}, take profit ${tpValue === null ? 'removed' : tpValue.toFixed(digits)}, trailing stop ${trailValue === null ? 'off' : `${trailValue} pips`}${partText}${beText2}.`);
  };
  const closePart = async () => {
    if (closed) return;
    const lots = parseCloseLots(closeText, p.lots);
    if ('error' in lots) { setCloseError(lots.error); return; }
    setCloseError('');
    const ok = await engine.run(g => g.closePosition(snapshot.state.accountId, p.id, lots.value));
    if (ok) onDone(`Closed ${lots.value.toFixed(2)} of ${p.lots.toFixed(2)} lots ${p.symbol}; ${(Math.round((p.lots - lots.value) * 100) / 100).toFixed(2)} lots stay open.`);
  };

  const input = 'mt-1 w-full min-w-0 rounded-md border bg-background px-2 py-1.5 font-mono text-sm';
  return <form data-testid="position-editor" aria-label={`Edit ${p.symbol} position ${p.id}`} className="sticky left-0 grid max-w-[100vw] gap-3 bg-secondary/30 p-3 text-xs md:grid-cols-[1fr_1fr_auto]" onSubmit={e => { e.preventDefault(); void save(); }}>
    <div>
      <label htmlFor={`${id}-sl`} className="text-muted-foreground">Stop loss (price)</label>
      <input id={`${id}-sl`} inputMode="decimal" value={slText} onChange={e => setSl(e.target.value)} placeholder="None" className={input} />
      <p className="mt-1 min-h-4 text-muted-foreground" data-testid="sl-outcome">{atStop ? <>If hit: <span className={atStop.dollars !== null && atStop.dollars < 0 ? 'text-red-500' : 'text-emerald-500'}>{atStop.dollars === null ? '—' : money(atStop.dollars)}</span> ({signedPips(atStop.pips)}) before commission</> : 'No stop: the loss is limited only by the account rules.'}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {canBreakEven && <button type="button" onClick={() => setSl(p.entryPrice.toFixed(digits))} className="rounded border px-2 py-0.5 hover:bg-secondary">Stop to break-even ({p.entryPrice.toFixed(digits)})</button>}
        {slText && !(riskRule && p.stopLoss !== undefined) && <button type="button" onClick={() => setSl('')} className="rounded border px-2 py-0.5 hover:bg-secondary">Remove stop</button>}
      </div>
    </div>
    <div>
      <label htmlFor={`${id}-tp`} className="text-muted-foreground">Take profit (price)</label>
      <input id={`${id}-tp`} inputMode="decimal" value={tpText} onChange={e => setTp(e.target.value)} placeholder="None" className={input} />
      <p className="mt-1 min-h-4 text-muted-foreground" data-testid="tp-outcome">{atTarget ? <>If hit: <span className={atTarget.dollars !== null && atTarget.dollars < 0 ? 'text-red-500' : 'text-emerald-500'}>{atTarget.dollars === null ? '—' : money(atTarget.dollars)}</span> ({signedPips(atTarget.pips)}) before commission</> : 'No target set.'}</p>
      {tpText && <button type="button" onClick={() => setTp('')} className="mt-1 rounded border px-2 py-0.5 hover:bg-secondary">Remove target</button>}
    </div>
    <div className="md:col-span-2">
      <label htmlFor={`${id}-trail`} className="block text-muted-foreground">Trailing stop (pips)</label>
      <input id={`${id}-trail`} inputMode="decimal" value={trailText} onChange={e => setTrail(e.target.value)} placeholder="Off" aria-describedby={`${id}-trail-note`} className={`${input} md:max-w-[12rem]`} />
      <p id={`${id}-trail-note`} className="mt-1 min-h-4 text-muted-foreground" data-testid="trailing-outcome">{preview
        ? preview.started
          ? <>Started: the stop follows {trailValue} pips behind the {p.side === 'buy' ? 'bid' : 'ask'} and only moves towards profit.{preview.movesTo !== null ? <> After saving it moves to <span className="font-mono text-foreground">{preview.movesTo.toFixed(digits)}</span> on the next price.</> : ' It moves again once the price gains at least one more pip.'}</>
          : <>Starts when the {p.side === 'buy' ? 'bid' : 'ask'} reaches <span className="font-mono text-foreground">{preview.startsAt.toFixed(digits)}</span> ({trailValue} pips in profit), with the stop at break-even; then it follows the price {trailValue} pips behind and never moves back. Until then the stop loss above applies.</>
        : 'Off. With a distance, the trading server moves your stop loss behind the price as it gains, even with this page closed.'}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {[10, 20, 50].map(n => <button key={n} type="button" onClick={() => setTrail(String(n))} className="rounded border px-2 py-0.5 hover:bg-secondary" aria-pressed={trailValue === n}>{n} pips</button>)}
        {trailText && <button type="button" onClick={() => setTrail('')} className="rounded border px-2 py-0.5 hover:bg-secondary">Trailing off</button>}
      </div>
    </div>
    <fieldset className="min-w-0 md:col-span-2" data-testid="break-even">
      <legend className="text-muted-foreground">Automatic break-even (move the stop to the entry once in profit)</legend>
      <div className="mt-1 grid grid-cols-2 gap-2 sm:max-w-sm">
        <div className="min-w-0">
          <label htmlFor={`${id}-be`} className="block text-muted-foreground">At profit (pips)</label>
          <input id={`${id}-be`} inputMode="decimal" value={beText} onChange={e => setBe(e.target.value)} placeholder="Off" aria-describedby={`${id}-be-note`} className={input} />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-bel`} className="block text-muted-foreground">Lock in (pips)</label>
          <input id={`${id}-bel`} inputMode="decimal" value={beLockText} onChange={e => setBeLock(e.target.value)} placeholder="0" aria-describedby={`${id}-be-note`} className={input} />
        </div>
      </div>
      <p id={`${id}-be-note`} className="mt-1 min-h-4 text-muted-foreground" data-testid="break-even-outcome">{beDraft && bePreview
        ? <>When the {p.side === 'buy' ? 'bid' : 'ask'} reaches <span className="font-mono text-foreground">{bePreview.triggerAt.toFixed(digits)}</span> ({beDraft.pips} pips in profit), the stop loss moves to <span className="font-mono text-foreground">{bePreview.stopAt.toFixed(digits)}</span> ({beDraft.lockPips ? `entry + ${beDraft.lockPips} pips` : 'the entry'}){pair && beDraft.lockPips > 0 && <>, locking in about <span className="text-emerald-500">{money(levelOutcome(pair, p.side, p.lots, p.entryPrice, bePreview.stopAt, snapshot.quotes).dollars ?? 0)}</span> before commission</>}. It happens once, even with this page closed; until then the stop loss above applies.</>
        : 'Off. With a profit in pips, the trading server moves your stop loss to the entry once the price gets there, so a winning trade cannot turn into a loss.'}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {[10, 20, 30].map(n => <button key={n} type="button" onClick={() => setBe(String(n))} className="rounded border px-2 py-0.5 hover:bg-secondary" aria-pressed={beDraft?.pips === n}>At +{n} pips</button>)}
        {(beText || beLockText) && <button type="button" onClick={() => { setBe(''); setBeLock(''); }} className="rounded border px-2 py-0.5 hover:bg-secondary">Break-even off</button>}
      </div>
    </fieldset>
    <fieldset className="min-w-0 md:col-span-2" data-testid="partial-take">
      <legend className="text-muted-foreground">Partial take profit (close part at a first target)</legend>
      <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <div className="min-w-0">
          <label htmlFor={`${id}-ptp`} className="sr-only">Partial take profit price</label>
          <input id={`${id}-ptp`} inputMode="decimal" value={partPriceText} onChange={e => setPartPrice(e.target.value)} placeholder="Price" aria-describedby={`${id}-ptp-note`} className={input} />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-ptl`} className="sr-only">Lots to close at the partial take profit</label>
          <input id={`${id}-ptl`} inputMode="decimal" value={partLotsText} onChange={e => setPartLots(e.target.value)} placeholder="Lots" aria-describedby={`${id}-ptp-note`} className={input} />
        </div>
        <label className="col-span-2 mt-1 flex items-center gap-1.5 sm:col-span-1"><input type="checkbox" checked={partBreakEven} onChange={e => setPartBreakEven(e.target.checked)} /> Then stop to break-even</label>
      </div>
      <p id={`${id}-ptp-note`} className="mt-1 min-h-4 text-muted-foreground" data-testid="partial-outcome">{partDraft && atPartial && restLots !== null && restLots > 0
        ? <>When the {p.side === 'buy' ? 'bid' : 'ask'} reaches <span className="font-mono text-foreground">{partDraft.price.toFixed(digits)}</span>: closes {partDraft.lots.toFixed(2)} lots for <span className={atPartial.dollars !== null && atPartial.dollars < 0 ? 'text-red-500' : 'text-emerald-500'}>{atPartial.dollars === null ? '—' : money(atPartial.dollars)}</span> ({signedPips(atPartial.pips)}) before commission; {restLots.toFixed(2)} lots stay open{partDraft.breakEven ? <> with the stop loss moved to the entry <span className="font-mono text-foreground">{p.entryPrice.toFixed(digits)}</span></> : ''}{tpValue !== null ? <> and run to the take profit {tpValue.toFixed(digits)}</> : ''}.</>
        : p.lots <= 0.01 ? 'A 0.01-lot position cannot be split.' : 'Off. With a price and a volume, the trading server closes that part when the price gets there, even with this page closed.'}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {p.lots > 0.01 && <button type="button" onClick={() => setPartLots(halfLots.toFixed(2))} className="rounded border px-2 py-0.5 hover:bg-secondary">Half ({halfLots.toFixed(2)} lots)</button>}
        {pair && tpValue !== null && <button type="button" onClick={() => { const mid = (p.entryPrice + tpValue) / 2; const step = 10 ** -digits; setPartPrice((Math.round(mid / step) * step).toFixed(digits)); }} className="rounded border px-2 py-0.5 hover:bg-secondary">Halfway to target</button>}
        {(partPriceText || partLotsText) && <button type="button" onClick={() => { setPartPrice(''); setPartLots(''); }} className="rounded border px-2 py-0.5 hover:bg-secondary">Remove partial</button>}
      </div>
    </fieldset>
    <div className="flex flex-col gap-2 md:col-start-3 md:row-start-1 md:row-span-2 md:w-48">
      <button type="submit" disabled={engine.busy || closed || !changed || errors.length > 0} className="rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">Save levels</button>
      <div className="flex gap-1">
        <label htmlFor={`${id}-lots`} className="sr-only">Lots to close</label>
        <input id={`${id}-lots`} inputMode="decimal" value={closeText} onChange={e => setCloseText(e.target.value)} placeholder="Lots" className="w-full min-w-0 rounded-md border bg-background px-2 py-1 font-mono" />
        <button type="button" disabled={engine.busy || closed || p.lots <= 0.01} onClick={() => void closePart()} className="shrink-0 rounded-md border px-2 py-1 hover:bg-secondary disabled:opacity-50">Close part</button>
      </div>
      <button type="button" data-testid="reverse-open" disabled={engine.busy || closed} aria-expanded={reverseOpen} onClick={() => { setReverseOpen(o => !o); setReverseKey(`rev-${p.id}-${Date.now().toString(36)}`); }} className="rounded-md border px-3 py-1 hover:bg-secondary disabled:opacity-50">Reverse to {newSide.toUpperCase()}</button>
      {opposites.length > 0 && <button type="button" data-testid="close-by-open" disabled={engine.busy || closed} aria-expanded={closeByOpen} onClick={() => setCloseByOpen(o => !o)} className="rounded-md border px-3 py-1 hover:bg-secondary disabled:opacity-50">Close by opposite trade</button>}
      <button type="button" onClick={() => onDone('')} className="rounded-md border px-3 py-1 hover:bg-secondary">Cancel</button>
    </div>
    {closeByOpen && opposite && <div data-testid="close-by-confirm" role="group" aria-label={`Close ${p.symbol} position ${p.id} by an opposite trade`} className="space-y-2 rounded-md border border-primary/40 bg-background p-3 md:col-span-3">
      <p className="font-semibold text-foreground">Close against an opposite {p.symbol} trade?</p>
      <fieldset className="space-y-1">
        <legend className="text-muted-foreground">Opposite trade</legend>
        {opposites.map(o => <label key={o.id} className="flex items-center gap-2 font-mono text-foreground">
          <input type="radio" name={`${id}-by`} value={o.id} checked={o.id === opposite.id} onChange={() => setCloseById(o.id)} />
          #{o.id} {o.side.toUpperCase()} {o.lots.toFixed(2)} lots at {o.entryPrice.toFixed(digits)}
        </label>)}
      </fieldset>
      {byPreview && <ul data-testid="close-by-preview" className="list-disc space-y-1 pl-4 text-muted-foreground">
        <li>Closes {byPreview.lots.toFixed(2)} lots of both trades at once, without the market: this {p.side.toUpperCase()} at <span className="font-mono text-foreground">{opposite.entryPrice.toFixed(digits)}</span> (the entry of #{opposite.id}).</li>
        <li>Result of the pair: <span className={byPreview.dollars !== null && byPreview.dollars < 0 ? 'text-red-500' : 'text-emerald-500'}>{byPreview.dollars === null ? '—' : money(byPreview.dollars)}</span> ({signedPips(byPreview.pips)}) before commission, the distance between the two entries.{byPreview.saved !== null && byPreview.saved > 0 && <> Closing both at today&apos;s bid and ask would give {byPreview.atMarket === null ? '—' : money(byPreview.atMarket)}: close by saves about <span className="text-emerald-500">{money(byPreview.saved)}</span> of spread.</>}</li>
        <li>{byPreview.left ? <>#{byPreview.left.id} stays open with {byPreview.left.lots.toFixed(2)} lots {byPreview.left.side.toUpperCase()} and keeps its stop loss and take profit.</> : 'Both trades close in full.'} Closing commission and swap are charged as for any close.</li>
      </ul>}
      <div className="flex flex-wrap gap-2">
        <button type="button" data-testid="close-by-confirm-button" disabled={engine.busy || closed || !byPreview} onClick={() => void doCloseBy()} className="rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">Confirm: close {byPreview?.lots.toFixed(2) ?? ''} lots against #{opposite.id}</button>
        <button type="button" onClick={() => setCloseByOpen(false)} className="rounded-md border px-3 py-1 hover:bg-secondary">Keep both</button>
      </div>
      {allOffered && allPlan && <div data-testid="close-by-all-editor" className="space-y-1 border-t pt-2">
        <p className="font-semibold text-foreground">Or close every opposite {allPlan.symbol} pair at once</p>
        <p className="text-muted-foreground" data-testid="close-by-all-editor-summary">{allPlan.rounds.length} pairs, {allPlan.lots.toFixed(2)} lots each way, oldest trades first, all in one step on the trading server without the market. Result of all pairs: <span className={allPlan.dollars !== null && allPlan.dollars < 0 ? 'text-red-500' : 'text-emerald-500'}>{allPlan.dollars === null ? '—' : money(allPlan.dollars)}</span> before commission. {allPlan.left ? <>Stays open: {allPlan.left.lots.toFixed(2)} lots {allPlan.left.side.toUpperCase()} ({allPlan.left.trades.map(t => `#${t.id}`).join(', ')}).</> : `No ${allPlan.symbol} trades stay open.`}</p>
        <button type="button" data-testid="close-by-all-editor-button" disabled={engine.busy || closed} onClick={() => void doCloseByAll()} className="rounded-md border border-primary/60 px-3 py-1.5 font-semibold text-foreground hover:bg-secondary disabled:opacity-50">Close all {allPlan.rounds.length} opposite pairs</button>
      </div>}
    </div>}
    {reverseOpen && <div data-testid="reverse-confirm" role="group" aria-label={`Reverse ${p.symbol} position ${p.id}`} className="space-y-2 rounded-md border border-primary/40 bg-background p-3 md:col-span-3">
      <p className="font-semibold text-foreground">Reverse this trade?</p>
      <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
        <li>Closes all {p.lots.toFixed(2)} lots {p.side.toUpperCase()} {p.symbol} at the {p.side === 'buy' ? 'bid' : 'ask'} (now <span className="font-mono text-foreground">{closing === undefined ? 'no price' : closing.toFixed(digits)}</span>){floating !== null && <>, result about <span className={floating < 0 ? 'text-red-500' : 'text-emerald-500'}>{money(floating)}</span> before commission</>}.</li>
        <li>Opens {p.lots.toFixed(2)} lots {newSide.toUpperCase()} {p.symbol} at that same price, in the same step.</li>
        <li>The new trade starts <strong className="text-foreground">without</strong> stop loss, take profit or trailing stop: set them right after.</li>
        <li>If the server cannot open the new trade (margin, rules, market), nothing is closed and you keep this position.</li>
      </ul>
      {reverseBlock && <p data-testid="reverse-blocked" role="note" className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-foreground">{reverseBlock}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" data-testid="reverse-confirm-button" disabled={engine.busy || closed || !!reverseBlock} onClick={() => void reverse()} className="rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">Confirm: close and open {newSide.toUpperCase()}</button>
        <button type="button" onClick={() => setReverseOpen(false)} className="rounded-md border px-3 py-1 hover:bg-secondary">Keep this trade</button>
      </div>
    </div>}
    <div className="space-y-1 md:col-span-3" aria-live="polite">
      {closed && hours && <p data-testid="editor-market-closed" role="note" className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-foreground">{closedSentence(p.symbol, hours, now)} You can prepare new levels now; saving and closing unlock when the market opens. Until then this position keeps its current stop loss, take profit, trailing stop, partial take profit and automatic break-even.</p>}
      <p className="text-muted-foreground">Current {p.side === 'buy' ? 'bid' : 'ask'} (closing price): <span className="font-mono">{closing === undefined ? 'no price' : closing.toFixed(digits)}</span> · entry <span className="font-mono">{p.entryPrice.toFixed(digits)}</span> · {p.lots.toFixed(2)} lots</p>
      {roomKnown && moreLoss !== null && moreLoss > 0 && <p data-testid="stop-vs-room" className={moreLoss > room ? 'text-red-500' : 'text-muted-foreground'}>From here the stop would cost up to {money(moreLoss)} more; room before the loss limit is {money(room)}.{moreLoss > room ? ' This stop is beyond the loss limit: the account would be stopped out first.' : ''}</p>}
      {errors.map(e => <p key={e} role="alert" className="text-red-500">{e}</p>)}
      {closeError && <p role="alert" className="text-red-500">{closeError}</p>}
    </div>
  </form>;
}


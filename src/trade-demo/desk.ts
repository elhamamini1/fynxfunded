import { appendJournal, journalFor } from "@/engine/journal";
import { newAccount, usdPerUnit } from "@/engine/core";
import type { OrderChange, PositionChange } from "@/engine/core";
import { EngineError, type AccountState, type EngineEvent, type InstrumentSpec, type OrderRequest, type Quote } from "@/engine/types";
import { LocalVenue, type AccountStore, type Snapshot } from "@/engine/venue";
import { loadBars, type FeedDeps } from "@/trade-chart/feeds";
import { FOREX_MARKETS, marketFromId } from "@/trade-chart/markets";
import { TF_SECONDS, type Market, type Timeframe } from "@/trade-chart/types";
import { catchUp, type MissedBars } from "./catchup";
import { cleanLearning, emptyLearning, type Learning } from "./learning";
import { DemoPrices } from "./prices";
import { demoMarket, demoRules, marketIdOf, quoteOf, specOf, symbolOf, type DemoMarket, type DemoPlan } from "./specs";
import { DemoConflict, isDeviceKey, profileCopy, readDevice, revisionOf, saveInterest, trimmed, writeDevice, type CloudCopy, type DemoSave, type PriceAlert } from "./storage";

/**
 * One trader's demo account: FYNX's own trading engine (LocalVenue) running in
 * the browser on public prices, saved to the device and the trader's profile.
 */
export const WATCH_DEFAULT = ["FX:EURUSD", "FX:GBPUSD", "FX:USDJPY", "HL:xyz:GOLD", "HL:xyz:XYZ100", "HL:xyz:SP500", "HL:BTC", "HL:ETH", "HL:SOL", "HL:xyz:NVDA", "HL:xyz:TSLA", "HL:xyz:AAPL"];
/** Free prices refresh every 5–25 seconds; older than this is not traded on. */
export const MAX_PRICE_AGE_MS = 90_000;

export interface DeskView { phase: "loading" | "setup" | "ready" | "unavailable" | "conflict"; save: DemoSave | null; snapshot: Snapshot | null; /** Sources that do not answer right now. */ failing: string[]; sync: "saved" | "saving" | "offline" | "unsaved"; version: number }

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().slice(0, 13)}`;

export class DemoDesk {
  readonly prices: DemoPrices;
  private save: DemoSave | null = null;
  private specs: Record<string, InstrumentSpec> = {};
  private demos = new Map<string, DemoMarket>();
  private venue: LocalVenue | null = null;
  private push: ((q: Quote) => void) | null = null;
  private listeners = new Set<() => void>();
  private open = new Map<string, Market>();
  private timer?: ReturnType<typeof setInterval>; private cloudTimer?: ReturnType<typeof setTimeout>;
  private unlisten?: () => void;
  private writing?: string;
  private localOK = true;
  private busy = false; private closed = false; private catching = false;
  /** Bars missed while away could not load yet: keep the old "checked until" time and try again. */
  private owed = false; private retryAt = 0;
  private eventListeners = new Set<(e: EngineEvent[], away: boolean) => void>();
  view: DeskView = { phase: "loading", save: null, snapshot: null, failing: [], sync: "saving", version: 0 };

  constructor(readonly uid: string, private deps: FeedDeps & { cloud?: CloudCopy; interest?: typeof saveInterest; now?: () => number } = {}) {
    this.prices = new DemoPrices(() => this.markets(), () => this.onPrices(), deps);
  }
  private now = () => (this.deps.now ?? Date.now)();
  private get cloud() { return this.deps.cloud ?? profileCopy; }

  async start(first?: DemoPlan) {
    const local = readDevice(this.uid);
    let remote: DemoSave | null = null, online = true, timer: ReturnType<typeof setTimeout> | undefined;
    try {
      remote = await Promise.race([this.cloud.read(this.uid), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error("Timeout")), 8000);
      })]);
    } catch { online = false; } finally { clearTimeout(timer); }
    if (this.closed) return;
    if (!online && !local) { this.show({ phase: "unavailable" }); return; }
    // Old clients had only a timestamp. Keep a newer legacy device copy, or resume
    // an unsent edit only if the profile is still on the revision that it edited.
    if (local && online && local.pendingFrom && local.pendingFrom !== revisionOf(remote) && revisionOf(local) !== revisionOf(remote)) {
      this.save = local; this.conflict(); return;
    }
    if (local && (!online || !remote || local.pendingFrom === revisionOf(remote) || (!local.revision && !remote.revision && local.updatedAt > remote.updatedAt))) {
      this.save = local;
      if (online && revisionOf(local) !== revisionOf(remote)) {
        this.save = { ...local, pendingFrom: revisionOf(remote), revision: local.revision || crypto.randomUUID() };
        this.syncSoon();
      }
    } else {
      this.save = remote;
      if (remote) this.localOK = writeDevice(this.uid, remote);
    }
    this.show({ sync: !online ? "offline" : this.save?.pendingFrom ? "saving" : "saved" });
    this.build(); this.prices.start();
    this.unlisten = this.cloud.listen?.(this.uid, this.receive, () => this.failed());
    if (typeof window !== "undefined") {
      window.addEventListener("storage", this.other); document.addEventListener("visibilitychange", this.seen);
      window.addEventListener("online", this.flush); window.addEventListener("pagehide", this.flush);
    }
    this.timer = setInterval(() => void this.step(), 2000);
    if (this.save) await this.returnTo();
    else if (first) await this.begin(first);
    else this.show({ phase: "setup" });
  }
  stop() {
    this.closed = true; clearInterval(this.timer); this.unlisten?.(); this.prices.stop(); this.flush();
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", this.other); document.removeEventListener("visibilitychange", this.seen);
      window.removeEventListener("online", this.flush); window.removeEventListener("pagehide", this.flush);
    }
  }
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  onEvents(l: (e: EngineEvent[], away: boolean) => void) { this.eventListeners.add(l); return () => { this.eventListeners.delete(l); }; }
  private show(v: Partial<DeskView>) { this.view = { ...this.view, save: this.save, failing: [...this.prices.failing], ...v, version: this.view.version + 1 }; this.listeners.forEach(l => l()); }

  /* ---------------------------------------------------------------- account */

  /** Opens a new demo account; an existing one is replaced. */
  async begin(plan: DemoPlan) {
    const now = this.now(), watch = this.save?.watch.length ? this.save.watch : WATCH_DEFAULT;
    this.save = { openedAt: now, pendingFrom: this.save?.pendingFrom ?? revisionOf(this.save), v: 1, plan, state: newAccount(`demo_${now.toString(36)}`, demoRules(plan), now), markets: {}, watch, ...(this.save?.learn ? { learn: this.save.learn } : {}), updatedAt: now, checkedAt: now };
    this.build(); this.keep(this.save.state); this.show({ phase: "ready", snapshot: null }); await this.prices.refresh(); await this.step();
  }

  private build() {
    this.specs = {}; this.demos.clear(); this.venue = null; this.push = null;
    if (!this.save) return;
    for (const d of Object.values(this.save.markets)) this.add(d);
    const account = this.save.state.accountId;
    const store: AccountStore = {
      load: async () => this.save?.state ?? null,
      save: async (state, expected) => { if (!this.save || this.closed || this.view.phase === "conflict" || account !== this.save.state.accountId || (this.save.state.sequence !== expected && expected !== -1)) throw new EngineError("conflict", "The account changed in another window. Try again."); this.keep(state); },
    };
    this.venue = new LocalVenue(this.specs, store, async () => demoRules(this.save!.plan), { maxQuoteAgeMs: MAX_PRICE_AGE_MS }, this.now, newId);
    // Markets join while the page is open, so quotes go straight into the venue's book.
    this.push = q => { this.venue!.quotes[q.symbol] = q; };
    this.venue.onEvents((_id, events) => this.eventListeners.forEach(l => l(events, false)));
    this.feed();
  }
  private keep(state: AccountState) {
    if (this.save) this.change(trimmed({ ...this.save, state }));
  }
  private change(next: DemoSave) {
    if (this.closed || this.view.phase === "conflict") return;
    this.save = { ...next, revision: crypto.randomUUID(), pendingFrom: next.pendingFrom ?? revisionOf(this.save), updatedAt: this.now() };
    this.localOK = writeDevice(this.uid, this.save);
    this.show({ sync: "saving" });
    this.syncSoon();
  }
  private syncSoon() {
    if (this.cloudTimer === undefined) this.cloudTimer = setTimeout(this.flush, 750);
  }
  private failed() {
    if (!this.closed) this.show({ sync: this.localOK ? "offline" : "unsaved" });
  }
  private conflict() {
    clearTimeout(this.cloudTimer);
    this.show({ phase: "conflict", sync: this.localOK ? "offline" : "unsaved" });
  }
  /** Never resolve two conflicting trades by picking the device with the faster clock. */
  private flush = () => {
    clearTimeout(this.cloudTimer); this.cloudTimer = undefined;
    if (!this.save?.pendingFrom || this.writing || this.view.phase === "conflict") return;
    const { pendingFrom, ...payload } = this.save;
    const sent = this.writing = revisionOf(payload);
    this.cloud.write(this.uid, payload, pendingFrom).then(() => {
      this.writing = undefined;
      if (!this.save || this.view.phase === "conflict" || this.save.pendingFrom !== pendingFrom) return;
      const more = revisionOf(this.save) !== sent;
      this.save = { ...this.save, pendingFrom: more ? sent : undefined };
      // Another tab may already have a newer local edit while this transaction was running.
      if (revisionOf(readDevice(this.uid)) === revisionOf(this.save)) this.localOK = writeDevice(this.uid, this.save);
      if (more) this.flush();
      else if (!this.closed) this.show({ sync: "saved" });
    }, err => {
      this.writing = undefined;
      if (err instanceof DemoConflict) this.conflict();
      else this.failed();
    });
  };
  retrySync() { if (this.save?.pendingFrom) { this.show({ sync: "saving" }); this.flush(); } }
  private receive = (next: DemoSave) => {
    if (this.closed || this.view.phase === "conflict") return;
    const incoming = revisionOf(next);
    if (this.writing === incoming || this.save?.pendingFrom === incoming) return;
    if (this.save?.pendingFrom && incoming !== revisionOf(this.save)) { this.conflict(); return; }
    if (incoming === revisionOf(this.save) && !this.save?.pendingFrom) {
      if (this.view.sync !== "saved") this.show({ sync: "saved" });
      return;
    }
    this.save = next; this.build();
    this.localOK = writeDevice(this.uid, next);
    this.show({ sync: "saved", phase: "ready", snapshot: null });
    void this.step();
  };
  /** Other tabs publish their changes here only after the server accepts the revision. */
  private other = (e: StorageEvent) => {
    if (!isDeviceKey(this.uid, e.key)) return;
    const next = readDevice(this.uid);
    if (next && !next.pendingFrom && next.updatedAt >= (this.save?.updatedAt ?? 0)) this.receive(next);
  };
  private seen = () => { if (document.visibilityState === "visible") void this.returnTo(); else { this.mark(); this.flush(); } };
  /** Remembers until when prices were checked. */
  private mark() { if (this.save && this.view.phase === "ready" && !this.catching && !this.owed) { this.save = { ...this.save, checkedAt: this.now() }; writeDevice(this.uid, this.save); } }

  /* ---------------------------------------------------------------- markets and prices */

  private add(d: DemoMarket) { const symbol = symbolOf(d.market); if (!this.specs[symbol]) { this.specs[symbol] = specOf(d); this.demos.set(symbol, d); } }
  /** Every market whose price is needed: watched, open on screen, and in a trade or order. */
  markets(): Market[] {
    const map = new Map<string, Market>(this.open);
    for (const id of this.save?.watch ?? WATCH_DEFAULT) { const m = marketFromId(id); if (m && !map.has(id)) map.set(id, m); }
    for (const a of this.save?.alerts ?? []) { const m = marketFromId(a.marketId); if (m) map.set(m.id, m); }
    for (const p of [...(this.save?.state.positions ?? []), ...(this.save?.state.orders ?? [])]) { const d = this.save!.markets[p.symbol]; if (d) map.set(d.market.id, d.market); }
    return [...map.values()];
  }
  /** The market on the chart or in the order ticket. */
  focus(m: Market) { this.open = new Map([[m.id, m]]); if (!this.prices.book.has(m.id)) void this.prices.refresh(); else this.feed(); }
  toggleWatch(id: string) {
    if (!this.save) return;
    const watch = this.save.watch.includes(id) ? this.save.watch.filter(w => w !== id) : [id, ...this.save.watch].slice(0, 60);
    this.change({ ...this.save, watch }); void this.prices.refresh();
  }
  /** The contract and price of a market, or null until its first price arrives. */
  quote(m: Market): { demo: DemoMarket; spec: InstrumentSpec; quote: Quote } | null {
    const p = this.prices.book.get(m.id); if (!p || this.now() - p.time >= MAX_PRICE_AGE_MS) return null;
    const symbol = symbolOf(m), demo = this.demos.get(symbol) ?? demoMarket(m, p.price);
    return { demo, spec: this.specs[symbol] ?? specOf(demo), quote: quoteOf(demo, p.price, p.time) };
  }
  /** Dollars for one unit of a currency; null until its price arrives. */
  usd(currency: string): number | null { try { return usdPerUnit(this.venue?.quotes ?? {}, currency); } catch { return null; } }
  marketOf(symbol: string): Market | null { return this.demos.get(symbol)?.market ?? marketFromId(marketIdOf(symbol)); }
  digitsOf(symbol: string): number { return this.demos.get(symbol)?.digits ?? 2; }

  /* ---------------------------------------------------------------- price alerts */

  private alertListeners = new Set<(a: PriceAlert, m: Market) => void>();
  onAlert(l: (a: PriceAlert, m: Market) => void) { this.alertListeners.add(l); return () => { this.alertListeners.delete(l); }; }
  private setAlerts(alerts: PriceAlert[]) { if (!this.save) return; this.change({ ...this.save, alerts }); }
  addAlert(m: Market, price: number) {
    const now = this.prices.book.get(m.id)?.price, all = this.save?.alerts ?? [];
    if (!now) throw new EngineError("no_quote", `No price for ${m.symbol} right now. Try again in a moment.`);
    if (all.length >= 20) throw new EngineError("bad_alert", "You can have 20 price alerts. Remove one first.");
    if (price === now) throw new EngineError("bad_alert", "That is the price right now. Choose a higher or lower one.");
    this.setAlerts([...all, { id: newId("al"), marketId: m.id, price, above: price > now }]);
  }
  moveAlert(id: string, price: number) { const a = this.save?.alerts?.find(x => x.id === id), now = a && this.prices.book.get(a.marketId)?.price; if (!a || !now) return false; this.setAlerts(this.save!.alerts!.map(x => (x.id === id ? { ...x, price, above: price > now } : x))); return true; }
  removeAlert(id: string) { this.setAlerts((this.save?.alerts ?? []).filter(a => a.id !== id)); }
  private ring() {
    const hit = (this.save?.alerts ?? []).filter(a => { const p = this.prices.book.get(a.marketId); return !!p && this.now() - p.time < MAX_PRICE_AGE_MS && (a.above ? p.price >= a.price : p.price <= a.price); });
    if (!hit.length) return;
    this.setAlerts(this.save!.alerts!.filter(a => !hit.includes(a)));
    for (const a of hit) { const m = marketFromId(a.marketId); if (m) this.alertListeners.forEach(l => l(a, m)); }
  }
  /** Lessons done, practice rounds and trade notes, saved with the demo. */
  setLearning(change: (l: Learning) => Learning) { if (this.save) this.change({ ...this.save, learn: cleanLearning(change(this.save.learn ?? emptyLearning())) }); }
  /** The trader wants an email when real challenges open. */
  tellMeWhenOpen() { return (this.deps.interest ?? saveInterest)(this.uid, this.save?.plan.size ?? 0, this.now()); }

  private onPrices() { this.feed(); this.ring(); this.show({}); void this.step(); }
  private feed() {
    if (!this.push) return;
    // All currency pairs are always in the book: profits in yen, pounds… are turned into dollars with them.
    for (const m of [...FOREX_MARKETS, ...this.markets()]) { const p = this.prices.book.get(m.id); if (!p) continue; const d = this.demos.get(symbolOf(m)) ?? demoMarket(m, p.price); this.push(quoteOf(d, p.price, p.time)); }
  }
  /** One engine step: fills, stops, targets, limits, figures. */
  private async step() {
    if (!this.venue || !this.save || this.busy || this.catching || this.closed || this.view.phase === "conflict") return;
    const now = this.now(), visible = typeof document === "undefined" || document.visibilityState === "visible";
    if (visible && now >= this.retryAt && (this.owed || now - this.save.checkedAt > 120_000)) { void this.returnTo(); return; }
    this.busy = true;
    try {
      const venue = this.venue, s = await venue.snapshot(this.save.state.accountId); if (this.closed || !this.save || this.venue !== venue || this.isConflicted()) return;
      // "Checked" only counts while prices really arrive for everything the account holds.
      const fresh = this.held(this.save).every(symbol => { const q = this.venue!.quotes[symbol]; return !!q && now - q.time < 45_000; });
      if (visible && fresh && !this.owed) this.save = { ...this.save, checkedAt: now };
      this.show({ phase: "ready", snapshot: s });
    }
    catch { /* a conflict with another tab or a missing price: the next step tries again */ }
    finally { this.busy = false; }
  }

  private isConflicted() { return this.view.phase === "conflict"; }
  /** Plays the bars missed while the page was closed or in the background. */
  private async returnTo() {
    const save = this.save; if (!save || this.catching || this.isConflicted()) return;
    const now = this.now(), gap = (now - save.checkedAt) / 1000, held = this.held(save);
    this.catching = true; let failed = false;
    try {
      await this.prices.refresh();
      if (gap > 75 && held.length && save.state.status === "active") {
        const tf: Timeframe = gap < 10 * 3600 ? "1m" : gap < 6 * 86_400 ? "15m" : "1H", sec = TF_SECONDS[tf], missed: MissedBars[] = [];
        const loads = await Promise.allSettled(held.map(async symbol => {
          const demo = save.markets[symbol]; if (!demo || !demo.market.timeframes.includes(tf)) return;
          const page = await loadBars(demo.market, tf, null, this.deps);
          // The bar in which the page closed was partly seen already: start with the next one.
          missed.push({ demo, bars: page.bars.filter(b => b.t * 1000 >= save.checkedAt && (b.t + sec) * 1000 <= now) });
        }));
        failed = loads.some(l => l.status === "rejected");
        if (failed || this.closed || this.save?.state !== save.state) return;
        const r = catchUp(save.state, { rules: demoRules(save.plan), specs: this.specs, quotes: this.venue?.quotes ?? {}, missed, seconds: sec, until: now, newId });
        if (r.state !== save.state) {
          const state = appendJournal(r.state, journalFor(r.events, save.state, r.state, now, s => this.digitsOf(s)));
          this.keep(state); this.eventListeners.forEach(l => l(r.events, true));
        }
      }
    } finally {
      this.catching = false; this.owed = failed; this.retryAt = failed ? this.now() + 30_000 : 0;
      if (!failed && !this.closed && this.save && !this.isConflicted()) { this.save = { ...this.save, checkedAt: now }; writeDevice(this.uid, this.save); }
      if (!this.closed && !this.isConflicted()) { this.show({ phase: "ready" }); await this.step(); }
    }
  }
  private held(s: DemoSave) { return [...new Set([...s.state.positions, ...s.state.orders].map(p => p.symbol))]; }

  /* ---------------------------------------------------------------- orders */

  private async run(job: (v: LocalVenue, id: string) => Promise<Snapshot>): Promise<Snapshot> {
    if (!this.venue || !this.save || this.catching || this.isConflicted()) throw new EngineError("not_ready", "The demo account is still loading. Try again in a moment.");
    try {
      const venue = this.venue, s = await job(venue, this.save.state.accountId);
      if (this.venue !== venue || this.isConflicted()) throw new EngineError("conflict", "This demo changed on another device. Review your positions before continuing.");
      this.show({ snapshot: s });
      return s;
    }
    catch (e) { throw e instanceof EngineError ? new EngineError(e.code, this.plain(e.message)) : e; }
  }
  /** Engine messages use internal names: show the trader's. */
  private plain(text: string) { let out = text; for (const [symbol, d] of this.demos) out = out.split(symbol).join(d.market.symbol); return out; }
  place(m: Market, order: Omit<OrderRequest, "symbol">) {
    if (m.closeOnly) return Promise.reject(new EngineError("no_quote", `${m.symbol} has one official price a day, so it is for charts only.`));
    const q = this.quote(m); if (!q || !this.save) return Promise.reject(new EngineError("no_quote", `No price for ${m.symbol} right now. Try again in a moment.`));
    const symbol = symbolOf(m); this.add(q.demo);
    if (!this.save.markets[symbol]) { const { price: _p, change: _c, volume: _v, ...market } = m; this.save = { ...this.save, markets: { ...this.save.markets, [symbol]: { ...q.demo, market } } }; }
    this.push?.(q.quote);
    return this.run((v, id) => v.place(id, { ...order, symbol, clientId: order.clientId ?? newId("c") }));
  }
  close(positionId: string, lots?: number) { return this.run((v, id) => v.close(id, positionId, lots)); }
  modify(positionId: string, change: PositionChange) { return this.run((v, id) => v.modify(id, positionId, change)); }
  modifyOrder(orderId: string, change: OrderChange) { return this.run((v, id) => v.modifyOrder(id, orderId, change)); }
  cancel(orderId: string) { return this.run((v, id) => v.cancel(id, orderId)); }
  reverse(positionId: string) { return this.run((v, id) => v.reverse(id, positionId, newId("c"))); }
}

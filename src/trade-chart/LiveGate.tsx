import { CandlestickChart } from "lucide-react";

/**
 * Asked once per device before the first price loads, because the public price
 * sources see the visitor's connection details (IP address) like any website.
 */
const KEY = "fynx-chart-live-prices";
export function readChartConsent(): boolean { try { return localStorage.getItem(KEY) === "yes"; } catch { return false; } }
export function saveChartConsent(on: boolean) { try { if (on) localStorage.setItem(KEY, "yes"); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ } }

export const PRICE_SOURCES = "Kraken, Hyperliquid, Coinbase, GeckoTerminal and the European Central Bank (through Frankfurter)";

export default function LiveGate({ onAllow }: { onAllow: () => void }) {
  return <div className="absolute inset-0 grid place-items-center p-6 text-center"><div className="max-w-md">
    <CandlestickChart size={36} className="mx-auto text-muted-foreground" aria-hidden="true" />
    <p className="mt-3 text-lg font-semibold">Turn on live prices</p>
    <p className="my-3 text-sm text-muted-foreground">The FYNX chart shows forex, stocks, indices, commodities, crypto and on-chain tokens. Prices load straight from {PRICE_SOURCES}, which receive your connection details. We remember your choice on this device.</p>
    <button type="button" className="rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground" onClick={onAllow}>Show live prices</button>
  </div></div>;
}

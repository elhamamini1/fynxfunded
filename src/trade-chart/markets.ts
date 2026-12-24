import { FOREX_PAIRS, pairLabel, pairName, type ForexPair } from "@/trade-access/instruments";
import { TIMEFRAMES, type Market, type MarketGroup, type Timeframe } from "./types";

/**
 * The market list of the FYNX chart. Forex pairs are fixed (the terminal's 45
 * pairs); stocks, indices, commodities and crypto come from the exchanges' own
 * live lists, and on-chain tokens are searched on demand (see feeds.ts).
 */

/** Pairs that trade actively enough on Kraken's spot currency market for minute bars. */
export const KRAKEN_FX = new Set(["EURUSD", "GBPUSD", "USDCHF", "USDCAD", "AUDUSD", "EURGBP", "EURCHF"]);
/** Currencies with a live minute price against the dollar: Kraken pairs, and Hyperliquid's dollar/yen contract. */
export const USD_LEGS: Record<string, { provider: "kraken" | "hyperliquid"; code: string; inverse: boolean }> = {
  EUR: { provider: "kraken", code: "EURUSD", inverse: false }, GBP: { provider: "kraken", code: "GBPUSD", inverse: false }, AUD: { provider: "kraken", code: "AUDUSD", inverse: false },
  CHF: { provider: "kraken", code: "USDCHF", inverse: true }, CAD: { provider: "kraken", code: "USDCAD", inverse: true }, JPY: { provider: "hyperliquid", code: "xyz:JPY", inverse: true },
};
/** Pairs worked out from two live dollar prices, e.g. GBP/JPY from GBP/USD and USD/JPY. */
export const isCross = (symbol: string) => !KRAKEN_FX.has(symbol) && [symbol.slice(0, 3), symbol.slice(3)].every(c => c === "USD" || !!USD_LEGS[c]);
const DAILY: readonly Timeframe[] = ["1D", "1W"];

export function forexMarket(p: ForexPair): Market {
  const spot = KRAKEN_FX.has(p.symbol), cross = isCross(p.symbol);
  if (cross) return {
    id: `FX:${p.symbol}`, provider: "cross", code: p.symbol, symbol: pairLabel(p), name: pairName(p), group: "Forex",
    kind: p.symbol === "USDJPY" ? "Yen contract on Hyperliquid" : `Calculated from ${[p.base, p.quote].filter(c => c !== "USD").map(c => (USD_LEGS[c].inverse ? `USD/${c}` : `${c}/USD`)).join(" and ")}`,
    digits: p.digits, timeframes: TIMEFRAMES, words: p.symbol,
  };
  return {
    id: `FX:${p.symbol}`, provider: spot ? "kraken" : "ecb", code: p.symbol, symbol: pairLabel(p), name: pairName(p), group: "Forex",
    kind: spot ? "Spot price on Kraken" : p.quote === "CNH" ? "Daily ECB rate (onshore yuan), today's price live" : "Daily ECB rate, today's price live",
    digits: p.digits, closeOnly: !spot, timeframes: spot ? TIMEFRAMES : DAILY, words: p.symbol,
  };
}
export const FOREX_MARKETS: readonly Market[] = FOREX_PAIRS.map(forexMarket);

/** Known contracts on Hyperliquid's stock and macro exchange. Anything else listed there is shown as a stock. */
const MACRO: Record<string, [string, string, MarketGroup, string?]> = {
  SP500: ["US500", "S&P 500", "Indices", "SPX SPY US500"], XYZ100: ["US100", "US Tech 100", "Indices", "NASDAQ NDX QQQ NAS100"],
  JP225: ["JP225", "Japan 225", "Indices", "NIKKEI"], KR200: ["KR200", "Korea 200", "Indices", "KOSPI"],
  GOLD: ["GOLD", "Gold", "Commodities", "XAU XAUUSD"], SILVER: ["SILVER", "Silver", "Commodities", "XAG XAGUSD"],
  PLATINUM: ["PLATINUM", "Platinum", "Commodities", "XPT"], PALLADIUM: ["PALLADIUM", "Palladium", "Commodities", "XPD"],
  COPPER: ["COPPER", "Copper", "Commodities", "HG"], CL: ["WTI", "WTI crude oil", "Commodities", "OIL USOIL CRUDE"],
  BRENTOIL: ["BRENT", "Brent crude oil", "Commodities", "OIL UKOIL"], BRENT: ["BRENT", "Brent crude oil", "Commodities", "OIL UKOIL"],
  NATGAS: ["NATGAS", "Natural gas", "Commodities", "GAS NG"], EUR: ["EUR perp", "Euro contract", "Forex", "EURUSD"], JPY: ["JPY perp", "Japanese yen contract", "Forex", "USDJPY"],
};
const STOCKS: Record<string, string> = {
  NVDA: "Nvidia", AAPL: "Apple", MSFT: "Microsoft", GOOGL: "Alphabet (Google)", AMZN: "Amazon", META: "Meta (Facebook)", TSLA: "Tesla", AMD: "AMD",
  PLTR: "Palantir", COIN: "Coinbase", MU: "Micron", ORCL: "Oracle", NFLX: "Netflix", INTC: "Intel", AVGO: "Broadcom", TSM: "TSMC", SNDK: "Sandisk",
  CRWV: "CoreWeave", MSTR: "Strategy", HOOD: "Robinhood", CRCL: "Circle", RIVN: "Rivian", LLY: "Eli Lilly", COST: "Costco", BABA: "Alibaba", GME: "GameStop",
};
const COINS: Record<string, string> = {
  BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", XRP: "XRP", DOGE: "Dogecoin", ADA: "Cardano", AVAX: "Avalanche", LINK: "Chainlink", LTC: "Litecoin",
  BNB: "BNB", SUI: "Sui", HYPE: "Hyperliquid", DOT: "Polkadot", BCH: "Bitcoin Cash", NEAR: "NEAR Protocol", UNI: "Uniswap", AAVE: "Aave", TRX: "TRON",
  SHIB: "Shiba Inu", PEPE: "Pepe", BONK: "Bonk", WIF: "dogwifhat", XLM: "Stellar", HBAR: "Hedera", ATOM: "Cosmos", APT: "Aptos", ARB: "Arbitrum",
  OP: "Optimism", FIL: "Filecoin", ICP: "Internet Computer", INJ: "Injective", TIA: "Celestia", SEI: "Sei", RENDER: "Render", TON: "Toncoin", ALGO: "Algorand",
  ETC: "Ethereum Classic", CRV: "Curve", MKR: "Maker", LDO: "Lido", JUP: "Jupiter", PENGU: "Pudgy Penguins", TRUMP: "Official Trump", FARTCOIN: "Fartcoin",
};
export const coinName = (c: string) => COINS[c] ?? c;

/** A contract from Hyperliquid's list. `code` is "BTC" for crypto and "xyz:NVDA" for stocks and macro. */
export function hyperliquidMarket(code: string, ctx?: { price?: number; prev?: number; volume?: number }): Market {
  const macro = code.startsWith("xyz:"), short = macro ? code.slice(4) : code;
  const known = macro ? MACRO[short] : undefined;
  const price = ctx?.price, prev = ctx?.prev;
  return {
    id: `HL:${code}`, provider: "hyperliquid", code, symbol: known?.[0] ?? (macro ? short : `${short} perp`),
    name: known?.[1] ?? (macro ? STOCKS[short] ?? short : `${coinName(short)} perpetual`), group: known?.[2] ?? (macro ? "Stocks" : "Crypto"),
    kind: "Perpetual contract on Hyperliquid, trades 24/7", timeframes: TIMEFRAMES, words: known?.[3] ?? short, volume: ctx?.volume,
    ...(price ? { price } : {}), ...(price && prev ? { change: (price / prev - 1) * 100 } : {}),
  };
}

export function coinbaseMarket(code: string, digits?: number): Market {
  const [base, quote] = code.split("-");
  return { id: `CB:${code}`, provider: "coinbase", code, symbol: `${base}/${quote}`, name: coinName(base), group: "Crypto", kind: "Spot price on Coinbase", timeframes: TIMEFRAMES, words: `${base}${quote}`, digits };
}

const NETWORKS: Record<string, string> = { solana: "Solana", eth: "Ethereum", base: "Base", bsc: "BNB Chain", arbitrum: "Arbitrum", polygon_pos: "Polygon", avax: "Avalanche", optimism: "Optimism", "sui-network": "Sui", ton: "TON", tron: "TRON" };
export function tokenMarket(network: string, address: string, pool: string, extra: Partial<Market> = {}): Market {
  const net = NETWORKS[network] ?? network;
  return { id: `DEX:${network}:${address}`, provider: "gecko", code: `${network}:${address}`, symbol: pool, name: `${net} pool`, group: "Tokens", kind: `On-chain price on ${net}`, timeframes: TIMEFRAMES, ...extra };
}

/** Shown before (or without) the live lists. */
export const STARTER_MARKETS: readonly Market[] = [
  ...["BTC-USD", "ETH-USD", "SOL-USD", "XRP-USD", "DOGE-USD", "ADA-USD", "AVAX-USD", "LINK-USD", "LTC-USD"].map(c => coinbaseMarket(c)),
  ...["NVDA", "AAPL", "TSLA", "MSFT", "AMZN", "META", "GOOGL"].map(c => hyperliquidMarket(`xyz:${c}`)),
  ...["SP500", "XYZ100", "GOLD", "SILVER", "CL"].map(c => hyperliquidMarket(`xyz:${c}`)),
];

/** On-chain pools are only known by address: keep the names the trader has seen, for saved ids and links. */
const NAMES = "fynx-chart-token-names";
export function rememberToken(m: Market) {
  if (m.group !== "Tokens") return;
  try { const all = JSON.parse(localStorage.getItem(NAMES) ?? "{}"); delete all[m.id]; const keep = Object.entries(all).slice(-39); localStorage.setItem(NAMES, JSON.stringify(Object.fromEntries([...keep, [m.id, m.symbol]]))); } catch { /* storage unavailable */ }
}
function tokenName(id: string): string | null {
  try { const n = JSON.parse(localStorage.getItem(NAMES) ?? "{}")?.[id]; return typeof n === "string" ? n.slice(0, 40) : null; } catch { return null; }
}

const SAFE_NET = /^[a-z0-9_-]{2,40}$/, SAFE_POOL = /^[A-Za-z0-9_:.-]{10,120}$/;
/** Opens a market from a link or saved id, without needing the live lists. Unknown or malformed ids give null. */
export function marketFromId(id: string | null | undefined): Market | null {
  if (!id) return null;
  if (id.startsWith("FX:")) return FOREX_MARKETS.find(m => m.id === id) ?? null;
  if (id.startsWith("CB:")) { const code = id.slice(3); return /^[A-Z0-9]{1,15}-(USD|USDC|EUR|GBP)$/.test(code) ? coinbaseMarket(code) : null; }
  if (id.startsWith("HL:")) { const code = id.slice(3); return /^(xyz:)?[A-Za-z0-9]{1,20}$/.test(code) ? hyperliquidMarket(code) : null; }
  if (id.startsWith("DEX:")) {
    const rest = id.slice(4), cut = rest.indexOf(":"), net = rest.slice(0, cut), pool = rest.slice(cut + 1);
    return cut > 0 && SAFE_NET.test(net) && SAFE_POOL.test(pool) ? tokenMarket(net, pool, tokenName(id) ?? `${pool.slice(0, 6)}…`) : null;
  }
  return null;
}

/** Search by symbol, name or common nickname; best matches first, then the most traded. */
export function searchMarkets(list: readonly Market[], query: string, group: MarketGroup | "All" = "All"): Market[] {
  const q = query.trim().toLowerCase().replace(/[\s/-]+/g, "");
  const rows = group === "All" ? list : list.filter(m => m.group === group);
  if (!q) return [...rows];
  const clean = (s: string) => s.toLowerCase().replace(/[\s/-]+/g, "");
  const rank = (m: Market) => {
    const s = clean(m.symbol), n = clean(m.name), w = (m.words ?? "").toLowerCase().split(" ");
    if (s === q || w.includes(q)) return 0;
    if (s.startsWith(q)) return 1;
    if (n.startsWith(q)) return 2;
    if (s.includes(q) || n.includes(q) || w.some(x => x.includes(q))) return 3;
    return 9;
  };
  return rows.map(m => ({ m, r: rank(m) })).filter(x => x.r < 9).sort((a, b) => a.r - b.r || (b.m.volume ?? 0) - (a.m.volume ?? 0)).map(x => x.m);
}

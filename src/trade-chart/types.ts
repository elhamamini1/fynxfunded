/** Shared types for the FYNX chart (src/trade-chart). Display only: nothing here prices or sends an order. */

/** One bar. `t` is the bar's opening time in seconds (UTC). */
export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }

export type Timeframe = "1m" | "5m" | "15m" | "30m" | "1H" | "4H" | "1D" | "1W";

export const TIMEFRAMES: readonly Timeframe[] = ["1m", "5m", "15m", "30m", "1H", "4H", "1D", "1W"];

export const TF_SECONDS: Record<Timeframe, number> = {
  "1m": 60, "5m": 300, "15m": 900, "30m": 1800, "1H": 3600, "4H": 14_400, "1D": 86_400, "1W": 604_800,
};

export type MarketGroup = "Forex" | "Stocks" | "Indices" | "Commodities" | "Crypto" | "Tokens";

export const MARKET_GROUPS: readonly MarketGroup[] = ["Forex", "Stocks", "Indices", "Commodities", "Crypto", "Tokens"];

/** Where a market's bars come from. */
export type Provider = "kraken" | "cross" | "ecb" | "hyperliquid" | "gecko";

export interface Market {
  /** Stable id used in links and saved drawings, e.g. "HL:xyz:NVDA", "HL:BTC", "FX:EURUSD". */
  id: string;
  provider: Provider;
  /** The provider's own name for the market. */
  code: string;
  /** Short name shown to the trader, e.g. "NVDA" or "EUR/USD". */
  symbol: string;
  name: string;
  group: MarketGroup;
  /** Plain words about what the price is ("Perpetual contract", "Spot"…). */
  kind: string;
  /** Fixed number of decimals; worked out from the price when missing. */
  digits?: number;
  /** Only one price per day exists (reference rates): drawn as a line, no bars are invented. */
  closeOnly?: boolean;
  timeframes: readonly Timeframe[];
  price?: number;
  /** Change over 24 hours in percent. */
  change?: number;
  /** Extra search words. */
  words?: string;
  /** Traded value over 24 hours in dollars, used only to order lists. */
  volume?: number;
}

/** Horizontal level drawn from the trader's own account (entry, stop, target, waiting order). */
export interface PriceLine { id: string; price: number; label: string; tone: "entry" | "stop" | "target" | "order"; /** The trader may drag it to a new price. */ drag?: boolean }

export type ChartType = "candles" | "hollow" | "bars" | "line" | "step" | "area" | "baseline" | "columns" | "heikin";
export const CHART_TYPES: readonly { id: ChartType; label: string }[] = [
  { id: "candles", label: "Candles" }, { id: "hollow", label: "Hollow candles" }, { id: "bars", label: "Bars" },
  { id: "heikin", label: "Heikin Ashi" }, { id: "line", label: "Line" }, { id: "step", label: "Step line" }, { id: "area", label: "Area" },
  { id: "baseline", label: "Baseline" }, { id: "columns", label: "Columns" },
];

export type ToolId =
  | "trend" | "ray" | "extended" | "arrow" | "hline" | "vline" | "channel" | "rect" | "fib"
  | "long" | "short" | "measure" | "brush" | "text";

export interface Anchor { t: number; p: number }

export interface Drawing {
  id: string;
  tool: ToolId;
  points: Anchor[];
  color: string;
  width: number;
  text?: string;
  locked?: boolean;
}

export type IndicatorKind = "sma" | "ema" | "wma" | "hma" | "bb" | "keltner" | "donchian" | "vwap" | "supertrend" | "ichimoku" | "psar" | "prevday" | "pivots" | "sessions" | "profile"
  | "volume" | "rsi" | "macd" | "stoch" | "atr" | "adx" | "cci" | "willr" | "obv" | "mfi" | "roc";

/** Where a trade was opened or closed, drawn as a small arrow on its bar. */
export interface TradeMark { id: string; /** Seconds. */ t: number; price: number; side: "buy" | "sell"; text?: string }

export interface IndicatorConfig { id: string; kind: IndicatorKind; params: number[]; color: string }

import { TOOLS } from "@/trade-chart/drawings";
import { INDICATORS } from "@/trade-chart/indicators";
import { PALETTES } from "@/trade-chart/palettes";
import { CHART_TYPES, TIMEFRAMES } from "@/trade-chart/types";

/** Counted from the terminal itself, so the page never promises more than it has. */
export const DRAWN = `Charts with ${CHART_TYPES.length} styles, ${TIMEFRAMES.length} timeframes, ${INDICATORS.length} indicators, ${TOOLS.length} drawing tools and ${PALETTES.length} color themes. Market, limit and stop orders with trailing stops. A live order book for stocks, indices, commodities and crypto. Bar replay, a trade journal with a calendar, short lessons, and rounds on real past charts.`;

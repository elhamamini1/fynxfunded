import { cleanIndicators, indicatorSpec } from "./indicators";
import { cleanLook, defaultLook, type ChartLook } from "./palettes";
import { CHART_TYPES, TIMEFRAMES, type ChartType, type IndicatorConfig, type Timeframe } from "./types";

/** Chart settings remembered on this device. Broken or old values fall back to the defaults one by one. */
export interface ChartPrefs {
  type: ChartType; timeframe: Timeframe; indicators: IndicatorConfig[]; zone: "local" | "utc"; log: boolean; magnet: boolean; stay: boolean;
  /** Ids of the markets opened last, newest first. */
  recent: string[];
  color: string; width: number;
  /** Colors and lines of the chart. */
  look: ChartLook;
}
const KEY = "fynx-chart-prefs";
/** Charts beside the first one keep their own settings; colors are shared by all of them. */
const keyOf = (slot: number) => (slot ? `${KEY}-${slot}` : KEY);
const LOOK_EVENT = "fynx-chart-look";

export const defaultIndicators = (): IndicatorConfig[] => [
  { id: "volume", kind: "volume", params: [], color: indicatorSpec("volume").color },
  { id: "ema-21", kind: "ema", params: [21], color: "#5ab0ff" },
];
export const defaultPrefs = (): ChartPrefs => ({ type: "candles", timeframe: "15m", indicators: defaultIndicators(), zone: "local", log: false, magnet: false, stay: false, recent: [], color: "#5ab0ff", width: 2, look: defaultLook() });

export function readPrefs(slot = 0): ChartPrefs {
  const d = defaultPrefs();
  try {
    const v = JSON.parse(localStorage.getItem(keyOf(slot)) ?? "{}") ?? {};
    return {
      type: CHART_TYPES.some(t => t.id === v.type) ? v.type : d.type, timeframe: TIMEFRAMES.includes(v.timeframe) ? v.timeframe : d.timeframe,
      indicators: cleanIndicators(v.indicators) ?? d.indicators, zone: v.zone === "utc" ? "utc" : "local", log: v.log === true, magnet: v.magnet === true, stay: v.stay === true,
      recent: Array.isArray(v.recent) ? v.recent.filter((s: unknown): s is string => typeof s === "string").slice(0, 8) : [],
      color: typeof v.color === "string" && /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : d.color, width: [1, 2, 3, 4].includes(v.width) ? v.width : d.width,
      look: slot ? readLook() : cleanLook(v.look),
    };
  } catch { return d; }
}
export function savePrefs(p: ChartPrefs, slot = 0) { try { localStorage.setItem(keyOf(slot), JSON.stringify(p)); } catch { /* storage unavailable */ } }
export const readLook = (): ChartLook => readPrefs().look;
/** Saves the colors for every chart and panel on the page. */
export function saveLook(look: ChartLook) { savePrefs({ ...readPrefs(), look }); window.dispatchEvent(new CustomEvent(LOOK_EVENT, { detail: look })); }
export function onLook(f: (look: ChartLook) => void) { const h = (e: Event) => f((e as CustomEvent<ChartLook>).detail); window.addEventListener(LOOK_EVENT, h); return () => window.removeEventListener(LOOK_EVENT, h); }

/** The wanted timeframe, or the closest one this market has. */
export function usableTimeframe(wanted: Timeframe, offered: readonly Timeframe[]): Timeframe {
  if (offered.includes(wanted)) return wanted;
  const at = TIMEFRAMES.indexOf(wanted);
  return [...offered].sort((a, b) => Math.abs(TIMEFRAMES.indexOf(a) - at) - Math.abs(TIMEFRAMES.indexOf(b) - at))[0];
}

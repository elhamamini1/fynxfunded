import { useEffect } from "react";
import { pnlColors, type ChartLook } from "./palettes";
import { onLook, readLook } from "./prefs";

const NAMES = ["--trade-gain", "--trade-loss", "--trade-gain-ink", "--trade-loss-ink"] as const;
/** Gives Buy, Sell, profit and loss the colors of the chart theme, in the page and in its dialogs. */
export function useTradeColors(dark: boolean) {
  useEffect(() => {
    const root = document.documentElement.style;
    const paint = (look: ChartLook) => { const c = pnlColors(look, dark), v = [c.gain, c.loss, c.gainInk, c.lossInk]; NAMES.forEach((n, i) => root.setProperty(n, v[i])); };
    paint(readLook()); const off = onLook(paint);
    return () => { off(); NAMES.forEach(n => root.removeProperty(n)); };
  }, [dark]);
}

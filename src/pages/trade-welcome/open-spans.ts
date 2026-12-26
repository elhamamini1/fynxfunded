import type { TradingCentre } from "@/trade-access/sessions";
/** A centre's business hours as minutes on the visitor's clock. Hours that pass midnight become two spans. */
export function openSpans(centre: TradingCentre, localTime: string, visitorMinutes: number): [number, number][] {
  const [h, m] = localTime.split(":").map(Number), shift = visitorMinutes - (h * 60 + m), from = (((centre.openHour * 60 + shift) % 1440) + 1440) % 1440, to = from + (centre.closeHour - centre.openHour) * 60;
  return to <= 1440 ? [[from, to]] : [[0, to - 1440], [from, 1440]];
}

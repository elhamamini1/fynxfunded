import { brightness } from "./palettes";

/** Keep the existing hex preference format. The identifier selects a line pattern
 * and a foreground with enough contrast in each theme. Older custom colors are
 * mapped only for display, so loading a chart never rewrites a saved drawing. */
interface Pen { id: string; name: string; dash: number[]; light: string }
export const pens: Pen[] = [
  { id: "#ffffff", name: "Solid", dash: [], light: "#101010" },
  { id: "#c8c8c8", name: "Dashed", dash: [6, 3], light: "#505050" },
  { id: "#e0e0e0", name: "Dotted", dash: [2, 3], light: "#282828" },
  { id: "#acacac", name: "Long dash", dash: [11, 4], light: "#626262" },
  { id: "#f1f1f1", name: "Dash dot", dash: [8, 3, 2, 3], light: "#333333" },
  { id: "#bcbcbc", name: "Double dash", dash: [7, 3, 7, 6], light: "#595959" },
  { id: "#999999", name: "Soft solid", dash: [], light: "#707070" },
];
/** Older saved colors that are not pens any more keep a neutral line. */
const NEUTRAL = pens.length;
pens.push(
  { id: "#8fe8c2", name: "Mint", dash: [], light: "#0d7a54" },
  { id: "#5ab0ff", name: "Blue", dash: [], light: "#1463b8" },
  { id: "#ffd166", name: "Yellow", dash: [], light: "#8a5f00" },
  { id: "#ff9f40", name: "Orange", dash: [], light: "#b04c00" },
  { id: "#ff7a90", name: "Pink", dash: [], light: "#b3265f" },
  { id: "#c4a8ff", name: "Purple", dash: [], light: "#5b2fc4" },
  { id: "#4fd8e8", name: "Cyan", dash: [], light: "#0b6f7d" },
  { id: "#ff6b66", name: "Red", dash: [], light: "#c02622" },
);
export const COLOR_PENS = pens.slice(NEUTRAL).map(p => p.id);
export function penFor(key: string): Pen {
  const id = key.toLowerCase();
  return pens.find(p => p.id === id) ?? pens[(parseInt(id.slice(1), 16) || 0) % NEUTRAL];
}
export function ink(key: string, dark: boolean) {
  const pen = penFor(key);
  return dark ? pen.id : pen.light;
}
export const textOn = (color: string) => brightness(color) >= 0.179 ? "#000000" : "#ffffff";
export const orderPattern = {
  entry: [], stop: [3, 3], target: [10, 4], order: [8, 3, 2, 3],
};

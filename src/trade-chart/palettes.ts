/**
 * Colors of the FYNX chart. A palette sets the candles, the background and the
 * profit and loss colors of the whole terminal. "custom" starts from a palette
 * and lets the trader change each part. Pure data and maths: no drawing here.
 */
export interface ChartColors {
  bg: string; grid: string; axis: string; text: string; strong: string; cross: string; tag: string;
  up: string; down: string; upWick: string; downWick: string; upBorder: string; downBorder: string;
  /** Which candles are drawn as an outline. */
  hollow: "none" | "up" | "down";
}
export type GridLines = "both" | "horizontal" | "vertical" | "none";
export type PaletteId = "fynx" | "mono" | "teal" | "classic" | "oldschool" | "safe" | "navy" | "ice" | "sunset" | "violet" | "gold" | "paper";

type Pair = [up: string, down: string];
interface Palette {
  id: PaletteId; name: string; about: string; dark: Pair; light: Pair;
  /** Fixed backgrounds look the same in the dark and the light theme. */
  ground?: Partial<ChartColors>; hollow?: ChartColors["hollow"];
}

const DARK: Omit<ChartColors, "up" | "down" | "upWick" | "downWick" | "upBorder" | "downBorder" | "hollow"> = { bg: "#0a0a0a", grid: "#181818", axis: "#292929", text: "#9a9a9a", strong: "#f5f5f5", cross: "#707070", tag: "#3a3a3a" };
const LIGHT: typeof DARK = { bg: "#ffffff", grid: "#f0f0f0", axis: "#dedede", text: "#5f5f5f", strong: "#111111", cross: "#8c8c8c", tag: "#333333" };

export const PALETTES: readonly Palette[] = [
  { id: "fynx", name: "FYNX", about: "Mint and orange, like FYNX Data", dark: ["#8fe8c2", "#f2a679"], light: ["#0d7a54", "#c2571a"] },
  { id: "mono", name: "Black and white", about: "No color at all", dark: ["#ffffff", "#a0a0a0"], light: ["#5c5c5c", "#101010"] },
  { id: "teal", name: "Teal and red", about: "The look most charts use", dark: ["#2bb3a3", "#f05b57"], light: ["#0e8f80", "#d93a36"] },
  { id: "classic", name: "Green and red", about: "Bright and simple", dark: ["#2ecc71", "#ff5a5f"], light: ["#15803d", "#c81e1e"] },
  { id: "oldschool", name: "Trading desk", about: "Lime outlines on black", dark: ["#39ff6a", "#39ff6a"], light: ["#39ff6a", "#39ff6a"], hollow: "up", ground: { bg: "#000000", grid: "#14251a", axis: "#2c4634", text: "#8fb59b", strong: "#e8ffee", cross: "#5f8a6c", tag: "#1f3a28" } },
  { id: "safe", name: "Blue and orange", about: "Easy to tell apart when red and green look alike", dark: ["#5ab0ff", "#ff9f40"], light: ["#1463b8", "#b85600"] },
  { id: "navy", name: "Midnight", about: "Deep blue background", dark: ["#4ade9c", "#ff7a90"], light: ["#4ade9c", "#ff7a90"], ground: { bg: "#0a1020", grid: "#141d33", axis: "#24304d", text: "#93a1c0", strong: "#eef3ff", cross: "#6b7a9c", tag: "#2b385a" } },
  { id: "ice", name: "Ice", about: "Cool and quiet", dark: ["#b8ecff", "#4f86a6"], light: ["#3a8fb7", "#123f57"] },
  { id: "sunset", name: "Sunset", about: "Yellow and pink", dark: ["#ffd166", "#f4679d"], light: ["#9a6a00", "#b3265f"] },
  { id: "violet", name: "Violet", about: "Two shades of purple", dark: ["#d9ccff", "#8257e5"], light: ["#9a7bea", "#4a1fb0"] },
  { id: "gold", name: "Gold", about: "Warm metal on black", dark: ["#f5c84c", "#8f7434"], light: ["#a87a00", "#4f3a05"] },
  { id: "paper", name: "Paper", about: "Soft cream, easy on the eyes", dark: ["#2c7352", "#b0412e"], light: ["#2c7352", "#b0412e"], ground: { bg: "#f4efe3", grid: "#e8e1d0", axis: "#d2c9b3", text: "#6a6250", strong: "#2a261c", cross: "#8d846f", tag: "#4a4435" } },
];

/** Parts a trader can color by hand. */
export const CUSTOM_PARTS = [
  ["up", "Up body"], ["down", "Down body"], ["upBorder", "Up border"], ["downBorder", "Down border"], ["upWick", "Up wick"], ["downWick", "Down wick"],
  ["bg", "Background"], ["grid", "Grid lines"], ["cross", "Crosshair"],
] as const;
export type CustomPart = (typeof CUSTOM_PARTS)[number][0];

export interface ChartLook { palette: PaletteId; custom: Partial<Record<CustomPart, string>>; hollow: "palette" | "none" | "up" | "down"; grid: GridLines; lastLine: boolean; countdown: boolean; text: number; marks: boolean }
export const defaultLook = (): ChartLook => ({ palette: "fynx", custom: {}, hollow: "palette", grid: "both", lastLine: true, countdown: true, text: 11, marks: true });

const HEX = /^#[0-9a-f]{6}$/i;
export function cleanLook(raw: unknown): ChartLook {
  const d = defaultLook(), v = (raw && typeof raw === "object" ? raw : {}) as Partial<ChartLook>, custom: ChartLook["custom"] = {};
  for (const [part] of CUSTOM_PARTS) { const c = (v.custom as Record<string, unknown> | undefined)?.[part]; if (typeof c === "string" && HEX.test(c)) custom[part] = c.toLowerCase(); }
  return {
    palette: PALETTES.some(p => p.id === v.palette) ? v.palette! : d.palette, custom,
    hollow: ["palette", "none", "up", "down"].includes(v.hollow as string) ? v.hollow! : d.hollow,
    grid: ["both", "horizontal", "vertical", "none"].includes(v.grid as string) ? v.grid! : d.grid,
    lastLine: v.lastLine !== false, countdown: v.countdown !== false, marks: v.marks !== false,
    text: [10, 11, 12, 13, 14].includes(v.text as number) ? v.text! : d.text,
  };
}

/** How bright a #rrggbb color looks, from 0 (black) to 1 (white). */
export function brightness(hex: string): number {
  const c = (i: number) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * c(1) + 0.7152 * c(3) + 0.0722 * c(5);
}
export const contrast = (a: string, b: string) => { const x = brightness(a), y = brightness(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

export function colorsOf(look: ChartLook, dark: boolean): ChartColors {
  const p = PALETTES.find(x => x.id === look.palette) ?? PALETTES[0], [up, down] = dark ? p.dark : p.light, c = look.custom;
  // A background chosen by hand decides whether the text on it is light or dark.
  const ground = c.bg ? { ...(brightness(c.bg) < 0.2 ? DARK : LIGHT) } : { ...(dark ? DARK : LIGHT), ...p.ground };
  const u = c.up ?? up, d = c.down ?? down;
  // Without color, filled and outlined candles carry the direction.
  const own = p.hollow ?? (p.id === "mono" ? (dark ? "down" : "up") : "none");
  return {
    ...ground, ...(c.bg ? { bg: c.bg } : {}), ...(c.grid ? { grid: c.grid } : {}), ...(c.cross ? { cross: c.cross } : {}),
    up: u, down: d, upBorder: c.upBorder ?? u, downBorder: c.downBorder ?? d, upWick: c.upWick ?? u, downWick: c.downWick ?? d,
    hollow: look.hollow === "palette" ? own : look.hollow,
  };
}

/** Profit and loss colors for the panels around the chart, readable on their background. */
export function pnlColors(look: ChartLook, dark: boolean): { gain: string; loss: string; gainInk: string; lossInk: string } {
  const p = PALETTES.find(x => x.id === look.palette) ?? PALETTES[0], panel = dark ? "#0d0d0d" : "#fcfcfc", base = dark ? p.dark : p.light;
  const pick = (own: string | undefined, fallback: string, last: string) => [own, fallback, last].find(c => c && contrast(c, panel) >= 4.5) ?? last;
  const same = base[0] === base[1];
  const gain = pick(look.custom.up, base[0], dark ? "#8fe8c2" : "#0d7a54"), loss = pick(look.custom.down, same ? (dark ? "#f2a679" : "#b04c13") : base[1], dark ? "#f2a679" : "#b04c13");
  const ink = (c: string) => (contrast(c, "#000000") >= contrast(c, "#ffffff") ? "#000000" : "#ffffff");
  return { gain, loss, gainInk: ink(gain), lossInk: ink(loss) };
}

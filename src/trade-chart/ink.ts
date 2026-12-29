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
export function penFor(key: string): Pen {
  const id = key.toLowerCase();
  return pens.find(p => p.id === id) ?? pens[(parseInt(id.slice(1), 16) || 0) % pens.length];
}
export function ink(key: string, dark: boolean) {
  const pen = penFor(key);
  return dark ? pen.id : pen.light;
}
export const textOn = (gray: string) => parseInt(gray.slice(1, 3), 16) >= 118 ? "#000000" : "#ffffff";
export const orderPattern = {
  entry: [], stop: [3, 3], target: [10, 4], order: [8, 3, 2, 3],
};

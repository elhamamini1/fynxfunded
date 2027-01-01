import { useEffect, useState } from "react";
import { BOARD, mergeBoard, type BoardRow } from "./stage";

/** Real prices of the last 24 hours from the site's own price service, refreshed every minute. Empty until they arrive. */
export function useBoard(): { rows: BoardRow[]; time: number | null } {
  const [board, setBoard] = useState<{ rows: BoardRow[]; time: number | null }>({ rows: BOARD, time: null });
  useEffect(() => {
    let active = true;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/market?src=board").then(r => (r.ok ? r.json() : Promise.reject())).then((d: { time: number; markets: BoardRow[] }) => {
        if (!active || !Array.isArray(d?.markets)) return;
        const next = mergeBoard(d.markets); setBoard({ rows: next.rows, time: next.priced ? d.time : null });
      }).catch(() => { /* markets stay without prices */ });
    };
    read(); const t = window.setInterval(read, 60_000);
    return () => { active = false; window.clearInterval(t); };
  }, []);
  return board;
}

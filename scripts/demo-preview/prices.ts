// Local preview only: made-up prices in the shape of the real sources, so nothing leaves this computer.
const BASE: Record<string, number> = { BTC: 49505, ETH: 1610, SOL: 118, XRP: 1.9, DOGE: 0.12, "xyz:GOLD": 4123, "xyz:SILVER": 51, "xyz:SP500": 6450, "xyz:XYZ100": 23900, "xyz:NVDA": 181, "xyz:AAPL": 262, "xyz:TSLA": 402, "xyz:MSFT": 498, "xyz:CL": 61, "xyz:JPY": 162.5 };
const FX: Record<string, number> = { EURUSD: 1.1022, GBPUSD: 1.3124, USDCHF: 0.8812, USDCAD: 1.3874, AUDUSD: 0.6611, EURGBP: 0.8398, EURCHF: 0.9712 };
const SEC: Record<string, number> = { "1m": 60, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400, "1w": 604800 };
const hash = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
const noise = (k: string) => { let x = hash(k); x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
const wave = (coin: string, t: number) => { const p = hash(coin) % 1000, d = t / 86400; return Math.sin(d / 9 + p) * 0.05 + Math.sin(d * 1.3 + p) * 0.017 + Math.sin(d * 7.1 + p) * 0.006 + Math.sin(d * 31 + p) * 0.0025 + (noise(coin + Math.floor(t / 300)) - 0.5) * 0.0035; };
export const now = (coin: string, t = Date.now() / 1000) => (BASE[coin] ?? FX[coin]) * (1 + wave(coin, t) - wave(coin, Math.floor(Date.now() / 86400000) * 86400)) * (1 + Math.sin(t / 7) * 0.00012);
const bars = (coin: string, sec: number, from: number, to: number) => { const out = []; for (let t = Math.ceil(from / sec) * sec; t <= to; t += sec) { const o = now(coin, t), c = now(coin, Math.min(t + sec, Date.now() / 1000)), w = Math.abs(c - o) * 0.5 + o * 0.0006 * Math.sqrt(sec / 900) * (0.4 + noise(`w${coin}${t}`)); out.push({ t, o, c, h: Math.max(o, c) + w * noise(`h${t}`), l: Math.min(o, c) - w * noise(`l${t}`), v: 20 + 300 * noise(`v${coin}${t}`) ** 3 + Math.abs(c - o) / o * 40000 }); } return out; };
const reply = (d: unknown) => new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
const real = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input), at = Date.now() / 1000;
  if (url.includes("/api/market")) {
    const q = new URL(url, location.href).searchParams, src = q.get("src");
    if (src === "fx") return reply({ time: Date.now(), pairs: Object.fromEntries(Object.keys(FX).map(k => [k, [now(k) * 0.99995, now(k) * 1.00005]])), open: FX });
    if (src === "fx-bars") { const sec = Number(q.get("interval")) * 60; return reply({ result: { x: bars(q.get("pair")!, sec, at - 720 * sec, at).map(b => [b.t, b.o, b.h, b.l, b.c, 0, 0]) } }); }
    if (src === "board") return reply({ time: Date.now(), markets: [["HL:BTC", "BTC"], ["HL:ETH", "ETH"], ["HL:xyz:GOLD", "xyz:GOLD"], ["HL:xyz:SP500", "xyz:SP500"], ["HL:xyz:XYZ100", "xyz:XYZ100"], ["HL:xyz:NVDA", "xyz:NVDA"], ["HL:xyz:TSLA", "xyz:TSLA"], ["HL:xyz:CL", "xyz:CL"]].map(([id, c]) => { const line = bars(c, 1800, at - 86400, at).map(b => b.c); return { id, price: line.at(-1), change: (line.at(-1)! / line[0] - 1) * 100, line }; }) });
    return reply({ items: [1, 2, 3, 4].map(i => ({ id: String(i), title: `Example headline ${i} for the local preview`, source: "Example source", time: Date.now() - i * 3e6, url: "https://fynxnews.com/news" })) });
  }
  if (url.includes("hyperliquid")) {
    const b = JSON.parse(String(init?.body ?? "{}")), mine = Object.keys(BASE).filter(k => k.startsWith("xyz:") === (b.dex === "xyz"));
    if (b.type === "allMids") return reply(Object.fromEntries(mine.map(k => [k, String(now(k))])));
    if (b.type === "metaAndAssetCtxs") return reply([{ universe: mine.map(name => ({ name })) }, mine.map(k => ({ midPx: now(k), prevDayPx: now(k, at - 86400), dayNtlVlm: 1e6 * BASE[k] }))]);
    if (b.type === "candleSnapshot") return reply(bars(b.req.coin, SEC[b.req.interval], b.req.startTime / 1000, Math.min(at, b.req.endTime / 1000)).map(r => ({ ...r, t: r.t * 1000 })));
  }
  return real(input, init);
};
const Real = window.WebSocket;
class Line extends EventTarget {
  readyState = 1; onopen: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null; onclose: (() => void) | null = null; onerror = null; private timers: number[] = [];
  constructor() { super(); setTimeout(() => this.onopen?.(), 50); }
  private tell(d: unknown) { this.onmessage?.({ data: JSON.stringify(d) }); }
  send(text: string) {
    const m = JSON.parse(text), s = m.subscription; if (!s) return; const coin = s.coin as string;
    const run = () => {
      const t = Date.now(), p = now(coin), step = 10 ** (Math.floor(Math.log10(p)) - 4);
      if (s.type === "candle") this.tell({ channel: "candle", data: bars(coin, SEC[s.interval], t / 1000 - SEC[s.interval], t / 1000).slice(-1).map(b => ({ ...b, t: b.t * 1000, s: coin, i: s.interval })) });
      if (s.type === "l2Book") this.tell({ channel: "l2Book", data: { coin, time: t, levels: [-1, 1].map(d => Array.from({ length: 20 }, (_, i) => ({ px: ((Math.round(p / step) + d * (i + 1)) * step).toPrecision(6), sz: (0.3 + noise(`${coin}${i}${d}${Math.floor(t / 900)}`) * (1 + i) * 1.4).toFixed(3), n: 2 }))) } });
      if (s.type === "trades") this.tell({ channel: "trades", data: [{ coin, side: Math.random() < 0.56 ? "B" : "A", px: p.toPrecision(6), sz: (Math.random() ** 5 * 6 + 0.01).toFixed(3), time: t, tid: Math.random() }] });
    };
    run(); this.timers.push(window.setInterval(run, s.type === "candle" ? 1000 : 400));
  }
  close() { this.timers.forEach(clearInterval); this.readyState = 3; }
}
window.WebSocket = class extends Line { constructor(url: string | URL) { super(); if (String(url).includes("127.0.0.1") || String(url).includes("localhost")) return new Real(url, "vite-hmr") as never; } } as never;

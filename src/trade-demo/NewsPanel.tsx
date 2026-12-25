import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { TRADER_PAGES } from "@/lib/ecosystem";
import { cn } from "@/lib/utils";
import { loadNews, NEWS_TOPICS, type Headline, type NewsTopic } from "@/trade-chart/feeds";
import type { Market, MarketGroup } from "@/trade-chart/types";

const TOPIC: Record<MarketGroup, NewsTopic> = { Forex: "forex", Stocks: "stocks", Indices: "stocks", Commodities: "commodities", Crypto: "crypto", Tokens: "crypto" };
export const newsTopicOf = (m: Market): NewsTopic => TOPIC[m.group];
export function ago(time: number, now = Date.now()) { const m = Math.max(1, Math.round((now - time) / 60_000)); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; }

/** Headlines of a topic, now and every five minutes while shown. */
export function useNews(topic: NewsTopic, active = true) {
  const [got, setGot] = useState<{ topic: NewsTopic; items: Headline[]; failed: boolean } | null>(null);
  useEffect(() => {
    if (!active) return;
    let on = true;
    const run = () => { if (document.visibilityState !== "visible") return; loadNews(topic).then(items => { if (on) setGot({ topic, items, failed: !items.length }); }, () => { if (on) setGot(g => (g?.topic === topic && g.items.length ? g : { topic, items: [], failed: true })); }); };
    run(); const t = setInterval(run, 300_000); return () => { on = false; clearInterval(t); };
  }, [topic, active]);
  return got?.topic === topic ? got : null;
}

export default function NewsPanel({ market, active }: { market: Market; active: boolean }) {
  const own = newsTopicOf(market), [picked, setPicked] = useState<{ from: NewsTopic; topic: NewsTopic } | null>(null);
  // Follows the market on the chart until the trader chooses a topic.
  const topic = picked?.from === own ? picked.topic : own, news = useNews(topic, active);
  return <div>
    <div className="flex gap-1 overflow-x-auto border-b px-3 py-2 [scrollbar-width:none]" role="group" aria-label="News topic">{NEWS_TOPICS.map(([t, l]) => <button key={t} type="button" aria-pressed={topic === t} onClick={() => setPicked({ from: own, topic: t })} className={cn("shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium", topic === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary")}>{l}</button>)}</div>
    <nav aria-label="FYNX News" className="flex gap-4 overflow-x-auto border-b px-3 py-2.5 text-xs [scrollbar-width:none]">{TRADER_PAGES.map(([l, href]) => <a key={l} href={href} target="_blank" rel="noopener" className="inline-flex shrink-0 items-center gap-0.5 font-medium underline decoration-border underline-offset-4 hover:decoration-foreground">{l}<ArrowUpRight size={12} aria-hidden="true" /></a>)}</nav>
    {!news && <p role="status" className="p-6 text-center text-sm text-muted-foreground">Loading headlines</p>}
    {news?.failed && <p role="status" className="p-6 text-center text-sm text-muted-foreground">Headlines did not load. Read them on <a href="https://fynxnews.com/news" target="_blank" rel="noopener" className="text-foreground underline">FYNX News</a>.</p>}
    {!!news?.items.length && <><ul aria-label="Headlines">{news.items.map(i => <li key={i.id} className="border-b"><a href={i.url} target="_blank" rel="noopener" className="block px-3 py-3 hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none"><span className="block text-sm font-medium leading-snug">{i.title}</span><span className="mt-1 block text-xs text-muted-foreground">{i.source}, {ago(i.time)}</span></a></li>)}</ul><p className="px-3 py-3 text-[11px] text-muted-foreground">Headlines from FYNX News, refreshed every 5 minutes. Stories belong to their publishers.</p></>}
  </div>;
}

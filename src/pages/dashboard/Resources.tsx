import { platform } from "@/lib/ecosystem";
import { Apple, ArrowUpRight, BookOpen, Calculator, CalendarDays, FileText, Globe2, Handshake, Newspaper, NotebookPen, ShieldAlert } from "lucide-react";
const links=[
  ["FYNX News","News, journals, calculators and market resources.","https://fynxnews.com",Globe2],
  ["FYNX Finance World App","Check availability and get help for iPhone and iPad.",platform("app").href,Apple],
  ["FYNX Whitepaper","Read the FYNX product and ecosystem whitepaper.","https://www.fynxfinanceworld.com/assets/docs/FYNX-Whitepaper.pdf",FileText],
  ["Trading Tools","Position size, pip, margin, R:R and other calculators.","https://fynxnews.com/calculator",Calculator],
  ["Trader Journal","Plan, record and review trading decisions.","https://fynxnews.com/journal",NotebookPen],
  ["Economic Calendar","Monitor market-moving events and releases.","https://fynxnews.com/calendar",CalendarDays],
  ["Market News","Read the latest financial market coverage.","https://fynxnews.com/news",Newspaper],
  ["Learning Center","Explore market education and trading topics.","https://fynxnews.com/learn",BookOpen],
  ["FYNX Blog","Read product updates, market perspectives and FYNX articles.","https://blog.fynxnews.com",Newspaper],
  ["Product Roadmap","Follow the public roadmap for the growing FYNX ecosystem.","https://roadmap.fynxnews.com",Globe2],
  ["FYNX Trade","Charts and a free demo account for every market.","https://www.fynxfunded.com/trade",Globe2],
  ["FYNX Terminal","Ten market desks on one screen.","https://fynxnews.com/terminal",Globe2],
  ["FYNX Data","Catalog of financial datasets.","https://data.fynxfinanceworld.com/",Globe2],
  ["FYNX API","Risk, indicators and market hours for developers.","https://www.fynxfinanceworld.com/api/",FileText],
  ["FYNX Enterprise","Teams, permissions and API capacity.","https://www.fynxfinanceworld.com/enterprise/",Handshake],
  ["FYNX Funded","Return to the FYNX Funded challenge platform.","https://www.fynxfunded.com",Globe2],
  ["Partners","Review funded platforms, brokers and trading tools.","https://www.fynxfinanceworld.com/partners.html",Handshake],
  ["Risk Disclosure","Understand the risks of trading and leverage.","https://www.fynxfinanceworld.com/risk-disclosure.html",ShieldAlert],
  ["Affiliate Disclosure","Review partnership and compensation disclosures.","https://www.fynxfinanceworld.com/affiliate-disclosure.html",FileText],
];
export default function Resources(){return <div className="space-y-6 animate-fade-up"><div><p className="text-xs uppercase tracking-[.2em] text-muted-foreground">FYNX ecosystem</p><h1 className="mt-1 text-2xl font-bold">Resources & Mobile App</h1><p className="mt-1 text-sm text-muted-foreground">Open official FYNX tools, research, education and documentation.</p></div><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{links.map(([name,desc,url,Icon]:any)=><a key={name} href={url} target="_blank" rel="noreferrer" className="premium-card group block hover:border-foreground/25 hover:bg-secondary/20 transition-colors"><div className="flex items-start justify-between"><span className="rounded-lg bg-secondary p-2.5"><Icon size={19}/></span><ArrowUpRight size={17} className="text-muted-foreground transition-transform group-hover:-translate-y-1 group-hover:translate-x-1"/></div><h2 className="mt-5 font-semibold">{name}</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">{desc}</p></a>)}</div><p className="text-xs text-muted-foreground">External resources open in a new tab. Market information is educational and is not financial advice.</p></div>}

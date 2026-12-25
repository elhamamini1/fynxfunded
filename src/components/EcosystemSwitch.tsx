import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowUpRight, Grid3X3 } from "lucide-react";
import { ALL_PRODUCTS, ECOSYSTEM } from "@/lib/ecosystem";

/** The menu that connects every FYNX platform. */
export default function EcosystemSwitch({ align = "left" }: { align?: "left" | "right" }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), { pathname } = useLocation();
  const here = pathname.startsWith("/trade") ? "trade" : "funded";
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const row = "flex items-start justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none";
  return <div ref={ref} className="relative">
    <button ref={button} type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="FYNX Ecosystem" title="All FYNX platforms" className="grid h-9 w-9 place-items-center rounded-md border border-border transition-colors hover:bg-secondary"><Grid3X3 size={16} className="text-muted-foreground" aria-hidden="true" /></button>
    {open && <div className={`absolute top-full z-[60] mt-2 max-h-[75dvh] w-[min(19rem,calc(100vw-2rem))] overflow-y-auto rounded-md border border-border bg-popover text-popover-foreground shadow-xl ${align === "right" ? "right-0" : "left-0"}`}>
      {(["Trade", "Research", "Business"] as const).map(g => <section key={g} aria-label={g} className="border-b py-2"><h2 className="px-4 py-1 text-xs font-medium text-muted-foreground">{g}</h2><ul>{ECOSYSTEM.filter(p => p.group === g).map(p => {
        const body = <span className="min-w-0"><span className="block text-sm font-medium">{p.name}</span><span className="block text-xs text-muted-foreground">{p.id === here ? "You are here" : p.text}</span></span>;
        return <li key={p.id}>{p.href.startsWith("/") ? <Link to={p.href} aria-current={p.id === here ? "page" : undefined} onClick={() => setOpen(false)} className={row}>{body}</Link> : <a href={p.href} target="_blank" rel="noopener" onClick={() => setOpen(false)} className={row}>{body}<ArrowUpRight size={14} className="mt-1 shrink-0 text-muted-foreground" aria-hidden="true" /></a>}</li>;
      })}</ul></section>)}
      <a href={ALL_PRODUCTS} target="_blank" rel="noopener" onClick={() => setOpen(false)} className="block px-4 py-3 text-sm font-medium hover:bg-secondary">All products</a>
    </div>}
  </div>;
}

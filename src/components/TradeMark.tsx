import { Link } from "react-router-dom";
import { Activity } from "lucide-react";

/** The FYNX Trade wordmark: black and white, like FYNX Funded. */
export default function TradeMark({ name = "Trade" }: { name?: string }) {
  return <Link to="/trade" aria-label="FYNX Trade home" className="flex items-center gap-2 text-[17px] font-bold tracking-tight"><span className="grid h-8 w-8 place-items-center rounded-md bg-primary text-primary-foreground"><Activity size={16} strokeWidth={2.5} aria-hidden="true" /></span><span>FYNX<span className="ml-1 font-light text-muted-foreground">{name}</span></span></Link>;
}

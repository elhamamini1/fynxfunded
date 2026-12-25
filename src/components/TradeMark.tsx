import { Link } from "react-router-dom";

/** The FYNX Trade name, as plain text: no logo. */
export default function TradeMark({ name = "Trade" }: { name?: string }) {
  return <Link to="/trade" aria-label="FYNX Trade home" className="whitespace-nowrap text-lg font-bold tracking-tight">FYNX <span className="font-light text-muted-foreground">{name}</span></Link>;
}

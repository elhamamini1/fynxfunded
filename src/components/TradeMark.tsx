import { Link } from "react-router-dom";

export default function TradeMark() {
  return <Link to="/trade" aria-label="FYNXnews Trade home" className="whitespace-nowrap text-base font-extrabold tracking-tight sm:text-lg">FYNX<span className="font-medium">news</span> <span className="font-normal text-muted-foreground">Trade</span></Link>;
}

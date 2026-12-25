/**
 * Every FYNX platform, in one list. The menu, the footers and FYNX Trade read
 * it, so a new platform or address is changed here only. The same products are
 * listed on fynxnews.com/products (content/company-products.cjs in fynx-web).
 */
export interface FynxPlatform { id: string; name: string; text: string; /** A path is this website; an address is another FYNX site. */ href: string; group: "Trade" | "Research" | "Business" }

export const FYNX_NEWS = "https://fynxnews.com";
export const ECOSYSTEM: readonly FynxPlatform[] = [
  { id: "trade", name: "FYNX Trade", text: "Charts and free demo trading", href: "/trade", group: "Trade" },
  { id: "funded", name: "FYNX Funded", text: "Trading challenges and funded accounts", href: "/", group: "Trade" },
  { id: "journal", name: "FYNX Journal", text: "Record and review your trades", href: `${FYNX_NEWS}/journal`, group: "Trade" },
  { id: "app", name: "FYNX App", text: "FYNX on iPhone and iPad", href: "https://apps.apple.com/app/id6752357210", group: "Trade" },
  { id: "news", name: "FYNX News", text: "Market headlines, calendar and lessons", href: FYNX_NEWS, group: "Research" },
  { id: "terminal", name: "FYNX Terminal", text: "Ten market desks on one screen", href: `${FYNX_NEWS}/terminal`, group: "Research" },
  { id: "data", name: "FYNX Data", text: "Catalog of financial datasets", href: "https://data.fynxfinanceworld.com/", group: "Research" },
  { id: "api", name: "FYNX API", text: "Risk, indicators and market hours for developers", href: "https://www.fynxfinanceworld.com/api/", group: "Business" },
  { id: "enterprise", name: "FYNX Enterprise", text: "Teams, permissions and API capacity", href: "https://www.fynxfinanceworld.com/enterprise/", group: "Business" },
];
export const platform = (id: string) => ECOSYSTEM.find(p => p.id === id)!;
export const ALL_PRODUCTS = `${FYNX_NEWS}/products`;
/** Pages of FYNX News a trader needs next to the chart. */
export const TRADER_PAGES = [["Economic calendar", `${FYNX_NEWS}/calendar`], ["Newsroom", `${FYNX_NEWS}/news`], ["Journal", `${FYNX_NEWS}/journal`], ["Calculators", `${FYNX_NEWS}/calculator`], ["Learn", `${FYNX_NEWS}/learn`]] as const;

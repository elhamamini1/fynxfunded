/** Static previews and the client router must agree on the Trade name.
 * Account pages never put a symbol, an email or a return URL into metadata. */
export const tradePages = ['/trade', '/trade/demo', '/trade/charts'] as const;
export const tradeName = 'FYNXnews Trade';
export const tradeDescription = 'Practice stock contracts, crypto and forex with a free virtual portfolio on iPhone or computer.';

export function tradePage(pathname: string) {
  const path = pathname.replace(/\/$/, '');
  return tradePages.find(route => route === path);
}

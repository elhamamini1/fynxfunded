import { authDestinationFromSearch, isDemoDestination, loginPath } from './auth-destination';
import { marketFromId } from '../trade-chart/markets';

// The verification link may open in a fresh Safari tab. Rebuild the public
// demo route instead of passing through any other state from a nested URL.
function demoLogin(url: URL | undefined) {
  if (!url || !['https://www.fynxfunded.com', 'https://fynxfunded.com'].includes(url.origin)
    || url.username || url.password || url.pathname !== '/login') return null;
  const next = authDestinationFromSearch(url.search);
  if (!next || !isDemoDestination(next)) return null;
  const requested = new URL(next, url.origin).searchParams;
  const demo = new URL('/trade/demo', url.origin);
  const market = marketFromId(requested.get('m'));
  if (market) demo.searchParams.set('m', market.id);
  if (requested.get('panel') === 'portfolio') demo.searchParams.set('panel', 'portfolio');
  return url.origin + loginPath(demo.pathname + demo.search);
}

// Firebase uses one email callback for both products. Only forward codes to owned handlers.
export function emailActionRedirect(search: string): string | null {
  const params = new URLSearchParams(search);
  if (!params.get('oobCode')) return null;
  let continuation: URL | undefined;
  try { continuation = new URL(params.get('continueUrl') || ''); } catch { /* Old Funded links have no state. */ }
  let target: URL;
  if (['https://www.fynxfinanceworld.com', 'https://fynxfinanceworld.com'].includes(continuation?.origin ?? '')) {
    target = new URL('https://www.fynxfinanceworld.com/auth/action.html');
    target.searchParams.set('continueUrl', 'https://www.fynxfinanceworld.com/auth/login.html');
  } else if (['verifyEmail', 'recoverEmail', 'revertSecondFactorAddition', 'verifyAndChangeEmail'].includes(params.get('mode') || '')) {
    target = new URL('https://fynx-c7a28.firebaseapp.com/__/auth/action');
    const demo = params.get('mode') === 'verifyEmail' ? demoLogin(continuation) : null;
    target.searchParams.set('continueUrl', demo ?? 'https://fynxfunded.com/login');
  } else {
    return null;
  }
  for (const key of ['mode', 'oobCode', 'apiKey', 'lang']) {
    const value = params.get(key);
    if (value) target.searchParams.set(key, value);
  }
  return target.href;
}

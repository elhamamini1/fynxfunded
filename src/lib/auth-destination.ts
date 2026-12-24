// Never redirect to external URLs, auth loops or arbitrary user-supplied paths.
export function safeAuthDestination(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 1000 || /[\\\r\n]/.test(value)) return null;
  if (!/^\/(account|trade(?:\/(?:access|demo|charts))?|dashboard(?:\/[A-Za-z0-9_/-]+)?|checkout(?:\/success)?|order-status)(?:\?[^#]*)?$/.test(value)) return null;
  return value;
}
export const authDestinationFromSearch = (search: string) => safeAuthDestination(new URLSearchParams(search).get('next'));
/** Demo accounts are free: people who come for one see the short sign-up. */
export const isDemoDestination = (value: string | null) => !!value && /^\/trade\/demo(?:\?|$)/.test(value);
export const signupPath = (destination: string) => `/signup?next=${encodeURIComponent(safeAuthDestination(destination) || '/dashboard')}`;
export const loginPath = (destination: string) => `/login?next=${encodeURIComponent(safeAuthDestination(destination) || '/dashboard')}`;

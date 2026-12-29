import { expect, it } from 'vitest';
import { safeAuthDestination, loginPath, signupPath, authDestinationFromSearch } from '../lib/auth-destination';
it('retains account links across the login redirect', () => {
  const destination = '/trade/access?account=ft_example_p1';
  expect(authDestinationFromSearch(loginPath(destination).split('?')[1])).toBe(destination);
  expect(safeAuthDestination('/checkout/success?session_id=cs_1')).toBe('/checkout/success?session_id=cs_1');
});
it.each(['https://evil.example', '//evil.example', '/\\evil.example', '/login', '/signup', '/trade/../../login', '/trade\r\nLocation: evil', '/trade#token'])('rejects unsafe redirect %s', value => {
  expect(safeAuthDestination(value)).toBeNull();
});

it('keeps the iPhone deep link through signup and login, including encoded query values', () => {
  for (const redirect of [loginPath, signupPath]) {
    for (const suffix of ['', '?m=HL%3Axyz%3ANVDA&panel=portfolio', '?m=FX%3AEURUSD']) {
      const entry = new URL(redirect('/trade/demo/' + suffix), 'https://www.fynxfunded.com');
      expect(authDestinationFromSearch(entry.search)).toBe('/trade/demo' + suffix);
    }
  }
});
it.each(['/trade/demo//', '/trade/demo/../login', '/trade/demo/%2f', '/trade/demo/#token'])('rejects extra path or fragment %s', path => {
  expect(safeAuthDestination(path)).toBeNull();
});

/**
 * FYNX_TRADE_DEV_RULES=../web/backend/rules/firestore.rules npm run dev:trade
 * node scripts/trade-dev/demo-sync.cjs
 * With Vite on :5189 configured as in start.cjs, and ONLY demo-fynx-trade
 * emulators on :9099/:5009/:8089, run with Playwright installed. No user data
 * or account credentials leave loopback. Public market data is read-only.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { chromium, webkit } = require('playwright');

const url = 'http://127.0.0.1:5189/trade/demo';
const auth = 'http://127.0.0.1:9099';
const email = 'practice-' + randomUUID() + '@example.invalid', password = 'Demo!' + randomUUID();
const output = 'output/playwright';
fs.mkdirSync(output, { recursive: true });
const log = (...items) => console.log(...items);
const errors = [];
const browsers = [];

async function client(mobile) {
  const browser = await (mobile ? webkit.launch({ executablePath: process.env.WEBKIT_EXECUTABLE_PATH }) : chromium.launch());
  browsers.push(browser);
  const ctx = await browser.newContext(mobile ? {
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
  } : { viewport: { width: 1440, height: 925 } });
  // Only loopback emulators handle identities. Forward public market URLs
  // through a fresh cookie-less request without any account headers.
  await ctx.route('**/*', async route => {
    const req = route.request(), u = new URL(req.url());
    if (u.origin === 'http://127.0.0.1:5189' && u.pathname === '/api/market' && req.method() === 'GET') {
      try {
        const r = await fetch('https://www.fynxfunded.com/api/market' + u.search);
        return route.fulfill({ status: r.status, contentType: 'application/json', body: await r.text() });
      } catch { return route.abort(); }
    }
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === 'api.hyperliquid.xyz') return route.continue();
    return route.abort();
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(65000);
  p.on('pageerror', err => errors.push(err.message));
  p.on('console', msg => { if (msg.type() === 'error' && /permission.denied|uncaught|internal assertion/i.test(msg.text())) log(msg.text().slice(0, 170)); });
  return p;
}

const btn = (page, name) => page.getByRole('button', { name, exact: true });
const show = async (page, shot) => {
  const dims = await page.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
  assert.equal(dims[0], dims[1], shot + ' overflows');
  await page.screenshot({ path: output + '/' + shot + '.png', animations: 'disabled' });
};
const activate = async p => {
  await btn(p, 'Show live prices').click();
  await p.locator('[aria-label="Account summary"]').waitFor();
  await p.locator('[data-testid="chart-trade-bar"] button:enabled').filter({ hasText: 'Buy' }).waitFor();
  assert.equal(new URL(p.url()).searchParams.get('m'), 'HL:xyz:NVDA');
};
const portfolio = async p => {
  await btn(p, 'Portfolio').click();
  await p.getByRole('dialog', { name: 'Your portfolio' }).waitFor();
};
const fill = async p => {
  await p.getByLabel('Email', { exact: true }).fill(email);
  await p.getByLabel('Password', { exact: true }).fill(password);
};
const buy = async p => p.locator('[data-testid="chart-trade-bar"]').getByRole('button', { name: /^Buy/ }).click();
const count = async (p, n) => p.getByRole('heading', { name: 'Positions · ' + n }).waitFor();
const open = async p => p.goto(url + '?m=HL%3Axyz%3ANVDA');
async function run() {
  const check = await fetch(auth + '/emulator/v1/projects/demo-fynx-trade/oobCodes');
  assert.ok(check.ok, 'Start auth emulator before using this script');
  const desktop = await client(false);
  await open(desktop);
  await btn(desktop, 'Get my demo account').waitFor();
  await show(desktop, 'desktop-signup');
  await fill(desktop);
  await btn(desktop, 'Get my demo account').click();
  await btn(desktop, 'I confirmed it, open my demo').waitFor();
  const codes = await (await fetch(check.url)).json();
  const code = codes.oobCodes.find(row => row.email === email && row.requestType === 'VERIFY_EMAIL');
  assert.ok(code && code.oobCode);
  const verify = await fetch(auth + '/identitytoolkit.googleapis.com/v1/accounts:update?key=development-only', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ oobCode: code.oobCode }),
  });
  assert.ok(verify.ok);
  await btn(desktop, 'I confirmed it, open my demo').click();
  await activate(desktop);
  await desktop.locator('[aria-label="Account summary"]').getByText('$100,000.00', { exact: true }).first().waitFor();
  log('Verified account and $100K balance, selected NVDA retained.');
  await buy(desktop);
  await desktop.locator('[aria-label="Open trades"] li').first().waitFor();
  await show(desktop, 'desktop-trade');
  await portfolio(desktop);
  await count(desktop, 1);
  log('Desktop stock contract bought.');
  const phone = await client(true);
  await open(phone);
  await phone.getByRole('link', { name: 'Log in' }).first().click();
  await fill(phone);
  await btn(phone, 'Log In').click();
  await activate(phone);
  await portfolio(phone);
  await count(phone, 1);
  await show(phone, 'iphone-portfolio');
  log('WebKit iPhone viewport restored the desktop trade.');
  await btn(phone, 'BTC/USD').click();
  await phone.locator('[data-testid="chart-trade-bar"] button:enabled').filter({ hasText: 'Buy' }).waitFor();
  await buy(phone);
  await count(desktop, 2);
  log('Crypto contract bought on phone and received on desktop.');
  await portfolio(phone);
  await btn(phone, 'EUR/USD').click();
  await phone.locator('[data-testid="chart-trade-bar"] button:enabled').filter({ hasText: 'Buy' }).waitFor();
  await buy(phone);
  await count(desktop, 3);
  await phone.getByText(/^Bought .* EUR\/USD at/).waitFor({ state: 'hidden' });
  await show(phone, 'iphone-chart');
  await show(desktop, 'desktop-portfolio');
  log('Forex bought on phone and received on desktop.');
  await phone.getByRole('navigation', { name: 'Terminal sections' }).getByRole('button', { name: /Trades/ }).click();
  await btn(phone, 'Close NVDA').click();
  await count(desktop, 2);
  await desktop.getByRole('img', { name: /Balance changed by/ }).waitFor();
  await show(desktop, 'desktop-history');
  await phone.reload();
  await btn(phone, 'Portfolio').click();
  await count(phone, 2);
  await show(phone, 'iphone-history');
  await phone.getByRole('checkbox', { name: 'Compare US500 contract' }).check();
  await phone.getByText(/Dashed line|A complete series/).waitFor();
  await btn(phone, '1Y').click();
  assert.equal(await btn(phone, '1Y').getAttribute('aria-pressed'), 'true');
  await btn(phone.getByRole('dialog'), 'Forex').click();
  await phone.getByRole('dialog').getByRole('button', { name: /EUR.*USD.*Long/ }).waitFor();
  log('Time and market filters passed. Benchmark displayed or declined with an unavailable state.');
  assert.deepEqual(errors, []);
  log('Close propagated, history rendered, reload retained both positions. No script errors.');
}
run().catch(async e => {
  console.error(e.message, errors);
  for (const [i, browser] of browsers.entries()) {
    const page = browser.contexts()[0].pages()[0];
    console.error('Page', i, page.url(), (await page.locator('body').innerText()).slice(0, 450));
    await page.screenshot({ path: output + '/failed-' + i + '.png' });
  }
  process.exitCode = 1;
}).finally(async () => { for (const b of browsers) await b.close(); });

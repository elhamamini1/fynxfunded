import { afterEach, expect, it, vi } from 'vitest';
import { paymentsPaused } from '../src/stripe/paymentAvailability';

// Exercise the real production hold, independent of mocked provider lifecycle suites.
const fake = vi.hoisted(() => ({ create: vi.fn(), write: vi.fn() }));
vi.mock('firebase-functions/v2/https', () => ({
  onCall: (_: unknown, handler: unknown) => handler,
  onRequest: (_: unknown, handler: unknown) => handler,
  HttpsError: class extends Error { constructor(public code: string, message: string) { super(message); } },
}));
vi.mock('firebase-functions/params', () => ({
  defineSecret: () => ({ value: () => '' }), defineString: () => ({ value: () => '' }),
}));
vi.mock('firebase-admin', () => ({ firestore: () => ({
  runTransaction: fake.write,
  doc: () => ({ get: async () => ({ id: 'previous', data: () => ({ userId: 'user', status: 'paid' }) }) }),
}) }));
vi.mock('stripe', () => ({ default: fake.create }));
vi.mock('../src/nativeCustomer', () => ({ nativeCustomer: async () => 'user' }));
import { fundedMobileCheckout } from '../src/nativeCheckout';
import { createCheckoutSession } from '../src/stripe/createCheckoutSession';

afterEach(() => vi.unstubAllEnvs());

it.each([undefined, 'false', 'true'])('refuses repeated or stale create calls with approval %s', async approval => {
  vi.stubEnv('FYNX_FUNDED_PURCHASES_APPROVED', approval);
  expect(paymentsPaused()).toBe(true);
  const data = { action: 'create', size: '10k', phase: '2', acceptRules: true };
  for (let attempt=0;attempt<2;attempt++) {
    const res = { set: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() };
    await createCheckoutSession({ method: 'POST', headers: {}, body: data } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({code:'PAYMENTS_PAUSED'}));
    await expect(fundedMobileCheckout({ data } as never)).rejects.toMatchObject({code:'failed-precondition'});
  }
  await expect(fundedMobileCheckout({ data: { action:'status', orderId:'previous' } } as never))
    .resolves.toMatchObject({ status:'paid', orderId:'previous' });
  expect(fake.create).not.toHaveBeenCalled();
  expect(fake.write).not.toHaveBeenCalled();
});

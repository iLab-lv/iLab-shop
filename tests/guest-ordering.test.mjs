import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { loadServerModule, memoryFirestore } from './helpers/load-server-module.mjs';

const orderId = '00000000-0000-4000-8000-000000000001';
const tokenApi = await loadServerModule('../../lib/guestOrderAccess.mjs', {
  'server-only': {},
  'node:crypto': { createHmac, timingSafeEqual },
});

function withEnv(values, work) {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) process.env[key] = value;
  return Promise.resolve().then(work).finally(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test('guest order links keep their bearer token in the URL fragment and reject tampering or expiry', async () => {
  await withEnv({ GUEST_ORDER_LINK_SECRET: 'a'.repeat(64), SHOP_PUBLIC_ORIGIN: 'https://ilab.lv' }, () => {
    const expiresAt = Date.now() + 60_000;
    const url = new URL(tokenApi.buildGuestOrderLink(orderId, 2, expiresAt));
    assert.equal(url.origin, 'https://ilab.lv');
    assert.equal(url.pathname, '/shop/guest-order/access');
    assert.equal(url.search, '');
    const fragment = new URLSearchParams(url.hash.slice(1));
    const token = fragment.get('token');
    assert.ok(token);
    assert.equal(tokenApi.verifyGuestOrderLinkToken(token)?.orderId, orderId);
    assert.equal(tokenApi.verifyGuestOrderLinkToken(`${token.slice(0, -1)}x`), null);
    assert.equal(tokenApi.verifyGuestOrderLinkToken(tokenApi.createGuestOrderLinkToken(orderId, 2, Date.now() - 1)), null);
    assert.equal(tokenApi.verifyGuestOrderSessionToken(tokenApi.createGuestOrderSessionToken(orderId, 2).token, 'other-order'), null);
  });
});

test('guest order access is scoped to one order and matching-email reissue preserves existing sessions', async () => {
  await withEnv({ GUEST_ORDER_LINK_SECRET: 'b'.repeat(64), SHOP_PUBLIC_ORIGIN: 'https://ilab.lv' }, async () => {
    const now = Date.now();
    const store = memoryFirestore({
      [`shopOrders/${orderId}`]: { userId: null, customer: { email: 'Buyer@example.test' }, orderReference: '#2026-000001' },
      [`shopGuestOrderAccess/${orderId}`]: { orderId, version: 1, linkExpiresAt: now + 60_000 },
    });
    const service = await loadServerModule('../../lib/guestOrderAccess.js', {
      'server-only': {},
      './firebaseAdmin': { db: store.db },
      './guestOrderAccess.mjs': tokenApi,
    });

    const link = new URL(await service.getGuestOrderLink(orderId));
    const linkToken = new URLSearchParams(link.hash.slice(1)).get('token');
    const access = await service.redeemGuestOrderLink(linkToken);
    assert.equal((await service.getGuestOrderFromSession(orderId, access.token)).customer.email, 'Buyer@example.test');
    assert.equal(await service.getGuestOrderFromSession('other-order', access.token), null);
    assert.equal(await service.renewGuestOrderLink(orderId, 'wrong@example.test'), null);

    const renewed = await service.renewGuestOrderLink(orderId, ' buyer@example.test ');
    assert.equal(renewed.version, 1);
    assert.equal((await service.getGuestOrderFromSession(orderId, access.token)).id, orderId);
    assert.ok(await service.redeemGuestOrderLink(linkToken));
    assert.equal(await service.renewGuestOrderLink(orderId, 'buyer@example.test'), null);
  });
});

test('guest checkout route creates an anonymous order, sends confirmation and sets an order-scoped HTTP-only cookie', async () => {
  await withEnv({
    GUEST_ORDER_LINK_SECRET: 'c'.repeat(64), SHOP_PUBLIC_ORIGIN: 'https://ilab.lv',
    RESEND_API_KEY: 're_test', SHOP_ORDER_FROM_EMAIL: 'orders@ilab.lv', NODE_ENV: 'production',
  }, async () => {
    let orderArgs, confirmationCalls = 0, cookie;
    const route = await loadServerModule('../../app/api/orders/route.js', {
      '../../../lib/auth/sessionAuth': { getSessionUserProfile: async () => null },
      '../../../lib/auth/roles.mjs': { isActiveUser: () => false },
      '../../../lib/shopOrders': {
        createOrder: async (...args) => { orderArgs = args; return { id: orderId, userId: null, customer: { email: 'buyer@example.test' }, orderStatus: 'new' }; },
        serializeOrder: (order, id) => ({ ...order, id }),
      },
      '../../../lib/auth/userProfiles': { updateCustomerProfileDefaults: async () => {} },
      '../../../lib/orderSubmission.mjs': { createOrderWithProfileDefaults: async () => { throw new Error('unexpected account checkout'); } },
      '../../../lib/auth/requestOrigin.mjs': { isSameOriginRequest: () => true },
      'next/headers': { cookies: async () => ({ set: (...args) => { cookie = args; } }) },
      '../../../lib/guestOrderAccess': { createGuestOrderSession: async () => ({ token: 'signed-session' }) },
      '../../../lib/guestOrderAccess.mjs': {
        GUEST_ORDER_ACCESS_COOKIE: 'ilab_shop_guest_order',
        getGuestCheckoutRateLimitKeys: () => ['ip_' + '1'.repeat(64), 'email_' + '2'.repeat(64)],
        isGuestOrderAccessConfigured: () => true,
      },
      '../../../lib/orderConfirmationEmail': { sendOrderConfirmation: async () => { confirmationCalls++; return { sent: true, status: 'sent' }; } },
    });
    const request = new Request('https://ilab.lv/shop/api/orders', {
      method: 'POST', headers: { Origin: 'https://ilab.lv', 'Content-Type': 'application/json' },
      body: JSON.stringify({ guestCheckout: true, saveToProfile: true, customer: { email: 'buyer@example.test' }, requestId: orderId }),
    });
    const response = await route.POST(request);
    const result = await response.json();
    assert.equal(response.status, 201);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(result.emailStatus, 'sent');
    assert.equal(result.order.userId, null);
    assert.equal(confirmationCalls, 1);
    assert.equal(orderArgs[1], null);
    assert.equal(orderArgs[0].saveToProfile, false);
    assert.deepEqual(orderArgs[2].guestRateLimitKeys, ['ip_' + '1'.repeat(64), 'email_' + '2'.repeat(64)]);
    assert.equal(cookie[0], 'ilab_shop_guest_order');
    assert.equal(cookie[1], 'signed-session');
    assert.deepEqual(cookie[2], { httpOnly: true, secure: true, sameSite: 'lax', path: '/shop', maxAge: 30 * 24 * 60 * 60 });
  });
});

test('guest link exchange requires same origin and sets the scoped session cookie before redirecting', async () => {
  let cookie, redeemedToken;
  const route = await loadServerModule('../../app/api/guest-orders/access/route.js', {
    '../../../../lib/auth/requestOrigin.mjs': { isSameOriginRequest: (request) => request.headers.get('origin') === 'https://ilab.lv' },
    '../../../../lib/guestOrderAccess': { redeemGuestOrderLink: async (token) => { redeemedToken = token; return { orderId, token: 'guest-session' }; } },
    '../../../../lib/guestOrderAccess.mjs': { GUEST_ORDER_ACCESS_COOKIE: 'ilab_shop_guest_order' },
    'next/headers': { cookies: async () => ({ set: (...args) => { cookie = args; } }) },
  });
  const body = new FormData(); body.set('token', 'signed-link-token');
  const response = await route.POST(new Request('https://ilab.lv/shop/api/guest-orders/access', { method: 'POST', headers: { Origin: 'https://ilab.lv' }, body }));
  assert.equal(response.status, 303);
  assert.equal(new URL(response.headers.get('location')).pathname, `/shop/guest-order/${orderId}`);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(redeemedToken, 'signed-link-token');
  assert.equal(cookie[0], 'ilab_shop_guest_order');
  assert.equal(cookie[1], 'guest-session');
  assert.equal(cookie[2].httpOnly, true);
  assert.equal(cookie[2].sameSite, 'lax');
  assert.equal(cookie[2].path, '/shop');
});

test('guest access reissue response does not reveal whether the order email matched', async () => {
  let sent = 0;
  const route = await loadServerModule('../../app/api/guest-orders/request-access/route.js', {
    '../../../../lib/auth/requestOrigin.mjs': { isSameOriginRequest: () => true },
    '../../../../lib/guestOrderAccess': { renewGuestOrderLink: async () => null },
    '../../../../lib/guestOrderAccess.mjs': { isGuestOrderAccessConfigured: () => true },
    '../../../../lib/orderConfirmationEmail': { sendGuestOrderAccessEmail: async () => { sent++; } },
  });
  const body = new FormData(); body.set('orderId', orderId); body.set('email', 'wrong@example.test');
  const response = await route.POST(new Request('https://ilab.lv/shop/api/guest-orders/request-access', { method: 'POST', headers: { Origin: 'https://ilab.lv' }, body }));
  assert.equal(response.status, 200);
  assert.match(await response.text(), /If the details match a guest order/);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(sent, 0);
});

test('email status-claim failure does not throw after order creation', async () => {
  await withEnv({ RESEND_API_KEY: 're_test', SHOP_ORDER_FROM_EMAIL: 'orders@ilab.lv' }, async () => {
    const originalError = console.error;
    console.error = () => {};
    try {
      const email = await loadServerModule('../../lib/orderConfirmationEmail.js', {
        'server-only': {},
        './firebaseAdmin': { db: { collection: () => ({ doc: () => ({}) }), runTransaction: async () => { throw new Error('firestore_unavailable'); } } },
        './invoices/invoiceService': { getInvoicePdf: async () => { throw new Error('should not run'); } },
        './guestOrderAccess': { getGuestOrderLink: async () => 'https://ilab.lv/shop/guest-order/access' },
      });
      assert.deepEqual(await email.sendOrderConfirmation(orderId), { sent: false, status: 'failed' });
    } finally { console.error = originalError; }
  });
});

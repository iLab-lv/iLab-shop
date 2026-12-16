import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';

const source = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('guest confirmation contains order details and the invoice attachment without an order access link', async () => {
  const email = await source('../lib/orderConfirmationEmail.js');
  assert.match(email, /order\.items\.map/);
  assert.match(email, /order\.totalCents/);
  assert.match(email, /Your invoice PDF is attached to this email/);
  assert.doesNotMatch(email, /guestOrderLink|guest-order|secure order|retrieve its invoice/);
  assert.match(email, /attachments:\s*\[\{ filename: invoice\.filename, content: invoice\.buffer\.toString\('base64'\) \}\]/);
});

test('guest order and invoice retrieval routes are removed while account invoice access remains', async () => {
  for (const path of [
    '../app/(shop)/guest-order/access/page.js',
    '../app/(shop)/guest-order/[orderId]/page.js',
    '../app/api/guest-orders/access/route.js',
    '../app/api/guest-orders/request-access/route.js',
    '../app/api/guest-orders/[orderId]/invoice/route.js',
  ]) await assert.rejects(access(new URL(path, import.meta.url)));
  await access(new URL('../app/api/invoices/[orderId]/route.js', import.meta.url));
});

test('guest checkout keeps server-side rate limiting without order-access secrets', async () => {
  const protection = await source('../lib/guestCheckoutProtection.mjs');
  const orders = await source('../lib/shopOrders.js');
  assert.match(protection, /GUEST_ORDER_RATE_LIMIT_COLLECTION/);
  assert.match(protection, /createHmac\('sha256'/);
  assert.match(orders, /guest_rate_limited/);
  assert.doesNotMatch(orders, /shopGuestOrderAccess|createGuestOrderAccessRecord/);
});

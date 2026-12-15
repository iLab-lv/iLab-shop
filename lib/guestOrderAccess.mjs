import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

export const GUEST_ORDER_ACCESS_COLLECTION = 'shopGuestOrderAccess';
export const GUEST_ORDER_RATE_LIMIT_COLLECTION = 'shopGuestCheckoutLimits';
export const GUEST_ORDER_ACCESS_COOKIE = 'ilab_shop_guest_order';
export const GUEST_ORDER_LINK_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const GUEST_ORDER_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

function secret() {
  const value = process.env.GUEST_ORDER_LINK_SECRET;
  if (typeof value !== 'string' || Buffer.byteLength(value) < 32) throw new Error('guest_order_access_not_configured');
  return value;
}

export function isGuestOrderAccessConfigured() {
  try {
    secret();
    const origin = new URL(process.env.SHOP_PUBLIC_ORIGIN ?? '');
    return origin.protocol === 'https:' || (origin.protocol === 'http:' && origin.hostname === 'localhost');
  } catch { return false; }
}

export function getGuestCheckoutRateLimitKeys(request, email) {
  const keys = [];
  const clientIp = request.headers.get('x-forwarded-for')?.trim();
  if (clientIp) keys.push(`ip_${createHmac('sha256', secret()).update(`ip:${clientIp}`).digest('hex')}`);
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (normalizedEmail) keys.push(`email_${createHmac('sha256', secret()).update(`email:${normalizedEmail}`).digest('hex')}`);
  return keys;
}

function signature(payload) {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

function encode(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${signature(encoded)}`;
}

function decode(token, kind, expectedOrderId) {
  if (typeof token !== 'string' || token.length > 1024) return null;
  const [encoded, supplied, extra] = token.split('.');
  if (!encoded || !supplied || extra) return null;
  let expected;
  try { expected = signature(encoded); } catch { return null; }
  const suppliedBuffer = Buffer.from(supplied);
  const expectedBuffer = Buffer.from(expected);
  if (suppliedBuffer.length !== expectedBuffer.length || !timingSafeEqual(suppliedBuffer, expectedBuffer)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (payload?.kind !== kind || payload.orderId !== expectedOrderId || !Number.isInteger(payload.version) || !Number.isInteger(payload.expiresAt) || payload.expiresAt <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

export function createGuestOrderLinkToken(orderId, version, expiresAt) {
  return encode({ kind: 'link', orderId, version, expiresAt: Math.floor(expiresAt / 1000) });
}

export function createGuestOrderSessionToken(orderId, version, now = Date.now()) {
  const expiresAt = Math.floor(now / 1000) + GUEST_ORDER_SESSION_TTL_SECONDS;
  return { token: encode({ kind: 'session', orderId, version, expiresAt }), expiresAt };
}

export function verifyGuestOrderLinkToken(token) {
  if (typeof token !== 'string' || token.length > 1024) return null;
  const encoded = token.split('.', 1)[0];
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    return decode(token, 'link', payload?.orderId);
  } catch { return null; }
}

export function verifyGuestOrderSessionToken(token, orderId) {
  return decode(token, 'session', orderId);
}

export function buildGuestOrderLink(orderId, version, expiresAt) {
  if (!isGuestOrderAccessConfigured()) throw new Error('guest_order_access_not_configured');
  const origin = new URL(process.env.SHOP_PUBLIC_ORIGIN).origin;
  const url = new URL('/shop/guest-order/access', origin);
  url.hash = new URLSearchParams({ orderId, token: createGuestOrderLinkToken(orderId, version, expiresAt) }).toString();
  return url.toString();
}

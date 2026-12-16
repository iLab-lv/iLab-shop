import { createHmac } from 'node:crypto';

export const GUEST_ORDER_RATE_LIMIT_COLLECTION = 'shopGuestCheckoutLimits';

function rateLimitSecret() {
  const value = process.env.GUEST_CHECKOUT_RATE_LIMIT_SECRET ?? process.env.RESEND_API_KEY;
  if (typeof value !== 'string' || Buffer.byteLength(value) < 32) throw new Error('guest_checkout_protection_not_configured');
  return value;
}

export function isGuestCheckoutConfigured() {
  try { rateLimitSecret(); return true; } catch { return false; }
}

export function getGuestCheckoutRateLimitKeys(request, email) {
  const secret = rateLimitSecret();
  const keys = [];
  const clientIp = request.headers.get('x-forwarded-for')?.trim();
  if (clientIp) keys.push(`ip_${createHmac('sha256', secret).update(`ip:${clientIp}`).digest('hex')}`);
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (normalizedEmail) keys.push(`email_${createHmac('sha256', secret).update(`email:${normalizedEmail}`).digest('hex')}`);
  return keys;
}

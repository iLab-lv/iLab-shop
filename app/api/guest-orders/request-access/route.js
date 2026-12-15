import { isSameOriginRequest } from '../../../../lib/auth/requestOrigin.mjs';
import { renewGuestOrderLink } from '../../../../lib/guestOrderAccess';
import { isGuestOrderAccessConfigured } from '../../../../lib/guestOrderAccess.mjs';
import { sendGuestOrderAccessEmail } from '../../../../lib/orderConfirmationEmail';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'Content-Type': 'text/html; charset=utf-8' };

export async function POST(request) {
  if (!isSameOriginRequest(request)) return new Response('<!doctype html><title>Invalid request</title><p>Return to the order email and try again.</p>', { status: 403, headers });
  try {
    const form = await request.formData();
    const orderId = form.get('orderId');
    const email = form.get('email');
    if (typeof orderId === 'string' && /^[a-f0-9-]{36}$/i.test(orderId) && isGuestOrderAccessConfigured()) {
      const requestData = await renewGuestOrderLink(orderId, email);
      if (requestData) await sendGuestOrderAccessEmail(requestData);
    }
  } catch (error) {
    console.error('Guest order access email request failed.', { code: error?.message ?? 'access_email_failed' });
  }
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Check your email</title><main><h1>Check your email</h1><p>If the details match a guest order, a secure access link will be sent shortly. Check your inbox and spam folder.</p><a href="/shop">Return to Shop</a></main></html>', { status: 200, headers });
}

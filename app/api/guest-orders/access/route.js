import { cookies } from 'next/headers';
import { isSameOriginRequest } from '../../../../lib/auth/requestOrigin.mjs';
import { redeemGuestOrderLink } from '../../../../lib/guestOrderAccess';
import { GUEST_ORDER_ACCESS_COOKIE } from '../../../../lib/guestOrderAccess.mjs';

export const dynamic = 'force-dynamic';
const privateHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };

export async function POST(request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: 'Invalid request origin.' }, { status: 403, headers: privateHeaders });
  try {
    const form = await request.formData();
    const access = await redeemGuestOrderLink(form.get('token'));
    const cookieStore = await cookies();
    cookieStore.set(GUEST_ORDER_ACCESS_COOKIE, access.token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/shop', maxAge: 30 * 24 * 60 * 60 });
    return new Response(null, { status: 303, headers: { Location: new URL(`/shop/guest-order/${encodeURIComponent(access.orderId)}`, request.url), ...privateHeaders } });
  } catch {
    return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Order link expired</title><main><h1>This order link is invalid or expired</h1><p>Use the most recent order email or contact iLab for help.</p><a href="/shop">Return to Shop</a></main></html>', { status: 400, headers: { ...privateHeaders, 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

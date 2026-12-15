import { getSessionUserProfile } from '../../../lib/auth/sessionAuth';
import { isActiveUser } from '../../../lib/auth/roles.mjs';
import { createOrder, serializeOrder } from '../../../lib/shopOrders';
import { updateCustomerProfileDefaults } from '../../../lib/auth/userProfiles';
import { createOrderWithProfileDefaults } from '../../../lib/orderSubmission.mjs';
import { isSameOriginRequest } from '../../../lib/auth/requestOrigin.mjs';
import { cookies } from 'next/headers';
import { createGuestOrderSession } from '../../../lib/guestOrderAccess';
import { GUEST_ORDER_ACCESS_COOKIE } from '../../../lib/guestOrderAccess.mjs';
import { sendOrderConfirmation } from '../../../lib/orderConfirmationEmail';
import { getGuestCheckoutRateLimitKeys, isGuestOrderAccessConfigured } from '../../../lib/guestOrderAccess.mjs';

export const dynamic = 'force-dynamic';
export async function POST(request) {
  try {
    const session = await getSessionUserProfile();
    if (!isSameOriginRequest(request)) return Response.json({ error: 'Invalid request origin.' }, { status: 403, headers: { 'Cache-Control': 'private, no-store' } });
    const input = await request.json();
    const activeSession = session?.token?.uid && isActiveUser(session.profile) ? session : null;
    const accountCheckout = input?.guestCheckout !== true && activeSession;
    if (accountCheckout && input?.expectedUid !== activeSession.token.uid) return Response.json({ error: 'Your account changed. Sign in to the original account to recover checkout.', code: 'ACCOUNT_CHANGED' }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } });
    if (!accountCheckout && input?.expectedUid !== undefined && input.expectedUid !== null) return Response.json({ error: 'Your account changed. Reload checkout before placing the order.', code: 'ACCOUNT_CHANGED' }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } });
    if (!accountCheckout && (!isGuestOrderAccessConfigured() || !process.env.RESEND_API_KEY || !process.env.SHOP_ORDER_FROM_EMAIL)) return Response.json({ error: 'Guest checkout is temporarily unavailable. Please try again later.', code: 'GUEST_CHECKOUT_NOT_CONFIGURED' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
    const checkoutSession = accountCheckout ? activeSession : null;
    const submission = checkoutSession
      ? await createOrderWithProfileDefaults(input, checkoutSession, { createOrder, saveProfileDefaults: updateCustomerProfileDefaults })
      : { order: await createOrder({ ...input, saveToProfile: false }, null, { guestRateLimitKeys: getGuestCheckoutRateLimitKeys(request, input?.customer?.email) }), profileSaved: null };
    if (submission.profileSaveError) console.error('Order succeeded but customer profile defaults could not be saved.', submission.profileSaveError);
    const { order, profileSaved } = submission;
    const email = await sendOrderConfirmation(order.id);
    const response = Response.json({ order: serializeOrder(order, order.id), emailSent: email.sent, emailStatus: email.status, ...(profileSaved === null ? {} : { profileSaved }) }, { status: order.repeated ? 200 : 201, headers: { 'Cache-Control': 'private, no-store' } });
    if (order.userId == null) {
      const sessionCookie = await createGuestOrderSession(order.id);
      const cookieStore = await cookies();
      cookieStore.set(GUEST_ORDER_ACCESS_COOKIE, sessionCookie.token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/shop', maxAge: 30 * 24 * 60 * 60 });
    }
    return response;
  } catch (error) {
    if (error?.message === 'order_deleted') return Response.json({ error: 'This order was removed by an administrator. Check with iLab before placing a replacement.', code: 'ORDER_DELETED' }, { status: 410, headers: { 'Cache-Control': 'private, no-store' } });
    if (error?.message === 'guest_rate_limited') return Response.json({ error: 'Too many guest orders were submitted recently. Please wait and try again.', code: 'GUEST_CHECKOUT_RATE_LIMITED' }, { status: 429, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '3600' } });
    if (error?.message === 'guest_rate_limit_unavailable') return Response.json({ error: 'Guest checkout is temporarily unavailable. Please try again later.', code: 'GUEST_CHECKOUT_NOT_CONFIGURED' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
    if (error?.message === 'authentication_required') return Response.json({ error: 'Sign in to place an order.', code: 'AUTHENTICATION_REQUIRED' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } });
    if (error instanceof SyntaxError || error?.message === 'invalid_checkout' || error?.message?.startsWith('Invalid cart')) return Response.json({ error: 'Please check the checkout details.', code: 'INVALID_CHECKOUT' }, { status: 400, headers: { 'Cache-Control': 'private, no-store' } });
    if (error?.message === 'invalid_pickup_location') return Response.json({ error: 'That pickup location is no longer available. Refresh checkout and choose another location.', code: 'INVALID_PICKUP_LOCATION' }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } });
    if (error?.message === 'price_changed') return Response.json({ error: 'Prices changed. Review the refreshed cart before ordering.', code: 'PRICE_CHANGED', currentTotalCents: error.currentTotalCents }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } });
    if (error?.message === 'cart_changed') return Response.json({ error: 'Cart availability changed. Review the cart before ordering.', code: 'CART_CHANGED', details: error.details }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } });
    if (error?.message === 'duplicate_request') return Response.json({ error: 'This checkout request belongs to another account. Reload checkout and try again.', code: 'DUPLICATE_REQUEST' }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } });
    console.error('Unable to create order.', error);
    return Response.json({ error: 'Unable to place the order. Please try again.' }, { status: 500, headers: { 'Cache-Control': 'private, no-store' } });
  }
}


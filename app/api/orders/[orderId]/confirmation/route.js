import { cookies } from 'next/headers';
import { getSessionUserProfile } from '../../../../../lib/auth/sessionAuth';
import { hasPermission, isActiveUser, PERMISSIONS } from '../../../../../lib/auth/roles.mjs';
import { isSameOriginRequest } from '../../../../../lib/auth/requestOrigin.mjs';
import { getCheckoutOrder } from '../../../../../lib/shopOrders';
import { getGuestOrderCookieAccess } from '../../../../../lib/guestOrderAccess';
import { sendOrderConfirmation } from '../../../../../lib/orderConfirmationEmail';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

export async function POST(request, { params }) {
  if (!isSameOriginRequest(request)) return Response.json({ error: 'Invalid request origin.' }, { status: 403, headers });
  try {
    const { orderId } = await params;
    const session = await getSessionUserProfile();
    const active = session?.token?.uid && isActiveUser(session.profile) ? session : null;
    const order = await getCheckoutOrder(orderId, active);
    const guestOrder = order ? null : await getGuestOrderCookieAccess(orderId, await cookies());
    const ownerOrAdmin = order && (order.userId === active?.token?.uid || hasPermission(active?.profile, PERMISSIONS.ACCESS_SHOP_ADMIN));
    if (!ownerOrAdmin && !guestOrder) return Response.json({ error: 'Order not found.' }, { status: 404, headers });
    const result = await sendOrderConfirmation(orderId);
    return Response.json({ sent: result.sent, status: result.status }, { status: result.status === 'not_configured' ? 503 : 200, headers });
  } catch (error) {
    console.error('Unable to retry order confirmation email.', { code: error?.message ?? 'email_retry_failed' });
    return Response.json({ error: 'Unable to send the confirmation email. Please try again later.' }, { status: 503, headers });
  }
}

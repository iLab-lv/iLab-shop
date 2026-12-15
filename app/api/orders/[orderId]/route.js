import { getSessionUserProfile } from '../../../../lib/auth/sessionAuth';
import { getCheckoutOrder } from '../../../../lib/shopOrders';
import { cookies } from 'next/headers';
import { getGuestOrderCookieAccess } from '../../../../lib/guestOrderAccess';
import { serializeOrder } from '../../../../lib/shopOrders';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(_request, { params }) {
  try {
    const session = await getSessionUserProfile();
    const { orderId } = await params;
    const accountOrder = await getCheckoutOrder(orderId, session);
    const guestOrder = accountOrder ? null : await getGuestOrderCookieAccess(orderId, await cookies());
    const order = accountOrder ?? (guestOrder ? serializeOrder(guestOrder, guestOrder.id) : null);
    return Response.json(order ? { order } : { error: 'Order not found.' }, { status: order ? 200 : 404, headers });
  } catch (error) {
    if (error.message === 'invalid_order') return Response.json({ error: 'Invalid order reference.' }, { status: 400, headers });
    if (error.message === 'order_deleted') return Response.json({ error: 'This order was removed by an administrator. Check with iLab before placing a replacement.', code: 'ORDER_DELETED' }, { status: 410, headers });
    console.error('Unable to recover checkout.', error);
    return Response.json({ error: 'Unable to check the order. Retry before placing another order.' }, { status: 503, headers });
  }
}

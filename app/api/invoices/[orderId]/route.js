import { cookies } from 'next/headers';
import { getSessionUserProfile } from '../../../../lib/auth/sessionAuth';
import { hasPermission, isActiveUser, PERMISSIONS } from '../../../../lib/auth/roles.mjs';
import { getInvoice, getInvoicePdf } from '../../../../lib/invoices/invoiceService';
import { getOrderAccessIdentity } from '../../../../lib/shopOrders';
import { getGuestOrderCookieAccess } from '../../../../lib/guestOrderAccess';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const privateHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
const failure = (error, status) => Response.json({ error }, { status, headers: privateHeaders });

export async function GET(request, { params }) {
  let orderId;
  try {
    const session = await getSessionUserProfile();
    const activeSession = session?.token?.uid && isActiveUser(session.profile) ? session : null;
    ({ orderId } = await params);
    if (typeof orderId !== 'string' || !orderId || orderId.includes('/')) return failure('Invalid invoice.', 400);

    const isAdmin = Boolean(activeSession && hasPermission(activeSession.profile, PERMISSIONS.ACCESS_SHOP_ADMIN));
    let orderIdentity = null;
    let guestOrder = null;
    if (!isAdmin && activeSession) {
      orderIdentity = await getOrderAccessIdentity(orderId);
      if (orderIdentity?.userId !== activeSession.token.uid) return failure('You cannot access this invoice.', 403);
    } else if (!isAdmin) {
      guestOrder = await getGuestOrderCookieAccess(orderId, await cookies());
      if (!guestOrder) return failure('Authentication is required.', 401);
    }

    const invoice = await getInvoice(orderId);
    if (!invoice) return failure('Invoice not found.', 404);
    if (!isAdmin && invoice.userId !== (orderIdentity?.userId ?? guestOrder?.userId ?? null)) return failure('Invoice not found.', 404);

    const { buffer, filename } = await getInvoicePdf(orderId);
    const disposition = new URL(request.url).searchParams.get('view') === '1' ? 'inline' : 'attachment';
    return new Response(buffer, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `${disposition}; filename="${filename}"`, ...privateHeaders } });
  } catch (error) {
    if (error?.message === 'invoice_not_found') return failure('Invoice not found.', 404);
    if (['invoice_deleting', 'invoice_generation_in_progress'].includes(error?.message)) return failure('Invoice is being updated. Please try again.', 409);
    if (error?.message === 'invalid_invoice_path') return failure('Invoice file is unavailable. Please contact support.', 409);
    console.error('Unable to download invoice.', { orderId, error });
    return failure('Invoice PDF is temporarily unavailable. Please try again.', 503);
  }
}

import { cookies } from 'next/headers';
import { getInvoice, getInvoicePdf } from '../../../../../lib/invoices/invoiceService';
import { getGuestOrderCookieAccess } from '../../../../../lib/guestOrderAccess';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const privateHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };

export async function GET(request, { params }) {
  const { orderId } = await params;
  if (typeof orderId !== 'string' || !orderId || orderId.includes('/')) return Response.json({ error: 'Invalid invoice.' }, { status: 400, headers: privateHeaders });
  const order = await getGuestOrderCookieAccess(orderId, await cookies());
  if (!order) return Response.json({ error: 'Order not found.' }, { status: 404, headers: privateHeaders });
  try {
    const invoice = await getInvoice(orderId);
    if (!invoice || invoice.userId != null) return Response.json({ error: 'Invoice not found.' }, { status: 404, headers: privateHeaders });
    const { buffer, filename } = await getInvoicePdf(orderId);
    const disposition = new URL(request.url).searchParams.get('view') === '1' ? 'inline' : 'attachment';
    return new Response(buffer, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `${disposition}; filename="${filename}"`, ...privateHeaders } });
  } catch (error) {
    if (error?.message === 'invoice_not_found') return Response.json({ error: 'Invoice not found.' }, { status: 404, headers: privateHeaders });
    console.error('Unable to download guest invoice.', { orderId, code: error?.message ?? 'invoice_unavailable' });
    return Response.json({ error: 'Invoice PDF is temporarily unavailable. Please try again.' }, { status: 503, headers: privateHeaders });
  }
}

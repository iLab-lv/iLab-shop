import 'server-only';
import { db } from './firebaseAdmin';
import { getInvoicePdf } from './invoices/invoiceService';

const orders = db.collection('shopOrders');

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function money(cents) {
  return new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

function emailHtml(order, orderId, accountUrl) {
  const rows = order.items.map((item) => `<tr><td>${escapeHtml(item.name)} × ${item.quantity}</td><td>${money(item.lineTotalCents)}</td></tr>`).join('');
  const delivery = order.fulfillmentMethod === 'pickup'
    ? `Pickup${order.pickupLocation?.name ? ` at ${escapeHtml(order.pickupLocation.name)}` : ''}`
    : order.fulfillmentMethod === 'courier' ? 'Courier delivery' : 'Omniva parcel machine';
  const total = money(order.totalCents);
  const payment = order.paymentMethod === 'bank_transfer'
    ? `Payment is pending. Please use invoice ${escapeHtml(order.invoice?.number ?? '')} as the bank-transfer reference.`
    : 'Payment is due in cash when collecting the order.';
  const accountAccess = order.userId == null ? '' : `<p><a href="${escapeHtml(accountUrl)}">Sign in to your account to view this order.</a></p>`;
  return `<!doctype html><html><body><main><h1>Order ${escapeHtml(order.orderReference ?? orderId)} received</h1><p>Hello ${escapeHtml(order.customer.name)},</p><p>We received your order. ${payment}</p><p>Fulfillment: ${delivery}</p><table><thead><tr><th>Item</th><th>Total</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th>Order total</th><th>${total}</th></tr></tfoot></table>${accountAccess}<p>Your invoice PDF is attached to this email. Keep this email for your order details and invoice.</p><p>iLab Shop</p></main></body></html>`;
}

export async function sendOrderConfirmation(orderId) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.SHOP_ORDER_FROM_EMAIL;
  if (!apiKey || !from) return { sent: false, status: 'not_configured' };

  const orderRef = orders.doc(orderId);
  let claim;
  try {
    claim = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(orderRef);
      if (!snapshot.exists) throw new Error('order_not_found');
      const order = snapshot.data();
      if (order.confirmationEmail?.status === 'sent') return { skip: true, sent: true };
      const startedAt = Number(order.confirmationEmail?.startedAtMs ?? 0);
      if (order.confirmationEmail?.status === 'sending' && startedAt > Date.now() - 5 * 60 * 1000) return { skip: true, sent: false, status: 'sending' };
      transaction.update(orderRef, { confirmationEmail: { status: 'sending', startedAtMs: Date.now(), updatedAt: new Date() } });
      return { order };
    });
  } catch (error) {
    console.error('Unable to claim order confirmation email.', { orderId, code: error?.message ?? 'email_claim_failed' });
    return { sent: false, status: 'failed' };
  }
  if (claim.skip) return { sent: claim.sent, status: claim.sent ? 'sent' : claim.status };

  try {
    const order = claim.order;
    const invoice = await getInvoicePdf(orderId);
    const origin = process.env.SHOP_PUBLIC_ORIGIN?.replace(/\/+$/, '');
    const accountUrl = origin ? `${origin}/shop/account#orders` : 'https://ilab.lv/shop/account#orders';
    const html = emailHtml(order, orderId, accountUrl);
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `shop-order-confirmation-${orderId}`,
      },
      body: JSON.stringify({
        from,
        to: [order.customer.email],
        subject: `Order ${order.orderReference ?? orderId} confirmation`,
        html,
        attachments: [{ filename: invoice.filename, content: invoice.buffer.toString('base64') }],
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result?.id) throw new Error(`resend_${response.status}`);
    await orderRef.update({ confirmationEmail: { status: 'sent', resendId: result.id, sentAt: new Date(), updatedAt: new Date() } });
    return { sent: true, status: 'sent' };
  } catch (error) {
    await orderRef.update({ confirmationEmail: { status: 'failed', errorCode: String(error?.message ?? 'email_failed').slice(0, 80), updatedAt: new Date() } }).catch(() => {});
    console.error('Order confirmation email failed.', { orderId, code: error?.message ?? 'email_failed' });
    return { sent: false, status: 'failed' };
  }
}

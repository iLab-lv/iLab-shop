import Link from 'next/link';
import { cookies } from 'next/headers';
import { getGuestOrderCookieAccess } from '../../../../lib/guestOrderAccess';
import { getOrderDisplayReference } from '../../../../lib/orderDisplay.mjs';
import styles from '../../checkout/checkout.module.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your order | iLab Shop', robots: { index: false, follow: false }, referrer: 'no-referrer' };
const money = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });

export default async function GuestOrderPage({ params }) {
  const { orderId } = await params;
  const order = await getGuestOrderCookieAccess(orderId, await cookies());
  if (!order) return <main className={styles.page}><section className={styles.confirmation}><p>Secure order access</p><h1>Open your order link</h1><p>This browser does not have access to this order. Open the secure link in your confirmation email.</p><Link href="/">Return to Shop</Link></section></main>;
  const invoiceUrl = `/shop/api/guest-orders/${encodeURIComponent(order.id)}/invoice`;
  const fulfillment = order.fulfillmentMethod === 'pickup'
    ? `Pickup${order.pickupLocation?.name ? ` at ${order.pickupLocation.name}` : ''}`
    : order.fulfillmentMethod === 'courier' ? 'Courier delivery' : 'Omniva parcel machine';
  return <main className={styles.page}><header><p>Guest order</p><h1>Order placed</h1></header><section className={styles.confirmation}>
    <div><strong>Order {order.orderStatus}</strong><small>Order {getOrderDisplayReference(order)} is saved. Payment status: {order.paymentStatus}.</small>{order.invoice ? <small>Invoice {order.invoice.number}</small> : null}</div>
    <p>{fulfillment}</p>
    <div className={styles.summary}>{order.items.map((item) => <div className={styles.summaryLine} key={item.productId}><span>{item.name} × {item.quantity}</span><strong>{money.format(item.lineTotalCents / 100)}</strong></div>)}<div className={styles.summaryLine}><span>Products subtotal</span><strong>{money.format(order.itemsSubtotalCents / 100)}</strong></div>{order.deliveryFeeCents > 0 ? <div className={styles.summaryLine}><span>Delivery</span><strong>{money.format(order.deliveryFeeCents / 100)}</strong></div> : null}<div className={styles.total}><span>Total</span><strong>{money.format(order.totalCents / 100)}</strong></div></div>
    <div className={styles.confirmationActions}>{order.invoice ? <a href={invoiceUrl}>Download invoice</a> : <p>Your invoice is being prepared. Reopen this page shortly.</p>}<Link href="/">Continue shopping</Link></div>
  </section></main>;
}

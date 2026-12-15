'use client';
import { useEffect, useSyncExternalStore } from 'react';
import styles from '../../checkout/checkout.module.css';

function subscribeToHash(callback) {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

export default function GuestOrderAccessClient() {
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash, () => '');
  useEffect(() => {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }, [hash]);
  const fragment = new URLSearchParams(hash.slice(1));
  const access = { orderId: fragment.get('orderId') ?? '', token: fragment.get('token') ?? '' };
  const validOrderId = /^[a-f0-9-]{36}$/i.test(access.orderId);
  return <main className={styles.page}><section className={styles.confirmation}><p>Secure order access</p><h1>View your order</h1><p>Continue to view the order and download its invoice. This link is private to the recipient of the order email.</p>{access.token ? <form className={styles.accessActions} action="/shop/api/guest-orders/access" method="post"><input type="hidden" name="token" value={access.token} /><button type="submit">Continue to order</button></form> : <p role="alert">This order link is invalid or incomplete. Use the link from your confirmation email.</p>}{validOrderId ? <details className={styles.accessRecovery}><summary>Need a fresh secure link?</summary><form action="/shop/api/guest-orders/request-access" method="post"><input type="hidden" name="orderId" value={access.orderId} /><label>Email for this order<input name="email" type="email" required maxLength={254} autoComplete="email" /></label><button type="submit">Email me a fresh secure link</button></form></details> : null}</section></main>;
}

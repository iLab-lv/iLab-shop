import 'server-only';
import { db } from './firebaseAdmin';
import {
  GUEST_ORDER_ACCESS_COLLECTION,
  GUEST_ORDER_ACCESS_COOKIE,
  GUEST_ORDER_LINK_TTL_MS,
  buildGuestOrderLink,
  createGuestOrderSessionToken,
  verifyGuestOrderLinkToken,
  verifyGuestOrderSessionToken,
} from './guestOrderAccess.mjs';

const orders = db.collection('shopOrders');
const accessRecords = db.collection(GUEST_ORDER_ACCESS_COLLECTION);

export function createGuestOrderAccessRecord(transaction, orderId, now = Date.now()) {
  const record = { orderId, version: 1, linkExpiresAt: now + GUEST_ORDER_LINK_TTL_MS, createdAt: new Date(now), updatedAt: new Date(now) };
  transaction.create(accessRecords.doc(orderId), record);
  return record;
}

export async function getGuestOrderLink(orderId) {
  const snapshot = await accessRecords.doc(orderId).get();
  if (!snapshot.exists) throw new Error('guest_order_access_not_found');
  const access = snapshot.data();
  if (!Number.isInteger(access.version) || !Number.isFinite(access.linkExpiresAt) || access.linkExpiresAt <= Date.now()) throw new Error('guest_order_link_expired');
  return buildGuestOrderLink(orderId, access.version, access.linkExpiresAt);
}

export async function createGuestOrderSession(orderId) {
  const snapshot = await accessRecords.doc(orderId).get();
  if (!snapshot.exists) throw new Error('guest_order_access_not_found');
  return createGuestOrderSessionToken(orderId, snapshot.get('version'));
}

export async function renewGuestOrderLink(orderId, email) {
  if (typeof email !== 'string' || email.length > 254) return null;
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return null;
  const accessRef = accessRecords.doc(orderId);
  return db.runTransaction(async (transaction) => {
    const [orderSnapshot, accessSnapshot] = await Promise.all([transaction.get(orders.doc(orderId)), transaction.get(accessRef)]);
    if (!orderSnapshot.exists || !accessSnapshot.exists || orderSnapshot.get('userId') != null) return null;
    const order = orderSnapshot.data();
    if (order.customer?.email?.trim?.().toLowerCase() !== normalizedEmail) return null;
    const access = accessSnapshot.data();
    const now = Date.now();
    if (Number.isFinite(access.linkRequestedAt) && access.linkRequestedAt > now - 5 * 60 * 1000) return null;
    const version = Number.isInteger(access.version) ? access.version : 1;
    const linkExpiresAt = now + GUEST_ORDER_LINK_TTL_MS;
    transaction.update(accessRef, { version, linkExpiresAt, linkRequestedAt: now, updatedAt: new Date(now) });
    return { orderId, version, linkExpiresAt, email: normalizedEmail, orderReference: order.orderReference ?? orderId };
  });
}

export async function redeemGuestOrderLink(token) {
  const payload = verifyGuestOrderLinkToken(token);
  if (!payload) throw new Error('invalid_guest_order_link');
  const [accessSnapshot, orderSnapshot] = await Promise.all([
    accessRecords.doc(payload.orderId).get(),
    orders.doc(payload.orderId).get(),
  ]);
  if (!accessSnapshot.exists || !orderSnapshot.exists || orderSnapshot.get('userId') != null) throw new Error('invalid_guest_order_link');
  const access = accessSnapshot.data();
  if (access.version !== payload.version || !Number.isFinite(access.linkExpiresAt)) throw new Error('invalid_guest_order_link');
  return { orderId: payload.orderId, ...createGuestOrderSessionToken(payload.orderId, access.version) };
}

export async function getGuestOrderFromSession(orderId, sessionToken) {
  const payload = verifyGuestOrderSessionToken(sessionToken, orderId);
  if (!payload) return null;
  const [accessSnapshot, orderSnapshot] = await Promise.all([
    accessRecords.doc(orderId).get(),
    orders.doc(orderId).get(),
  ]);
  if (!accessSnapshot.exists || !orderSnapshot.exists || orderSnapshot.get('userId') != null) return null;
  const access = accessSnapshot.data();
  if (access.version !== payload.version) return null;
  return { id: orderSnapshot.id, ...orderSnapshot.data() };
}

export async function getGuestOrderCookieAccess(orderId, cookieStore) {
  const token = cookieStore?.get?.(GUEST_ORDER_ACCESS_COOKIE)?.value;
  if (!token) return null;
  return getGuestOrderFromSession(orderId, token);
}

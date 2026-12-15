import 'server-only';
import { db, firebaseStorageBucket, serverTimestamp } from './firebaseAdmin';
import { canViewWholesalePrices, isActiveUser } from './auth/roles.mjs';
import { cartTotal, isValidSellingPrice, normalizeCartItems, ORDER_STATUSES, PAYMENT_STATUSES, resolveProductLine } from './commerce.mjs';
import { ACCOUNT_CART_COLLECTION, normalizeAccountCartState, subtractPurchasedCartItems } from './accountCartModel.mjs';
import { validateCheckoutInput } from './checkoutValidation.mjs';
import { normalizeShopSettings } from './shopSettingsModel.mjs';
import { buildInvoiceSnapshot, INVOICE_SEQUENCE_COLLECTION, rigaYear } from './invoices/invoiceModel.mjs';
import { generateInvoicePdfSafely } from './invoices/invoiceService';
import { fulfillmentFeeCents } from './fulfillment.mjs';
import { orderDeliveryDescription, orderFulfillmentLabel } from './fulfillment.mjs';
import { formatOrderReference } from './orderDisplay.mjs';
import { ORDER_REQUEST_COLLECTION, isOrderRequestId } from './checkoutRecovery.mjs';
import { createGuestOrderAccessRecord } from './guestOrderAccess.js';
import { GUEST_ORDER_ACCESS_COLLECTION, GUEST_ORDER_RATE_LIMIT_COLLECTION } from './guestOrderAccess.mjs';

const products = db.collection('shopProducts');
const orders = db.collection('shopOrders');
const invoices = db.collection('shopInvoices');
const settingsReference = db.doc('shopSettings/general');

function productData(snapshot) {
  if (!snapshot.exists) return null;
  const data = snapshot.data();
  return { id: data.id ?? snapshot.id, sku: Number.isInteger(data.sku) ? data.sku : null, slug: data.slug ?? '', name: data.name ?? '', primaryImagePath: Array.isArray(data.imagePaths) ? data.imagePaths[0] ?? null : null, status: data.status ?? 'inactive', stockQty: Number.isInteger(data.stockQty) ? data.stockQty : 0, retailPriceCents: isValidSellingPrice(data.retailPriceCents) ? data.retailPriceCents : null, wholesalePriceCents: isValidSellingPrice(data.wholesalePriceCents) ? data.wholesalePriceCents : null };
}

export async function resolveCart(rawItems, profile = null) {
  const items = normalizeCartItems(rawItems);
  if (!items.length) return { lines: [], totalCents: 0, currency: 'EUR', valid: true };
  const snapshots = await db.getAll(...items.map((item) => products.doc(item.productId)));
  const canUseWholesale = canViewWholesalePrices(profile);
  const lines = items.map((item, index) => {
    const product = productData(snapshots[index]);
    return { productId: item.productId, sku: product?.sku ?? null, slug: product?.slug ?? '', name: product?.name ?? 'Product no longer available', primaryImagePath: product?.primaryImagePath ?? null, quantity: item.quantity, retailPriceCents: product?.retailPriceCents ?? null, ...(canUseWholesale ? { wholesalePriceCents: product?.wholesalePriceCents ?? null } : {}), ...resolveProductLine(product, item.quantity, canUseWholesale) };
  });
  return { lines, totalCents: cartTotal(lines), currency: 'EUR', valid: lines.every((line) => line.purchasable) };
}

export async function createOrder(input, session, { guestRateLimitKeys = [] } = {}) {
  const checkout = validateCheckoutInput(input);
  if (!checkout.items.length || !checkout.requestId) throw new Error('invalid_checkout');
  const activeSession = session?.token?.uid && isActiveUser(session.profile) ? session : null;
  if (!activeSession && !guestRateLimitKeys.some((key) => typeof key === 'string' && /^(?:ip|email)_[a-f0-9]{64}$/.test(key))) throw new Error('guest_rate_limit_unavailable');
  const orderRef = orders.doc(checkout.requestId);
  const invoiceRef = invoices.doc(checkout.requestId);
  const accountCartRef = activeSession ? db.collection(ACCOUNT_CART_COLLECTION).doc(activeSession.token.uid) : null;
  let result;
  let issuedInvoice;
  let shouldGeneratePdf=false;
  await db.runTransaction(async (transaction) => {
    const receipt = await transaction.get(db.collection(ORDER_REQUEST_COLLECTION).doc(checkout.requestId));
    if (receipt.exists) throw new Error(receipt.get('userId') === (activeSession?.token?.uid ?? null) ? 'order_deleted' : 'duplicate_request');
    const existing = await transaction.get(orderRef);
    if (existing.exists) {
      const data = existing.data();
      if ((data.userId ?? null) !== (activeSession?.token?.uid ?? null)) throw new Error('duplicate_request');
      result = { id: existing.id, ...data, repeated: true };
      const existingInvoice=await transaction.get(invoiceRef);if(existingInvoice.exists){issuedInvoice={id:existingInvoice.id,...existingInvoice.data()};shouldGeneratePdf=issuedInvoice.pdf?.status!=='ready';result={...result,orderReference:result.orderReference??formatOrderReference(issuedInvoice.sequenceYear,issuedInvoice.sequenceNumber),orderSequenceYear:result.orderSequenceYear??issuedInvoice.sequenceYear,orderSequenceNumber:result.orderSequenceNumber??issuedInvoice.sequenceNumber,invoice:{id:existingInvoice.id,...result.invoice,number:result.invoice?.number??issuedInvoice.invoiceNumber,sequenceYear:issuedInvoice.sequenceYear,sequenceNumber:issuedInvoice.sequenceNumber}};}
      return;
    }
    const guestRateLimitUpdates = [];
    if (!activeSession) {
      const now = Date.now();
      for (const key of guestRateLimitKeys) {
        if (typeof key !== 'string' || !/^(?:ip|email)_[a-f0-9]{64}$/.test(key)) continue;
        const reference = db.collection(GUEST_ORDER_RATE_LIMIT_COLLECTION).doc(key);
        const current = await transaction.get(reference);
        const currentData = current.exists ? current.data() : {};
        const stillInWindow = Number.isFinite(currentData.windowStartedAtMs) && currentData.windowStartedAtMs > now - 60 * 60 * 1000;
        const count = stillInWindow ? (Number.isInteger(currentData.count) ? currentData.count : 0) : 0;
        const limit = key.startsWith('ip_') ? 12 : 4;
        if (count >= limit) throw new Error('guest_rate_limited');
        guestRateLimitUpdates.push({ reference, windowStartedAtMs: stillInWindow ? currentData.windowStartedAtMs : now, count: count + 1 });
      }
    }
    const settingsSnapshot = await transaction.get(settingsReference);
    const settings = normalizeShopSettings(settingsSnapshot.exists ? settingsSnapshot.data() : null);
    const accountCartSnapshot = accountCartRef ? await transaction.get(accountCartRef) : null;
    const pickup = checkout.fulfillmentMethod === 'pickup' ? settings.pickupLocations.find((location) => location.id === checkout.pickupLocationId && location.status === 'active') : null;
    if (checkout.fulfillmentMethod === 'pickup' && !pickup) throw new Error('invalid_pickup_location');
    const refs = checkout.items.map((item) => products.doc(item.productId));
    const snapshots = [];
    for (const reference of refs) snapshots.push(await transaction.get(reference));
    const canUseWholesale = canViewWholesalePrices(activeSession?.profile);
    const lines = checkout.items.map((item, index) => {
      const product = productData(snapshots[index]);
      const resolution = resolveProductLine(product, item.quantity, canUseWholesale);
      if (!resolution.purchasable) { const error = new Error('cart_changed'); error.details = [{ productId: item.productId, reason: resolution.unavailableReason, stockQty: resolution.stockQty }]; throw error; }
      return { productId: item.productId, sku: product.sku, slug: product.slug, name: product.name, primaryImagePath: product.primaryImagePath, quantity: item.quantity, unitPriceCents: resolution.applicableUnitPriceCents, priceSource: resolution.priceSource, lineTotalCents: resolution.lineTotalCents };
    });
    const itemsSubtotalCents = cartTotal(lines);
    const deliveryFeeCents = fulfillmentFeeCents(checkout.fulfillmentMethod, settings.delivery);
    const totalCents = itemsSubtotalCents + deliveryFeeCents;
    if (!Number.isSafeInteger(totalCents)) throw new Error('invalid_checkout');
    if (checkout.expectedTotalCents === null || checkout.expectedTotalCents !== totalCents) { const error = new Error('price_changed'); error.currentTotalCents = totalCents; throw error; }
    const issuedAt=new Date(),sequenceYear=rigaYear(issuedAt),sequenceRef=db.collection(INVOICE_SEQUENCE_COLLECTION).doc(String(sequenceYear)),sequenceSnapshot=await transaction.get(sequenceRef),sequenceNumber=(Number.isInteger(sequenceSnapshot.get('lastNumber'))?sequenceSnapshot.get('lastNumber'):0)+1;
    const ownerUid = activeSession?.token?.uid ?? null;
    const orderBase = { userId: ownerUid, customer: checkout.customer, fulfillmentMethod: checkout.fulfillmentMethod, pickupLocation: pickup ? { id: pickup.id, name: pickup.name, address: pickup.address } : null, delivery: checkout.delivery, itemsSubtotalCents, deliveryFeeCents, paymentMethod: checkout.paymentMethod, paymentStatus: checkout.paymentMethod === 'bank_transfer' ? 'pending' : 'unpaid', orderStatus: 'new', items: lines, totalCents, currency: settings.currency, tax: settings.tax, stockRestoredAt: null, orderReference: formatOrderReference(sequenceYear, sequenceNumber), orderSequenceYear: sequenceYear, orderSequenceNumber: sequenceNumber, confirmationEmail: { status: 'pending' } };
    issuedInvoice=buildInvoiceSnapshot({order:orderBase,orderId:orderRef.id,userId:ownerUid,settings:settings.invoicing,sequenceYear,sequenceNumber,issuedAt});
    shouldGeneratePdf=true;
    const order = { ...orderBase, invoice:{id:invoiceRef.id,number:issuedInvoice.invoiceNumber,sequenceYear,sequenceNumber}, createdAt: issuedAt, updatedAt: issuedAt };
    transaction.create(orderRef, order);
    transaction.create(invoiceRef,issuedInvoice);
    if (!ownerUid) createGuestOrderAccessRecord(transaction, orderRef.id, issuedAt.getTime());
    guestRateLimitUpdates.forEach(({ reference, windowStartedAtMs, count }) => transaction.set(reference, { windowStartedAtMs, count, updatedAt: issuedAt }));
    transaction.set(sequenceRef,{year:sequenceYear,lastNumber:sequenceNumber,updatedAt:issuedAt},{merge:true});
    if (accountCartSnapshot?.exists) {
      const savedCart = normalizeAccountCartState(accountCartSnapshot.data());
      transaction.set(accountCartRef, { items: subtractPurchasedCartItems(savedCart.items, checkout.items), revision: savedCart.revision + 1, updatedAt: serverTimestamp() }, { merge: true });
    }
    checkout.items.forEach((item, index) => transaction.update(refs[index], { stockQty: productData(snapshots[index]).stockQty - item.quantity, updatedAt: serverTimestamp() }));
    result = { id: orderRef.id, ...order };
  });
  if(issuedInvoice&&shouldGeneratePdf)await generateInvoicePdfSafely(issuedInvoice);
  return result;
}

function dateValue(value) { return value?.toDate ? value.toDate().toISOString() : value instanceof Date ? value.toISOString() : null; }
export async function getCheckoutOrder(requestId, session) {
  if (!isOrderRequestId(requestId)) throw new Error('invalid_order');
  const snapshot = await orders.doc(requestId).get();
  if (snapshot.exists) {
    const ownerUid = session?.token?.uid && isActiveUser(session.profile) ? session.token.uid : null;
    return (snapshot.get('userId') ?? null) === ownerUid && ownerUid !== null ? serializeOrder(snapshot) : null;
  }
  const receipt = await db.collection(ORDER_REQUEST_COLLECTION).doc(requestId).get();
  const ownerUid = session?.token?.uid && isActiveUser(session.profile) ? session.token.uid : null;
  if (receipt.exists && (receipt.get('userId') ?? null) === ownerUid && ownerUid !== null) throw new Error('order_deleted');
  return null;
}
export async function getOrderAccessIdentity(orderId) {
  if (typeof orderId !== 'string' || !orderId || orderId.includes('/')) return null;
  const snapshot = await orders.doc(orderId).get();
  return snapshot.exists ? { id: snapshot.id, userId: snapshot.get('userId') ?? null } : null;
}
export function serializeOrder(snapshotOrData, id) { const data = snapshotOrData?.data ? snapshotOrData.data() : snapshotOrData; return { id: id ?? snapshotOrData.id, ...data, pickupLocation: data.pickupLocation ?? { name: orderFulfillmentLabel(data), address: orderDeliveryDescription(data) }, createdAt: dateValue(data.createdAt), updatedAt: dateValue(data.updatedAt), stockRestoredAt: dateValue(data.stockRestoredAt) }; }
export async function reconcileInvoiceReferences(orderList) {
  if (!orderList.length) return orderList;
  const invoiceSnapshots = await db.getAll(...orderList.map((order) => invoices.doc(order.id)));
  return orderList.map((order, index) => {
    const snapshot = invoiceSnapshots[index];
    if (!snapshot.exists) return order;
    const invoiceData = snapshot.data();
    return { ...order, invoice: { id: snapshot.id, ...order.invoice, number: order.invoice?.number ?? invoiceData.invoiceNumber, sequenceYear: invoiceData.sequenceYear, sequenceNumber: invoiceData.sequenceNumber } };
  });
}
export async function getAdminOrders() { const snapshot = await orders.orderBy('createdAt', 'desc').limit(250).get(); return reconcileInvoiceReferences(snapshot.docs.map((doc) => serializeOrder(doc))); }
export async function getUserOrders(uid) { const snapshot = await orders.where('userId', '==', uid).get(); const result=await reconcileInvoiceReferences(snapshot.docs.map((doc) => serializeOrder(doc))); return result.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')); }

export async function updateOrder(id, input) {
  if (typeof id !== 'string' || !id || id.includes('/')) throw new Error('invalid_order');
  const orderStatus = input?.orderStatus, paymentStatus = input?.paymentStatus;
  if (orderStatus !== undefined && !ORDER_STATUSES.includes(orderStatus)) throw new Error('invalid_order');
  if (paymentStatus !== undefined && !PAYMENT_STATUSES.includes(paymentStatus)) throw new Error('invalid_order');
  const reference = orders.doc(id);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists) throw new Error('order_not_found');
    const order = snapshot.data();
    if (order.orderStatus === 'cancelled' && orderStatus && orderStatus !== 'cancelled') throw new Error('cancelled_terminal');
    const restore = orderStatus === 'cancelled' && order.orderStatus !== 'cancelled' && !order.stockRestoredAt;
    let itemRefs = [], productSnapshots = [];
    if (restore) { itemRefs = order.items.map((item) => products.doc(item.productId)); for (const ref of itemRefs) productSnapshots.push(await transaction.get(ref)); }
    if (restore) itemRefs.forEach((ref, index) => { if (productSnapshots[index].exists) transaction.update(ref, { stockQty: (Number.isInteger(productSnapshots[index].get('stockQty')) ? productSnapshots[index].get('stockQty') : 0) + order.items[index].quantity, updatedAt: serverTimestamp() }); });
    transaction.update(reference, { ...(orderStatus ? { orderStatus } : {}), ...(paymentStatus ? { paymentStatus } : {}), ...(restore ? { stockRestoredAt: serverTimestamp() } : {}), updatedAt: serverTimestamp() });
  });
  return serializeOrder(await reference.get());
}

export async function deleteOrder(id, { restoreStock } = {}) {
  if (typeof id !== 'string' || !id || id.includes('/')) throw new Error('invalid_order');
  if (typeof restoreStock !== 'boolean') throw new Error('invalid_order');
  const orderRef = orders.doc(id);
  const invoiceRef = invoices.doc(id);
  const guestAccessRef = db.collection(GUEST_ORDER_ACCESS_COLLECTION).doc(id);
  // Block new generators before touching Storage. A generator that was already
  // uploading owns a unique path and removes its upload when finalization sees
  // this marker (or the subsequently deleted document).
  const storagePaths = await db.runTransaction(async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);
    const invoiceSnapshot = await transaction.get(invoiceRef);
    if (!orderSnapshot.exists) throw new Error('order_not_found');
    if (!invoiceSnapshot.exists) return [];
    const invoice = invoiceSnapshot.data();
    const paths = [...new Set([invoice.pdf?.storagePath, ...(invoice.pdf?.cleanupPaths ?? [])].filter(Boolean))];
    if (paths.some((path) => typeof path !== 'string' || !path.startsWith('shop/invoices/') || path.includes('..'))) throw new Error('invalid_invoice_path');
    transaction.update(invoiceRef, { pdf: { ...invoice.pdf, status: 'deleting' } });
    return paths;
  });
  for (const storagePath of storagePaths) {
    await firebaseStorageBucket.file(storagePath).delete({ ignoreNotFound: true });
  }

  await db.runTransaction(async (transaction) => {
    const currentOrder = await transaction.get(orderRef);
    const currentInvoice = await transaction.get(invoiceRef);
    const guestAccessSnapshot = await transaction.get(guestAccessRef);
    if (!currentOrder.exists) throw new Error('order_not_found');
    const order = currentOrder.data();
    const shouldRestoreStock = restoreStock && !order.stockRestoredAt;
    const productRefs = shouldRestoreStock ? (Array.isArray(order.items) ? order.items : []).map((item) => products.doc(item.productId)) : [];
    const productSnapshots = [];
    for (const reference of productRefs) productSnapshots.push(await transaction.get(reference));
    if (shouldRestoreStock) productRefs.forEach((reference, index) => {
      const snapshot = productSnapshots[index];
      const quantity = order.items[index].quantity;
      if (snapshot.exists && Number.isSafeInteger(quantity) && quantity > 0) transaction.update(reference, { stockQty: (Number.isInteger(snapshot.get('stockQty')) ? snapshot.get('stockQty') : 0) + quantity, updatedAt: serverTimestamp() });
    });
    transaction.delete(orderRef);
    if (currentInvoice.exists) transaction.delete(invoiceRef);
    if (guestAccessSnapshot.exists) transaction.delete(guestAccessRef);
    // Retain only ownership and the consumed request ID, preventing an old
    // Checkout retry from recreating an intentionally deleted purchase.
    transaction.set(db.collection(ORDER_REQUEST_COLLECTION).doc(id), { userId: order.userId ?? null, status: 'deleted', deletedAt: serverTimestamp() });
  });
}


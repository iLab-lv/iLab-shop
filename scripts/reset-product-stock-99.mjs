import process from 'node:process';
import nextEnv from '@next/env';
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const EXPECTED_PROJECT_ID = 'ilab-v2';
const COLLECTION = 'shopProducts';
const TARGET_QUANTITY = 99;
const REPLACEMENT_QUANTITY = 0;
const WRITE_BATCH_SIZE = 20;

nextEnv.loadEnvConfig(process.cwd());

function parseMode() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--write')) {
    throw new Error('Usage: node scripts/reset-product-stock-99.mjs [--write]');
  }
  if (args.filter((arg) => arg === '--write').length > 1) {
    throw new Error('--write may only be provided once.');
  }
  return { write: args.includes('--write') };
}

function initializeFirestore() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (projectId !== EXPECTED_PROJECT_ID) {
    throw new Error(`Safety check failed: FIREBASE_PROJECT_ID must be ${EXPECTED_PROJECT_ID}.`);
  }
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!clientEmail || !privateKey) {
    throw new Error('Firebase Admin credentials are missing.');
  }

  const app = initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    projectId,
  }, 'reset-product-stock-99');
  return getFirestore(app);
}

function printCandidates(documents) {
  for (const document of documents) {
    const data = document.data();
    console.log(`  ${document.ref.path} | SKU ${data.sku ?? 'n/a'} | ${data.name ?? '(unnamed)'}`);
  }
}

async function setZeroIfStill99(db, reference) {
  return db.runTransaction(async (transaction) => {
    const current = await transaction.get(reference);
    if (!current.exists || current.get('stockQty') !== TARGET_QUANTITY) return false;
    transaction.update(reference, {
      stockQty: REPLACEMENT_QUANTITY,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
}

async function main() {
  const { write } = parseMode();
  const db = initializeFirestore();
  const snapshot = await db.collection(COLLECTION).where('stockQty', '==', TARGET_QUANTITY).get();
  const matches = snapshot.docs.filter((document) => document.get('stockQty') === TARGET_QUANTITY);

  console.log(`Firebase project: ${EXPECTED_PROJECT_ID}`);
  console.log(`Target: ${COLLECTION}.stockQty exactly ${TARGET_QUANTITY} → ${REPLACEMENT_QUANTITY}`);
  console.log(`Mode: ${write ? 'WRITE' : 'DRY RUN (pass --write to apply)'}`);
  console.log(`Matching products: ${matches.length}`);
  printCandidates(matches);

  if (!write || matches.length === 0) return;

  let updated = 0;
  let skipped = 0;
  for (let offset = 0; offset < matches.length; offset += WRITE_BATCH_SIZE) {
    const group = matches.slice(offset, offset + WRITE_BATCH_SIZE);
    const results = await Promise.all(group.map((document) => setZeroIfStill99(db, document.ref)));
    updated += results.filter(Boolean).length;
    skipped += results.filter((changed) => !changed).length;
    console.log(`Processed ${Math.min(offset + group.length, matches.length)} / ${matches.length}`);
  }

  const remaining = await db.collection(COLLECTION).where('stockQty', '==', TARGET_QUANTITY).get();
  console.log(`Updated to 0: ${updated}`);
  console.log(`Skipped because quantity changed or product was removed: ${skipped}`);
  console.log(`Still at 99 after verification: ${remaining.size}`);
  if (remaining.size) printCandidates(remaining.docs);
}

main().catch((error) => {
  console.error('Product stock reset failed.');
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

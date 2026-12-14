import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { arrayMove } from '@dnd-kit/sortable';
import { sortAdminProductTypes } from '../lib/adminProductTypeCatalog.mjs';
import { sortProductTypesByOrder, sortProductsByTypeSequence } from '../lib/productTypeOrdering.mjs';

test('product types sort by manual order then natural name without mutating the source', () => {
  const productTypes = [
    { id: 'twelve', name: 'Type 12', order: 2 },
    { id: 'ten', name: 'Type 10', order: 2 },
    { id: 'first', name: 'First', order: 0 },
    { id: 'unordered', name: 'Unordered', order: null },
  ];
  assert.deepEqual(sortAdminProductTypes(productTypes).map((item) => item.id), ['first', 'ten', 'twelve', 'unordered']);
  assert.deepEqual(productTypes.map((item) => item.id), ['twelve', 'ten', 'first', 'unordered']);
  assert.deepEqual(sortProductTypesByOrder(productTypes).map((item) => item.id), sortAdminProductTypes(productTypes).map((item) => item.id));
});

test('type sequence is deterministic for equal or missing order values across storefront lists', () => {
  const productTypes = [
    { id: 'later', name: 'Display 10', order: 4 },
    { id: 'second', name: 'Display 2', order: 4 },
    { id: 'unordered-z', name: 'z adapters', order: null },
    { id: 'unordered-a', name: 'A adapters', order: null },
    { id: 'first', name: 'Batteries', order: 0 },
  ];
  assert.deepEqual(sortProductTypesByOrder(productTypes).map((item) => item.id), [
    'first', 'second', 'later', 'unordered-a', 'unordered-z',
  ]);
});

test('model catalog products group by Admin Product Type order, then sort by natural product name', () => {
  const productTypes = [
    { id: 'batteries', name: 'Batteries', order: 0 },
    { id: 'displays', name: 'Displays', order: 1 },
    { id: 'cameras', name: 'Cameras', order: 2 },
  ];
  const products = [
    { id: 'camera', productTypeId: 'cameras', name: 'Back Camera' },
    { id: 'battery', productTypeId: 'batteries', name: 'Battery' },
    { id: 'display-10', productTypeId: 'displays', name: 'Display 10' },
    { id: 'display-2', productTypeId: 'displays', name: 'Display 2' },
  ];
  assert.deepEqual(sortProductsByTypeSequence(products, productTypes).map((product) => product.id), [
    'battery', 'display-2', 'display-10', 'camera',
  ]);
});

test('homepage product type loading preserves the Admin sequence, including types without order values', async () => {
  const source = await readFile(new URL('../lib/shopProducts.js', import.meta.url), 'utf8');
  assert.match(source, /select\('name', 'slug', 'order', 'status'\)\.get\(\)/);
  assert.match(source, /sortProductTypesByOrder\(snapshot\.docs\.filter/);
  assert.match(source, /order: Number\.isFinite\(document\.get\('order'\)\) \? document\.get\('order'\) : null/);
});

test('model-filtered catalog requests use type-sequence pagination', async () => {
  const source = await readFile(new URL('../lib/shopProducts.js', import.meta.url), 'utf8');
  assert.match(source, /if \(modelId && !productTypeId\) return getModelTypeOrderedPage/);
  assert.match(source, /sortProductsByTypeSequence\(/);
  assert.match(source, /mode: 'type-sequence', offset: nextOffset/);
});

test('dnd-kit reorder produces a complete immutable Product Type sequence', () => {
  const ids = ['batteries', 'displays', 'cameras'];
  assert.deepEqual(arrayMove(ids, 2, 0), ['cameras', 'batteries', 'displays']);
  assert.deepEqual(ids, ['batteries', 'displays', 'cameras']);
});

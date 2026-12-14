import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('collapsed product status is a separate accessible control from the accordion toggle', async () => {
  const [manager, accordion, styles] = await Promise.all([
    source('../app/admin/products/ProductsManager.js'),
    source('../app/admin/components/AdminAccordionRow.js'),
    source('../app/admin/products/products.module.css'),
  ]);
  assert.match(accordion, /trailingControl = null/);
  assert.match(accordion, /\{trailingControl\}\s*<\/div>/);
  assert.match(manager, /trailingControl=\{<div className=\{styles\.rowActions\}>/);
  assert.match(manager, /:<button type="button" className=\{styles\.statusToggle\}/);
  assert.match(manager, /aria-pressed=\{product\.status==='active'\}/);
  assert.match(manager, /toggleStatus\(product\)/);
  assert.match(manager, /\/status/);
  assert.match(manager, /aria-label=\{`Delete \$\{product\.name\}`\}/);
  assert.match(manager, /onClick=\{\(\)=>void remove\(product\)\}/);
  assert.match(manager, /title:'Delete product\?'/);
  assert.match(styles, /\.rowActions \{[^}]*width: 144px/);
  assert.doesNotMatch(manager, /marked \$\{status\}/);
  assert.doesNotMatch(manager, /Updating…/);
  assert.match(styles, /\.statusToggle \{[^}]*width: 96px/);
  assert.match(styles, /\.statusToggle:focus-visible/);
});

test('product status endpoint authorizes catalog edits and uses a transactional status-only update', async () => {
  const [route, products] = await Promise.all([
    source('../app/api/admin/products/[id]/status/route.js'),
    source('../lib/adminProducts.js'),
  ]);
  assert.match(route, /authorizeAdminMutation\(request, PERMISSIONS\.MANAGE_CATALOG\)/);
  assert.match(route, /updateAdminProductStatus\(id, await readJsonObject\(request\)\)/);
  assert.match(route, /PRIVATE_NO_STORE/);
  const statusUpdate = products.slice(products.indexOf('export async function updateAdminProductStatus'));
  assert.match(statusUpdate, /db\.runTransaction/);
  assert.match(statusUpdate, /\['active', 'inactive'\]\.includes\(status\)/);
  assert.match(statusUpdate, /input\.expectedUpdatedAt !== current\.updatedAt/);
  assert.match(statusUpdate, /const updatedAt = new Date\(\);[\s\S]*transaction\.update\(reference, \{ status, updatedAt \}\)[\s\S]*updatedAt: updatedAt\.toISOString\(\)/);
  assert.match(statusUpdate, /input\.expectedUpdatedAt !== current\.updatedAt/);
  const manager = await source('../app/admin/products/ProductsManager.js');
  assert.match(manager, /if\(error\.status===409\)\{try\{setCatalog\(await request\(ENDPOINT\)\)/);
});

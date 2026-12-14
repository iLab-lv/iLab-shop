const productTypeName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function sortProductTypesByOrder(productTypes) {
  return [...productTypes].sort((a, b) => {
    const aOrder = Number.isFinite(a.order) ? a.order : Number.POSITIVE_INFINITY;
    const bOrder = Number.isFinite(b.order) ? b.order : Number.POSITIVE_INFINITY;
    return aOrder - bOrder || productTypeName.compare(a.name, b.name) || a.id.localeCompare(b.id);
  });
}

const productName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function sortProductsByTypeSequence(products, productTypes) {
  const typeOrder = new Map(productTypes.map((type, index) => [type.id, index]));
  return [...products].sort((a, b) =>
    (typeOrder.get(a.productTypeId) ?? Number.POSITIVE_INFINITY) - (typeOrder.get(b.productTypeId) ?? Number.POSITIVE_INFINITY) ||
    productName.compare(a.name ?? '', b.name ?? '') ||
    String(a.id ?? '').localeCompare(String(b.id ?? ''), 'en', { numeric: true })
  );
}

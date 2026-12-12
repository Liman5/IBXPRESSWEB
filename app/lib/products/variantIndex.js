/**
 * IBXpress – Variantes produits : indexation (module PUR, testable).
 *
 * Aucune dépendance réseau : sert au catalogue (affichage acheteur) comme aux
 * tests unitaires. Les variantes inactives sont exclues de l'affichage.
 */

export function indexVariantsByProduct(variantRows) {
  const map = new Map();

  for (const row of variantRows ?? []) {
    if (row.is_active === false) continue;
    const productId = String(row.product_id ?? "");
    if (!productId) continue;
    if (!map.has(productId)) map.set(productId, []);

    map.get(productId).push({
      id: String(row.id),
      ...(row.image_url ? { imageUrl: row.image_url } : {}),
      sku: row.sku ?? null,
      option1Name: row.option1_name ?? null,
      option1Value: row.option1_value ?? null,
      option2Name: row.option2_name ?? null,
      option2Value: row.option2_value ?? null,
      option3Name: row.option3_name ?? null,
      option3Value: row.option3_value ?? null,
      price: row.price === null || row.price === undefined ? null : Number(row.price),
      oldPrice: row.old_price === null || row.old_price === undefined ? null : Number(row.old_price),
      stock: Number(row.stock ?? 0),
      position: Number(row.position ?? 0),
    });
  }

  for (const list of map.values()) {
    list.sort((a, b) => a.position - b.position);
  }

  return map;
}

/** Libellé lisible d'une variante : « Noir · M ». */
export function variantLabel(variant) {
  return [variant?.option1Value, variant?.option2Value, variant?.option3Value]
    .filter((value) => Boolean(value))
    .join(" · ");
}

/**
 * IBXpress – Catégories produits (serveur).
 *
 * Source unique côté serveur, alignée sur `CATEGORIES` de `app/lib/mockMarketplace.js`
 * (les mêmes valeurs sont utilisées par la vitrine, le mobile et les formulaires).
 * Sert à valider la catégorie d'un produit : aucune valeur libre n'est acceptée.
 */

export const SHOP_CATEGORIES = [
  "Electronics",
  "Fashion",
  "Cosmetics",
  "Food & Fast Food",
  "Local Products",
  "Home & Furniture",
  "Phones & Accessories",
  "Beauty & Health",
  "Groceries",
  "Sports",
  "Home & Garden",
  "Accessories",
] as const;

export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

export function isShopCategory(value: unknown): value is ShopCategory {
  return typeof value === "string" && (SHOP_CATEGORIES as readonly string[]).includes(value);
}

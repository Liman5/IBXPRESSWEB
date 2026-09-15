/**
 * IBXpress – Catégories produits (serveur).
 *
 * SOURCE DE VÉRITÉ UNIQUE : la vitrine, le formulaire vendeur, l'application
 * mobile et la validation serveur utilisent exactement ces valeurs. Le mobile ne
 * doit plus définir sa propre liste : elle est exposée par
 * `GET /api/products/categories`.
 *
 * Les libellés français servent uniquement à l'affichage ; la VALEUR envoyée au
 * serveur reste la forme canonique (« Electronics », « Fashion », …).
 */

export const SHOP_CATEGORY_OPTIONS = [
  { value: "Electronics", label: "Électronique" },
  { value: "Fashion", label: "Mode & Vêtements" },
  { value: "Cosmetics", label: "Cosmétiques" },
  { value: "Food & Fast Food", label: "Alimentation" },
  { value: "Local Products", label: "Produits locaux" },
  { value: "Home & Furniture", label: "Maison & Meubles" },
  { value: "Phones & Accessories", label: "Téléphones & Accessoires" },
  { value: "Beauty & Health", label: "Beauté & Santé" },
  { value: "Groceries", label: "Épicerie" },
  { value: "Sports", label: "Sport & Loisirs" },
  { value: "Home & Garden", label: "Maison & Jardin" },
  { value: "Accessories", label: "Accessoires" },
] as const;

export const SHOP_CATEGORIES = SHOP_CATEGORY_OPTIONS.map((option) => option.value);

export type ShopCategory = (typeof SHOP_CATEGORY_OPTIONS)[number]["value"];

/**
 * Anciennes valeurs utilisées par l'application mobile (avant l'alignement).
 * Les convertir évite de bloquer la modification des produits déjà enregistrés.
 */
const CATEGORY_ALIASES: Record<string, ShopCategory> = {
  electronique: "Electronics",
  électronique: "Electronics",
  electronics: "Electronics",
  mode: "Fashion",
  "mode & vetements": "Fashion",
  "mode & vêtements": "Fashion",
  fashion: "Fashion",
  cosmetiques: "Cosmetics",
  cosmétiques: "Cosmetics",
  cosmetics: "Cosmetics",
  alimentation: "Food & Fast Food",
  "food & fast food": "Food & Fast Food",
  "produits locaux": "Local Products",
  "local products": "Local Products",
  "maison & meubles": "Home & Furniture",
  "home & furniture": "Home & Furniture",
  "telephones & accessoires": "Phones & Accessories",
  "téléphones & accessoires": "Phones & Accessories",
  telephones: "Phones & Accessories",
  "phones & accessories": "Phones & Accessories",
  "beaute & sante": "Beauty & Health",
  "beauté & santé": "Beauty & Health",
  "beauty & health": "Beauty & Health",
  epicerie: "Groceries",
  épicerie: "Groceries",
  groceries: "Groceries",
  "sport & loisirs": "Sports",
  sport: "Sports",
  sports: "Sports",
  "maison & jardin": "Home & Garden",
  "home & garden": "Home & Garden",
  accessoires: "Accessories",
  accessories: "Accessories",
  autres: "Accessories", // « Autres » n'existe pas côté vitrine : repli sur Accessoires.
  other: "Accessories",
  others: "Accessories",
};

export function isShopCategory(value: unknown): value is ShopCategory {
  return typeof value === "string" && (SHOP_CATEGORIES as readonly string[]).includes(value);
}

/**
 * Convertit une valeur reçue vers la forme canonique.
 * Renvoie `null` si la catégorie est réellement inconnue (aucun repli silencieux
 * vers une catégorie arbitraire dans ce cas : l'utilisateur doit choisir).
 */
export function normalizeShopCategory(value: unknown): ShopCategory | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (isShopCategory(trimmed)) return trimmed;

  const key = trimmed.toLowerCase();
  if (CATEGORY_ALIASES[key]) return CATEGORY_ALIASES[key];

  // Tolérance sur les variations d'accentuation / de casse.
  const unaccented = key
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
  return CATEGORY_ALIASES[unaccented] ?? null;
}


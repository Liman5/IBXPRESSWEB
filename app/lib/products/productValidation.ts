/**
 * IBXpress – Validation serveur du formulaire produit vendeur.
 *
 * Module PUR (testable) : aucune donnée du client n'est reprise sans contrôle.
 * Le formulaire accepte des ATTRIBUTS libres et des VARIANTES (taille, couleur,
 * pointure, capacité…) : aucune catégorie n'est codée en dur ici.
 */

import { normalizeShopCategory } from "./categories";

const MAX_VARIANTS = 50;
const MAX_ATTRIBUTES = 20;
const MAX_TAGS = 15;

type Row = Record<string, unknown>;

export interface ProductVariantInput {
  sku: string | null;
  option1_name: string | null;
  option1_value: string | null;
  option2_name: string | null;
  option2_value: string | null;
  option3_name: string | null;
  option3_value: string | null;
  price: number | null;
  old_price: number | null;
  stock: number;
  is_active: boolean;
  position: number;
}

export interface ProductFields {
  name: string;
  description: string | null;
  category: string;
  subcategory: string | null;
  price: number;
  old_price: number | null;
  stock: number;
  sku: string | null;
  is_active: boolean;
  delivery_days: number | null;
  free_shipping: boolean;
  shipping_cost: number;
  /**
   * Poids unitaire en kg (facultatif). Il permet d'estimer le supplément au
   * kilo AVANT l'achat, au lieu d'annoncer un montant incomplet.
   */
  weight_kg: number | null;
  carousel_autoplay: boolean;
  tags: string[];
  attributes: Record<string, string>;
}

export interface ProductValidation {
  ok: boolean;
  errors: string[];
  value?: ProductFields;
  variants?: ProductVariantInput[];
}

function text(value: unknown, max = 500): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, max);
}

function optionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Normalise une clé d'attribut : minuscules, sans accents, espaces → `_`.
 * « Matière » devient `matiere` (les accents ne doivent pas faire perdre la valeur).
 */
export function normalizeAttributeKey(rawKey: unknown): string | null {
  if (typeof rawKey !== "string") return null;

  const key = rawKey
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 40);

  return /^[a-z0-9_]{2,40}$/.test(key) ? key : null;
}

/** Attributs : clé technique + valeur, bornés et nettoyés. */
export function sanitizeAttributes(input: unknown): Record<string, string> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return {};

  const result: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(input as Row)) {
    if (Object.keys(result).length >= MAX_ATTRIBUTES) break;
    const key = normalizeAttributeKey(rawKey);
    if (!key) continue;
    const value = text(rawValue, 120);
    if (value) result[key] = value;
  }
  return result;
}

/** Variantes : chaque ligne doit porter au moins une valeur d'option. */
export function sanitizeVariants(input: unknown): ProductVariantInput[] {
  if (!Array.isArray(input)) return [];

  const variants: ProductVariantInput[] = [];

  input.slice(0, MAX_VARIANTS).forEach((item, index) => {
    if (typeof item !== "object" || item === null) return;
    const row = item as Row;

    const option1Value = text(row.option1Value, 60);
    const option2Value = text(row.option2Value, 60);
    const option3Value = text(row.option3Value, 60);

    // Une variante sans aucune valeur d'option n'apporte rien : ignorée.
    if (!option1Value && !option2Value && !option3Value) return;

    const stock = optionalNumber(row.stock);

    variants.push({
      sku: text(row.sku, 60),
      option1_name: text(row.option1Name, 40),
      option1_value: option1Value,
      option2_name: text(row.option2Name, 40),
      option2_value: option2Value,
      option3_name: text(row.option3Name, 40),
      option3_value: option3Value,
      price: optionalNumber(row.price),
      old_price: optionalNumber(row.oldPrice),
      stock: stock !== null && stock >= 0 ? Math.trunc(stock) : 0,
      is_active: row.isActive !== false,
      position: index,
    });
  });

  return variants;
}

/** Validation complète du produit + de ses variantes. */
export function validateProductInput(payload: unknown): ProductValidation {
  if (typeof payload !== "object" || payload === null) {
    return { ok: false, errors: ["Données du produit illisibles."] };
  }

  const body = payload as Row;
  const errors: string[] = [];

  const name = text(body.name, 200);
  if (!name || name.length < 2) errors.push("Le nom du produit est requis (2 caractères minimum).");

  // La catégorie est normalisée : les anciennes valeurs en français enregistrées
  // par l'application mobile redeviennent valides (aucune donnée perdue).
  const category = normalizeShopCategory(body.category);
  if (!category) errors.push("Catégorie inconnue : choisissez une catégorie de la liste.");

  const price = optionalNumber(body.price);
  if (price === null || price <= 0) errors.push("Le prix doit être supérieur à 0.");

  const oldPrice = optionalNumber(body.oldPrice);
  if (oldPrice !== null && price !== null && oldPrice <= price) {
    errors.push("Le prix barré doit être supérieur au prix de vente.");
  }

  const shippingCost = optionalNumber(body.shippingCost);
  if (shippingCost !== null && shippingCost < 0) {
    errors.push("Les frais de livraison ne peuvent pas être négatifs.");
  }

  const deliveryDays = optionalNumber(body.deliveryDays);
  if (deliveryDays !== null && (deliveryDays < 0 || deliveryDays > 365)) {
    errors.push("Le délai de livraison doit être compris entre 0 et 365 jours.");
  }

  const stock = optionalNumber(body.stock);
  if (stock !== null && stock < 0) errors.push("Le stock ne peut pas être négatif.");

  // Poids : facultatif, mais s'il est fourni il doit être plausible — il sert
  // à calculer le supplément au kilo de la livraison.
  const weightKg = optionalNumber(body.weightKg ?? body.weight_kg);
  if (weightKg !== null && (weightKg <= 0 || weightKg > 1000)) {
    errors.push("Le poids doit être compris entre 0 et 1000 kg.");
  }

  const tags = Array.isArray(body.tags)
    ? (body.tags as unknown[])
        .map((tag) => text(tag, 30))
        .filter((tag): tag is string => Boolean(tag))
        .slice(0, MAX_TAGS)
    : [];

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    errors: [],
    value: {
      name: name as string,
      description: text(body.description, 4000),
      category: category as string,
      subcategory: text(body.subcategory, 60),
      price: price as number,
      old_price: oldPrice,
      stock: stock !== null ? Math.trunc(stock) : 0,
      sku: text(body.sku, 60),
      is_active: body.isActive !== false,
      delivery_days: deliveryDays !== null ? Math.trunc(deliveryDays) : null,
      free_shipping: body.freeShipping === true,
      shipping_cost: shippingCost ?? 0,
      weight_kg: weightKg === null ? null : Math.round(weightKg * 1000) / 1000,
      carousel_autoplay: body.carouselAutoplay !== false,
      tags,
      attributes: sanitizeAttributes(body.attributes),
    },
    variants: sanitizeVariants(body.variants),
  };
}

export interface ProductVariantView {
  id: string;
  sku: string | null;
  option1Name: string | null;
  option1Value: string | null;
  option2Name: string | null;
  option2Value: string | null;
  option3Name: string | null;
  option3Value: string | null;
  price: number | null;
  oldPrice: number | null;
  stock: number;
  isActive: boolean;
  position: number;
}

/** Ligne `product_variants` → forme utilisée par le catalogue et le vendeur. */
export function mapVariantRow(row: Row): ProductVariantView {
  return {
    id: String(row.id),
    sku: text(row.sku, 60),
    option1Name: text(row.option1_name, 40),
    option1Value: text(row.option1_value, 60),
    option2Name: text(row.option2_name, 40),
    option2Value: text(row.option2_value, 60),
    option3Name: text(row.option3_name, 40),
    option3Value: text(row.option3_value, 60),
    price: optionalNumber(row.price),
    oldPrice: optionalNumber(row.old_price),
    stock: Number(row.stock ?? 0),
    isActive: row.is_active !== false,
    position: Number(row.position ?? 0),
  };
}

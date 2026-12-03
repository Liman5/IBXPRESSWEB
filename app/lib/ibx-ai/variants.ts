/**
 * IBXpress – IBX AI : VARIANTES DE PRODUIT (tailles, couleurs, capacités…).
 *
 * RÉUTILISE la table existante `public.product_variants` (migration 38) :
 * option1/2/3_name + option1/2/3_value, price, old_price, stock, is_active, sku.
 * Aucune table parallèle, aucune structure dupliquée.
 *
 * RÈGLES TENUES ICI
 *   * le vendeur définit LIBREMENT le nom des attributs (aucun choix imposé) ;
 *   * une combinaison est unique (jamais de doublon) ;
 *   * un ajout n'efface JAMAIS les variantes existantes (sauf mode "replace") ;
 *   * stock et prix sont validés côté serveur, jamais ceux du client ;
 *   * le stock produit reste la somme des stocks de variantes actives.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../http";

/** La table gère trois attributs : la limite est explicite, jamais silencieuse. */
export const MAX_VARIANT_ATTRIBUTES = 3;
/** Plafond de combinaisons. */
export const MAX_VARIANTS = 60;
/** Plafond de valeurs par attribut. */
export const MAX_VALUES = 20;

export interface VariantAttribute {
  name: string;
  values: string[];
}

export interface VariantRow {
  id?: string;
  sku?: string | null;
  options: Record<string, string>;
  price?: number | null;
  oldPrice?: number | null;
  stock: number;
  isActive: boolean;
  position: number;
  /** Photo R2 propre à la variante (ex. la couleur). NULL = photo générale. */
  imageUrl?: string | null;
}

export interface VariantListItem extends VariantRow {
  id: string;
  label: string;
}

function clean(value: unknown, max = 40): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Normalise les attributs demandés (nom + valeurs uniques, bornés). */
export function sanitizeAttributes(input: unknown): VariantAttribute[] {
  if (!Array.isArray(input)) return [];

  const attributes: VariantAttribute[] = [];
  const seenNames = new Set<string>();

  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const name = clean((raw as { name?: unknown }).name, 24);
    if (!name) continue;

    const key = name.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);

    const values: string[] = [];
    const seenValues = new Set<string>();
    const rawValues = (raw as { values?: unknown }).values;
    if (Array.isArray(rawValues)) {
      for (const value of rawValues) {
        const cleaned = clean(value, 30);
        if (!cleaned) continue;
        const valueKey = cleaned.toLowerCase();
        if (seenValues.has(valueKey)) continue;
        seenValues.add(valueKey);
        values.push(cleaned);
        if (values.length >= MAX_VALUES) break;
      }
    }

    if (values.length === 0) continue;
    attributes.push({ name, values });
    if (attributes.length >= MAX_VARIANT_ATTRIBUTES) break;
  }

  return attributes;
}

/** Toutes les combinaisons (produit cartésien), plafonnées. */
export function buildCombinations(attributes: VariantAttribute[]): Record<string, string>[] {
  if (attributes.length === 0) return [];
  let combinations: Record<string, string>[] = [{}];

  for (const attribute of attributes) {
    const next: Record<string, string>[] = [];
    for (const combination of combinations) {
      for (const value of attribute.values) {
        next.push({ ...combination, [attribute.name]: value });
        if (next.length >= MAX_VARIANTS) break;
      }
      if (next.length >= MAX_VARIANTS) break;
    }
    combinations = next;
  }

  return combinations.slice(0, MAX_VARIANTS);
}

/** Empreinte stable d'une combinaison (sert à ne jamais dupliquer). */
export function variantSignature(options: Record<string, string>): string {
  return Object.entries(options)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name.trim().toLowerCase()}=${value.trim().toLowerCase()}`)
    .join("|");
}

/** Libellé lisible : « Taille M · Couleur Noir ». */
export function variantLabel(options: Record<string, string>): string {
  return Object.entries(options)
    .map(([name, value]) => `${name} ${value}`)
    .join(" · ");
}

/** Convertit une ligne SQL en variante exploitable par les deux clients. */
export function toVariantItem(row: Record<string, unknown>): VariantListItem {
  const options: Record<string, string> = {};
  for (let index = 1; index <= MAX_VARIANT_ATTRIBUTES; index += 1) {
    const name = clean(row[`option${index}_name`], 24);
    const value = clean(row[`option${index}_value`], 30);
    if (name && value) options[name] = value;
  }

  return {
    id: String(row.id ?? ""),
    sku: (row.sku as string | null) ?? null,
    options,
    label: variantLabel(options),
    price: row.price === null || row.price === undefined ? null : Number(row.price),
    oldPrice: row.old_price === null || row.old_price === undefined ? null : Number(row.old_price),
    stock: Math.max(0, Math.round(Number(row.stock ?? 0))),
    isActive: row.is_active !== false,
    position: Number(row.position ?? 0),
    imageUrl: (row.image_url as string | null) ?? null,
  };
}

/** Variantes d'un produit (lecture serveur, jamais depuis le client). */
export async function listProductVariants(
  supabase: SupabaseClient,
  productId: string,
): Promise<VariantListItem[]> {
  const { data, error } = await supabase
    .from("product_variants")
    .select(
      "id, sku, option1_name, option1_value, option2_name, option2_value, option3_name, option3_value, price, old_price, stock, is_active, position, image_url",
    )
    .eq("product_id", productId)
    .order("position", { ascending: true });

  if (error) {
    /* Table absente : le produit fonctionne comme un produit simple. */
    if (error.code === "42P01") return [];
    throw new HttpError(500, "Lecture des variantes impossible.");
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map(toVariantItem);
}

/**
 * Le stock du produit reste la SOMME des stocks de variantes actives.
 * Un produit SANS variante n'est jamais modifié (compatibilité totale).
 */
export async function syncProductStockFromVariants(
  supabase: SupabaseClient,
  productId: string,
  variants?: VariantListItem[],
): Promise<number | null> {
  const list = variants ?? (await listProductVariants(supabase, productId));
  if (list.length === 0) return null;

  const total = list
    .filter((item) => item.isActive)
    .reduce((sum, item) => sum + Math.max(0, item.stock), 0);

  const { error } = await supabase.from("products").update({ stock: total }).eq("id", productId);
  if (error) throw new HttpError(500, "Synchronisation du stock impossible.");
  return total;
}

/** Écrit les variantes demandées, puis renvoie l'état réellement enregistré. */
export async function applyVariantPlan(
  supabase: SupabaseClient,
  productId: string,
  attributes: VariantAttribute[],
  options: {
    mode?: "merge" | "replace";
    stockBySignature?: Record<string, number>;
    priceBySignature?: Record<string, number>;
    disableSignatures?: string[];
    /** Photo R2 par signature de combinaison (ex. la couleur choisie). */
    imageBySignature?: Record<string, string>;
  } = {},
): Promise<{ variants: VariantListItem[]; created: number; updated: number; disabled: number; totalStock: number | null }> {
  const combinations = buildCombinations(attributes);
  if (combinations.length === 0) {
    throw new HttpError(400, "Indiquez au moins un attribut avec une valeur (taille, couleur…).");
  }

  const existing = await listProductVariants(supabase, productId);
  const bySignature = new Map(existing.map((item) => [variantSignature(item.options), item]));
  const mode = options.mode === "replace" ? "replace" : "merge";
  const requested = new Set(combinations.map((combo) => variantSignature(combo)));
  const names = combinations[0] ? Object.keys(combinations[0]) : [];

  let created = 0;
  let updated = 0;

  for (let index = 0; index < combinations.length; index += 1) {
    const combo = combinations[index];
    const signature = variantSignature(combo);
    const current = bySignature.get(signature);

    const stockOverride = Number(options.stockBySignature?.[signature]);
    const priceOverride = Number(options.priceBySignature?.[signature]);
    const disabled = options.disableSignatures?.includes(signature) === true;

    const row: Record<string, unknown> = {
      product_id: productId,
      option1_name: names[0] ? clean(names[0], 24) : null,
      option1_value: names[0] ? clean(combo[names[0]], 30) : null,
      option2_name: names[1] ? clean(names[1], 24) : null,
      option2_value: names[1] ? clean(combo[names[1]], 30) : null,
      option3_name: names[2] ? clean(names[2], 24) : null,
      option3_value: names[2] ? clean(combo[names[2]], 30) : null,
      position: index,
      /* Un ajout ne remet JAMAIS le stock existant à zéro. */
      stock: Number.isFinite(stockOverride) ? Math.max(0, Math.trunc(stockOverride)) : (current?.stock ?? 0),
      is_active: !disabled,
    };

    if (Number.isFinite(priceOverride) && priceOverride > 0) row.price = Math.trunc(priceOverride);

    /* Image de variante : uniquement une URL R2 déjà hébergée. */
    const imageOverride = options.imageBySignature?.[signature];
    if (typeof imageOverride === "string" && /^https?:\/\//i.test(imageOverride)) {
      row.image_url = imageOverride;
    }

    if (current?.id) {
      const { error } = await supabase.from("product_variants").update(row).eq("id", current.id);
      if (error) throw new HttpError(500, "Mise à jour d'une variante impossible.");
      updated += 1;
    } else {
      const { error } = await supabase.from("product_variants").insert(row);
      if (error) throw new HttpError(500, "Création d'une variante impossible.");
      created += 1;
    }
  }

  /* Combinaisons non demandées : désactivées UNIQUEMENT en mode "replace". */
  let disabledCount = 0;
  if (mode === "replace") {
    for (const item of existing) {
      if (requested.has(variantSignature(item.options))) continue;
      await supabase.from("product_variants").update({ is_active: false }).eq("id", item.id);
      disabledCount += 1;
    }
  }

  const variants = await listProductVariants(supabase, productId);
  const totalStock = await syncProductStockFromVariants(supabase, productId, variants);
  return { variants, created, updated, disabled: disabledCount, totalStock };
}

/**
 * IBX AI — TAXONOMIE DU CATALOGUE.
 *
 * Une MARQUE n'est pas une CATÉGORIE : « Motorola » et « Samsung » sont des
 * marques, « Téléphone » une catégorie, « Smartphone » une sous-catégorie.
 * Ce module centralise la normalisation et la déduplication afin qu'une même
 * marque écrite « motorola », « Motorola » ou « MOTOROLA » ne crée pas trois
 * entrées différentes.
 *
 * Prérequis base : migration `132_ibx_variant_images_and_taxonomy.sql`
 * (`product_brands`, `products.brand_id`, `products.subcategory`,
 * `products.tags`). Si elle n'est pas appliquée, toutes les fonctions
 * renvoient `null`/`[]` SANS casser une publication : la taxonomie est un
 * enrichissement, jamais un blocage.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/** Slug stable : minuscules, sans accents, tirets — sert de clé d'unicité. */
export function normalizeSlug(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Nom affichable d'une marque (« motorola » → « Motorola »). */
export function displayBrandName(value: string): string {
  const cleaned = String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (cleaned.length === 0) return "";
  return cleaned
    .split(" ")
    .map((word) => (word.length === 0 ? word : word[0].toUpperCase() + word.slice(1)))
    .join(" ");
}

/**
 * Retrouve — ou crée — la marque demandée.
 *
 * La recherche se fait sur le SLUG (donc insensible à la casse et aux accents) :
 * aucun doublon possible. En cas d'erreur (migration absente), renvoie `null`.
 */
export async function resolveBrandId(
  supabase: SupabaseClient,
  rawName: string,
): Promise<string | null> {
  const name = displayBrandName(rawName);
  const slug = normalizeSlug(name);
  if (slug.length === 0) return null;

  try {
    const { data: existing } = await supabase
      .from("product_brands")
      .select("id")
      .eq("slug", slug)
      .maybeSingle();

    const found = (existing as { id?: string } | null)?.id;
    if (found) return found;

    const { data: created, error } = await supabase
      .from("product_brands")
      .insert({ name, slug })
      .select("id")
      .maybeSingle();

    if (error) {
      /* Course entre deux créations simultanées : on relit. */
      const { data: again } = await supabase
        .from("product_brands")
        .select("id")
        .eq("slug", slug)
        .maybeSingle();
      return (again as { id?: string } | null)?.id ?? null;
    }

    return (created as { id?: string } | null)?.id ?? null;
  } catch {
    /* Migration absente ou table inaccessible : la taxonomie est optionnelle. */
    return null;
  }
}

/** Sous-catégorie : texte court, propre, ou `null`. */
export function normalizeSubcategory(value: unknown): string | null {
  const cleaned = String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  return cleaned.length >= 2 ? cleaned : null;
}

/**
 * Tags de recherche : minuscules, sans doublon, bornés.
 * On retire les mots vides évidents pour ne pas polluer l'index.
 */
const STOP_WORDS = new Set(["de", "du", "des", "le", "la", "les", "un", "une", "et", "pour", "avec"]);

export function normalizeTags(input: unknown, limit = 12): string[] {
  const source = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input.split(/[,;]/)
      : [];

  const seen = new Set<string>();
  const tags: string[] = [];

  for (const entry of source) {
    const tag = String(entry ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 30);

    if (tag.length < 2 || STOP_WORDS.has(tag) || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= limit) break;
  }

  return tags;
}

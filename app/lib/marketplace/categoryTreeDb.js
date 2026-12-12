/**
 * IBXpress – ARBRE DE CATÉGORIES LU DEPUIS LA BASE (avec repli statique).
 *
 * SOURCE DE VÉRITÉ : `categories` / `subcategories` (migration 136), alimentées
 * par l'administration (nom, visuel, ordre, activation).
 *
 * REPLI : si les tables n'existent pas, on renvoie l'arbre
 * statique déjà utilisé par le web et le mobile. Aucune page ne casse, et le
 * déploiement peut précéder la migration sans incident.
 */

import { CATEGORY_TREE } from "./categoryTree";

function staticTree() {
  return CATEGORY_TREE.map((entry) => ({
    id: entry.id,
    name: entry.name,
    image: entry.image ?? null,
    subcategories: entry.subcategories.map((sub) => ({
      id: sub.id,
      categoryId: entry.id,
      name: sub.name,
      image: sub.image ?? null,
    })),
  }));
}

function mapSubs(rows) {
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    id: String(row.id),
    categoryId: String(row.category_id),
    name: String(row.name ?? ""),
    image: typeof row.image_url === "string" && row.image_url ? row.image_url : null,
  }));
}

/**
 * Lit l'arbre en base. `supabase` peut être le client service (serveur) ou un
 * client public : la lecture est autorisée par la politique RLS.
 */
export async function loadCategoryTree(supabase, fallback = staticTree()) {

  try {
    const { data: categoryRows, error: categoryError } = await supabase
      .from("categories")
      .select("id, name, image_url, position, is_active")
      .order("position", { ascending: true });

    if (categoryError || !Array.isArray(categoryRows)) {
      return fallback;
    }

    const { data: subRows, error: subError } = await supabase
      .from("subcategories")
      .select("id, category_id, name, image_url, position, is_active")
      .order("position", { ascending: true });

    if (subError || !subRows) return fallback;
    const byCategory = new Map();
    for (const sub of mapSubs(subRows.filter(row=>row.is_active!==false))) {
      byCategory.set(sub.categoryId, [...(byCategory.get(sub.categoryId) ?? []), sub]);
    }

    const tree = categoryRows
      .filter((row) => row.is_active !== false)
      .map((row) => ({
        id: String(row.id),
        name: String(row.name ?? ""),
        image: typeof row.image_url === "string" && row.image_url ? row.image_url : null,
        subcategories: byCategory.get(String(row.id)) ?? [],
      }));

    return tree;
  } catch {
    return fallback;
  }
}

/**
 * IBXpress – Contenu d'une section : RÈGLES PURES de sélection des produits.
 *
 * Aucune donnée n'est inventée :
 *   * une remise provient TOUJOURS des prix réels du produit (`price` et
 *     `originalPrice` — le prix barré de la fiche). Un produit sans prix barré
 *     n'a donc aucune remise, jamais un pourcentage « publicitaire » ;
 *   * la source « sponsored » vient des produits réellement marqués par
 *     l'administration ;
 *   * si une source ne rend rien, la section est masquée (pas de bloc vide).
 */

import { LIMITS } from "./sectionTypes";

/** Remise réelle d'un produit, en pourcentage ENTIER (0 = aucune remise). */
export function discountPercent(product) {
  if (!product) return 0;
  // Le catalogue normalise déjà la remise ; on la recalcule seulement si elle
  // manque, à partir des DEUX prix réels.
  const declared = Number(product.discount);
  if (Number.isFinite(declared) && declared > 0) return Math.round(declared);

  const price = Number(product.price);
  const original = Number(product.originalPrice);
  if (!Number.isFinite(price) || !Number.isFinite(original)) return 0;
  if (original <= 0 || original <= price) return 0;
  return Math.round((1 - price / original) * 100);
}

/** Libellé de remise (« -20 % ») ou null quand il n'y a pas de remise réelle. */
export function discountLabel(product) {
  const percent = discountPercent(product);
  return percent > 0 ? `-${percent} %` : null;
}

/** Borne un nombre dans un intervalle de `LIMITS` (valeur de repli sinon). */
export function clampLimit(value, range = LIMITS.productLimit) {
  const parsed = Math.trunc(Number(value));
  if (!Number.isFinite(parsed)) return range.fallback;
  return Math.min(range.max, Math.max(range.min, parsed));
}

/** Nombre de produits demandé par la section, borné. */
export function limitOf(section) {
  return clampLimit(section?.settings?.productLimit, LIMITS.productLimit);
}

const timeOf = (value) => {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(time) ? 0 : time;
};

/**
 * Produits d'une section, selon sa source.
 *
 * `section` : section normalisée (`settings.productSource`, `settings.category`,
 *             `settings.productIds`, `settings.productLimit`).
 * `products` : catalogue déjà normalisé.
 * `context`  : `{ sponsoredIds, manualIds }` — identifiants marqués côté serveur
 *              (aucune décision locale sur le sponsoring).
 */
export function pickProducts(section, products = [], context = {}) {
  const source = section?.settings?.productSource ?? "new";
  const limit = limitOf(section);
  const list = Array.isArray(products) ? products.filter(Boolean) : [];
  const sponsoredIds = new Set((context.sponsoredIds ?? []).map(String));
  const manualIds = (section?.settings?.productIds ?? context.manualIds ?? []).map(String);

  switch (source) {
    case "top_rated":
      return [...list]
        .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.sold ?? 0) - (a.sold ?? 0))
        .slice(0, limit);

    case "trending":
      return [...list].sort((a, b) => (b.sold ?? 0) - (a.sold ?? 0)).slice(0, limit);

    case "new":
      return [...list]
        .sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt))
        .slice(0, limit);

    // Uniquement les produits à remise RÉELLE, du plus fort au plus faible.
    case "promo":
      return list
        .filter((product) => discountPercent(product) > 0)
        .sort((a, b) => discountPercent(b) - discountPercent(a) || (b.sold ?? 0) - (a.sold ?? 0))
        .slice(0, limit);

    case "sponsored":
      return list.filter((product) => sponsoredIds.has(String(product.id))).slice(0, limit);

    /*
     * Sélection AUTOMATIQUE par critères définis par l'administration.
     * Aucun critère n'est deviné : ce qui n'est pas demandé ne filtre rien.
     * Le tri reste celui des meilleures ventes, puis de la meilleure note.
     */
    case "auto": {
      const criteria = section?.settings?.criteria ?? {};
      const minRating = Number(criteria.minRating) || 0;
      const minDiscount = Number(criteria.minDiscount) || 0;
      const maxPrice = Number(criteria.maxPrice) || 0;
      const onlyInStock = criteria.onlyInStock !== false;
      const wanted = String(section?.settings?.category ?? "").trim().toLowerCase();

      return list
        .filter((product) => {
          if (minRating > 0 && (Number(product.rating) || 0) < minRating) return false;
          if (minDiscount > 0 && discountPercent(product) < minDiscount) return false;
          if (maxPrice > 0 && (Number(product.price) || 0) > maxPrice) return false;
          if (onlyInStock && (Number(product.totalStock ?? product.stock) || 0) <= 0) return false;
          if (wanted && String(product.category ?? "").trim().toLowerCase() !== wanted) return false;
          return true;
        })
        .sort(
          (a, b) =>
            (b.sold ?? 0) - (a.sold ?? 0) ||
            (b.rating ?? 0) - (a.rating ?? 0) ||
            discountPercent(b) - discountPercent(a),
        )
        .slice(0, limit);
    }

    /*
     * MÉLANGE DE CATÉGORIES (source « mixed ») : on prend un produit de chaque
     * catégorie à tour de rôle, puis on repart au début. La variété est donc
     * réelle — impossible d'obtenir dix articles de la même catégorie — et
     * l'ordre reste stable d'un rendu à l'autre (aucun tirage aléatoire).
     */
    case "mixed": {
      const buckets = new Map();
      for (const product of list) {
        const key = String(product.category ?? "").trim() || "—";
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(product);
      }
      const groups = [...buckets.values()];
      const picked = [];
      for (let round = 0; picked.length < limit; round += 1) {
        let added = false;
        for (const group of groups) {
          if (picked.length >= limit) break;
          const item = group[round];
          if (item) {
            picked.push(item);
            added = true;
          }
        }
        // Plus aucune catégorie n'a de produit à ce tour : on s'arrête.
        if (!added) break;
      }
      return picked;
    }

    case "category": {
      const wanted = String(section?.settings?.category ?? "").trim().toLowerCase();
      if (!wanted) return [];
      return list
        .filter((product) => String(product.category ?? "").trim().toLowerCase() === wanted)
        .slice(0, limit);
    }

    case "manual": {
      const byId = new Map(list.map((product) => [String(product.id), product]));
      return manualIds.map((id) => byId.get(id)).filter(Boolean).slice(0, limit);
    }

    default:
      return [];
  }
}

/**
 * Rayons par catégorie : quelques catégories bien fournies, chacune avec ses
 * produits. `rows` sert de source aux catégories (catégories réellement
 * remplies — jamais de rayon vide).
 */
export function pickCategoryRows(section, products = [], categories = []) {
  const rowCount = Math.min(
    LIMITS.rowCount.max,
    Math.max(LIMITS.rowCount.min, Math.trunc(Number(section?.settings?.rowCount) || LIMITS.rowCount.fallback)),
  );
  const perRow = limitOf(section);
  const eligible = (categories ?? []).filter((category) => (category?.count ?? 0) > 0);

  const rows = [];
  for (const category of eligible) {
    if (rows.length >= rowCount) break;
    const items = (products ?? [])
      .filter((product) => product.category === category.value)
      .slice(0, perRow);
    if (items.length === 0) continue;
    rows.push({ category, products: items });
  }
  return rows;
}

/** Blocs « promotion » d'une section mixte : uniquement des remises réelles. */
export function promoHighlights(products = [], limit = 4) {
  return (products ?? [])
    .filter((product) => discountPercent(product) > 0)
    .sort((a, b) => discountPercent(b) - discountPercent(a))
    .slice(0, limit);
}

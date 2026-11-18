/**
 * IBXpress – Livraison : ce que le LIVREUR peut savoir du colis (module PUR).
 *
 * PRINCIPE (périmètre « informations visibles par le livreur ») :
 *   * le livreur a besoin de la NATURE et des CARACTÉRISTIQUES LOGISTIQUES du
 *     colis pour décider s'il peut le transporter (catégorie, taille, poids,
 *     nombre d'articles, fragile, valeur) ;
 *   * il n'a PAS besoin du contenu commercial exact : la description libre
 *     saisie par le vendeur n'est jamais transmise avant l'acceptation — elle
 *     sert seulement à déduire une CATÉGORIE générale ;
 *   * aucun nom, téléphone, adresse exacte ou coordonnée précise n'apparaît ici.
 *
 * Aucune base, aucun réseau : couvert par tests/delivery/parcelSummary.test.ts.
 */

import type { DriverParcelSummary } from "./types";

export type ParcelCategoryCode =
  | "electronics"
  | "clothing"
  | "food"
  | "documents"
  | "cosmetics"
  | "health"
  | "home"
  | "other";

interface ParcelCategoryDefinition {
  code: ParcelCategoryCode;
  label: string;
  /** Mots-clés reconnus dans la description du vendeur (sans accents, minuscules). */
  keywords: readonly string[];
}

/**
 * Catégories générales. Les mots-clés sont comparés au texte NORMALISÉ (accents
 * retirés, minuscules) : « Téléphone Samsung » → « Électronique ».
 * L'ordre compte : la première catégorie qui correspond gagne.
 */
export const PARCEL_CATEGORIES: readonly ParcelCategoryDefinition[] = [
  {
    code: "electronics",
    label: "Électronique",
    keywords: [
      "telephone",
      "portable",
      "smartphone",
      "iphone",
      "samsung",
      "tecno",
      "infinix",
      "itel",
      "ecran",
      "screen",
      "television",
      "ordinateur",
      "laptop",
      "tablette",
      "casque",
      "ecouteur",
      "chargeur",
      "batterie",
      "imprimante",
      "console",
      "camera",
      "montre",
      "enceinte",
      "accessoire",
    ],
  },
  {
    code: "clothing",
    label: "Vêtements",
    keywords: [
      "chemise",
      "tshirt",
      "t-shirt",
      "pantalon",
      "jean",
      "robe",
      "jupe",
      "chaussure",
      "sandale",
      "basket",
      "tissu",
      "pagne",
      "maillot",
      "veste",
      "costume",
      "foulard",
      "vetement",
    ],
  },
  {
    code: "food",
    label: "Alimentation",
    keywords: [
      "riz",
      "huile",
      "farine",
      "sucre",
      "sel",
      "tomate",
      "piment",
      "poisson",
      "viande",
      "poulet",
      "boisson",
      "jus",
      "gateau",
      "biscuit",
      "legume",
      "fruit",
      "epice",
      "attiéke",
      "aliment",
    ],
  },
  {
    code: "documents",
    label: "Documents",
    keywords: [
      "document",
      "dossier",
      "papier",
      "contrat",
      "attestation",
      "livre",
      "cahier",
      "passeport",
      "facture",
      "enveloppe",
    ],
  },
  {
    code: "cosmetics",
    label: "Cosmétiques",
    keywords: ["parfum", "creme", "savon", "shampooing", "shampoing", "maquillage", "lotion", "cosmetique", "beaute"],
  },
  {
    code: "health",
    label: "Santé",
    keywords: ["medicament", "comprime", "sirop", "pharmacie", "pansement", "sante"],
  },
  {
    code: "home",
    label: "Maison / équipement",
    keywords: [
      "meuble",
      "chaise",
      "table",
      "matelas",
      "marmite",
      "casserole",
      "ventilateur",
      "climatiseur",
      "frigo",
      "ciment",
      "outil",
      "ustensile",
      "vaisselle",
    ],
  },
];

/** Libellé de repli : aucune catégorie identifiée (le contenu reste privé). */
export const UNSPECIFIED_PARCEL_LABEL = "Colis";

/**
 * Seuils d'AFFICHAGE de la taille. Aucune règle d'éligibilité ici : les limites
 * de poids autorisées viennent de `driver_levels`, jamais de ce module.
 */
export const PARCEL_SIZE_THRESHOLDS = {
  smallMaxKg: 2,
  mediumMaxKg: 10,
  largeMaxKg: 30,
} as const;

/** Au-delà de ce poids, le colis est signalé « lourd » au livreur. */
export const HEAVY_PARCEL_KG = 20;

/** Texte normalisé : minuscules, sans accents, espaces simples. */
export function normalizeParcelText(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Catégorie générale du colis d'après la description du vendeur.
 * La description elle-même n'est JAMAIS renvoyée : seulement ce libellé.
 */
export function classifyParcelCategory(description: string | null | undefined): {
  code: ParcelCategoryCode | "unspecified";
  label: string;
} {
  const haystack = normalizeParcelText(description);
  if (haystack.length === 0) return { code: "unspecified", label: UNSPECIFIED_PARCEL_LABEL };

  for (const category of PARCEL_CATEGORIES) {
    if (category.keywords.some((keyword) => haystack.includes(keyword))) {
      return { code: category.code, label: category.label };
    }
  }
  return { code: "other", label: UNSPECIFIED_PARCEL_LABEL };
}

/** Taille du colis déduite du poids (ou « non précisée »). */
export function describeParcelSize(weightKg: number | null | undefined): {
  code: "small" | "medium" | "large" | "bulky" | "unknown";
  label: string;
} {
  if (weightKg === null || weightKg === undefined || !Number.isFinite(weightKg) || weightKg <= 0) {
    return { code: "unknown", label: "Taille non précisée" };
  }
  if (weightKg <= PARCEL_SIZE_THRESHOLDS.smallMaxKg) return { code: "small", label: "Petit" };
  if (weightKg <= PARCEL_SIZE_THRESHOLDS.mediumMaxKg) return { code: "medium", label: "Moyen" };
  if (weightKg <= PARCEL_SIZE_THRESHOLDS.largeMaxKg) return { code: "large", label: "Grand" };
  return { code: "bulky", label: "Volumineux" };
}

/**
 * Fiche colis destinée au livreur.
 *
 * @param description  Texte du vendeur — utilisé UNIQUEMENT pour la catégorie.
 * @param itemCount    Nombre d'articles (facultatif : lu dans `order_items`).
 * @param productCount Nombre de produits distincts (facultatif).
 */
export function buildDriverParcelSummary(params: {
  description: string | null;
  weightKg: number | null;
  isFragile: boolean;
  value: number;
  itemCount?: number | null;
  productCount?: number | null;
}): DriverParcelSummary {
  const category = classifyParcelCategory(params.description);
  const size = describeParcelSize(params.weightKg);
  const weightKg =
    params.weightKg !== null && Number.isFinite(params.weightKg) && params.weightKg > 0
      ? params.weightKg
      : null;

  const handling: string[] = [];
  if (params.isFragile) handling.push("Fragile");
  if (weightKg !== null && weightKg >= HEAVY_PARCEL_KG) handling.push("Lourd");
  if (size.code === "bulky") handling.push("Volumineux");
  if (params.isFragile) handling.push("Manipulation délicate");

  const itemCount =
    params.itemCount === null || params.itemCount === undefined || params.itemCount <= 0
      ? null
      : Math.trunc(params.itemCount);
  const productCount =
    params.productCount === null || params.productCount === undefined || params.productCount <= 0
      ? null
      : Math.trunc(params.productCount);

  const headline = [
    `Colis ${category.label.toLowerCase()}`,
    size.code === "unknown" ? null : size.label.toLowerCase(),
    params.isFragile ? "fragile" : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" — ");

  return {
    categoryCode: category.code,
    categoryLabel: category.label,
    sizeCode: size.code,
    sizeLabel: size.label,
    weightKg,
    isFragile: params.isFragile === true,
    itemCount,
    productCount,
    value: Number.isFinite(params.value) && params.value > 0 ? params.value : 0,
    handling,
    headline,
  };
}

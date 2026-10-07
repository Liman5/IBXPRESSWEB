/**
 * IBXpress – Recherche catalogue : filtres et pertinence (PUR, testable).
 *
 * RÈGLE DE FIABILITÉ
 *   L'IA peut comprendre une demande en langage naturel, mais elle ne FOURNIT
 *   jamais les produits : elle produit des FILTRES. Les produits viennent
 *   toujours du catalogue réel. Et si les mots-clés ne correspondent à rien, la
 *   recherche ne renvoie RIEN — jamais des produits « à peu près ».
 *
 * Ce module ne lit rien : il normalise, borne et classe. Il est donc testable
 * sans base et sans réseau.
 */

export type CatalogSort = "pertinence" | "prix_croissant" | "prix_decroissant" | "recent";

export interface CatalogSearchFilters {
  /** Mots significatifs de la demande (sans mots vides ni montants). */
  keywords: string[];
  minPrice: number | null;
  maxPrice: number | null;
  /** Catégorie visée, si elle est identifiable (nom exact du catalogue). */
  category: string | null;
  inStockOnly: boolean;
  sort: CatalogSort;
  limit: number;
}

export const SEARCH_LIMITS = {
  MAX_KEYWORDS: 8,
  MAX_KEYWORD_CHARS: 40,
  DEFAULT_LIMIT: 24,
  MAX_LIMIT: 60,
} as const;

/**
 * Mots vides et mots de « commande » : ils n'aident pas à trouver un produit.
 * Les montants et les devises sont retirés séparément.
 */
const STOP_WORDS = new Set([
  "je","j","cherche","recherche","voudrais","veux","aimerais","besoin","trouver","produit","produits",
  "article","articles","quelque","chose","des","de","du","le","la","les","un","une","l","d","pour","par",
  "avec","sans","et","ou","a","au","aux","en","sur","dans","chez","moins","plus","max","maximum","environ",
  "vers","sous","depuis","prix","pas","cher","chere","chers","cheres","svp","stp","bonjour","salut",
  "il","y","que","qui","quoi","dont","mon","ma","mes","ton","ta","tes","son","sa","ses","ce","cet","cette",
  "ces","votre","vos","notre","nos","est","sont","etre","faites","fait","voir","montre","montrez","donne",
  "donnez","vends","vendez","vend","fcfa","franc","francs","cfa","xof","euro","euros","dollar","dollars",
]);

const COMBINING_MARKS = /[\u0300-\u036f]/g;

/** Minuscules sans accents, pour comparer des mots entre eux. */
export function foldWord(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .trim();
}

export function emptyFilters(): CatalogSearchFilters {
  return {
    keywords: [],
    minPrice: null,
    maxPrice: null,
    category: null,
    inStockOnly: false,
    sort: "pertinence",
    limit: SEARCH_LIMITS.DEFAULT_LIMIT,
  };
}

/** Mot-clé utilisable (nettoyé, borné), ou `null`. */
export function normalizeKeyword(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .replace(/[%_(),\\"']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SEARCH_LIMITS.MAX_KEYWORD_CHARS);
  if (cleaned.length < 2) return null;
  return cleaned;
}

/**
 * Convertit un montant écrit à la française : « 30 000 », « 30.000 », « 30,000 »,
 * « 30000 ». Renvoie `null` si ce n'est pas un montant — jamais un 0 deviné.
 */
export function parseAmount(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? raw : null;
  if (typeof raw !== "string") return null;

  const compact = raw.replace(/[\s\u00a0\u202f]/g, "");
  if (compact.length === 0 || !/\d/.test(compact)) return null;

  const hasDot = compact.includes(".");
  const hasComma = compact.includes(",");
  let normalized = compact;

  if (hasDot && hasComma) {
    const lastDot = compact.lastIndexOf(".");
    const lastComma = compact.lastIndexOf(",");
    normalized =
      lastDot > lastComma
        ? compact.replace(/,/g, "")
        : compact.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(compact)) {
    normalized = compact.replace(/\./g, "");
  } else if (/^\d{1,3}(,\d{3})+$/.test(compact)) {
    normalized = compact.replace(/,/g, "");
  } else if (hasComma) {
    normalized = compact.replace(",", ".");
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Montant maximal exprimé dans une phrase (« moins de 30 000 FCFA »). */
export function extractMaxPriceFromText(text: string): number | null {
  const source = String(text ?? "");
  const patterns = [
    /(?:moins de|maximum|max\.?|au plus|jusqu'?[àa]|pas plus de|sous)\s*([\d][\d\s.,\u00a0]*)/i,
    /([\d][\d\s.,\u00a0]*)\s*(?:fcfa|cfa|xof|francs?)\s*(?:max|maximum)/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(source);
    if (match && match[1]) {
      const amount = parseAmount(match[1]);
      if (amount !== null && amount > 0) return amount;
    }
  }
  return null;
}

/** Mots significatifs d'une phrase, sans mots vides ni montants. */
export function extractKeywordsFromText(text: string): string[] {
  const source = String(text ?? "").replace(
    /[\d][\d\s.,\u00a0]*(?:fcfa|cfa|xof|francs?)?/gi,
    " ",
  );

  const words = source
    .split(/[^0-9A-Za-zÀ-ÿ'’-]+/)
    .map((word) => word.replace(/^['’-]+|['’-]+$/g, ""))
    .filter((word) => word.length >= 2)
    .filter((word) => !STOP_WORDS.has(foldWord(word)));

  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const word of words) {
    const key = foldWord(word);
    if (seen.has(key)) continue;
    seen.add(key);
    keywords.push(word);
    if (keywords.length >= SEARCH_LIMITS.MAX_KEYWORDS) break;
  }
  return keywords;
}

function readSort(raw: unknown): CatalogSort {
  const value = foldWord(typeof raw === "string" ? raw : "");
  if (value === "prix_croissant") return "prix_croissant";
  if (value === "prix_decroissant") return "prix_decroissant";
  if (value === "recent") return "recent";
  return "pertinence";
}

/**
 * Filtres définitifs à partir de la sortie d'un modèle (objet éventuellement
 * incomplet) et, en repli, du texte d'origine.
 *
 * Tout est BORNÉ et NETTOYÉ : une valeur farfelue est ignorée, jamais propagée
 * vers la base (un prix négatif n'existe pas, une limite énorme est ramenée au
 * plafond autorisé).
 */
export function buildSearchFilters(raw: unknown, fallbackText = ""): CatalogSearchFilters {
  const source = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};

  const keywords: string[] = [];
  const rawKeywords = Array.isArray(source.keywords)
    ? source.keywords
    : typeof source.keywords === "string"
      ? source.keywords.split(/[,\s]+/)
      : [];

  for (const value of rawKeywords) {
    const keyword = normalizeKeyword(value);
    if (!keyword) continue;
    if (keywords.some((existing) => foldWord(existing) === foldWord(keyword))) continue;
    keywords.push(keyword);
    if (keywords.length >= SEARCH_LIMITS.MAX_KEYWORDS) break;
  }

  if (keywords.length === 0 && fallbackText.length > 0) {
    keywords.push(...extractKeywordsFromText(fallbackText));
  }

  const minPrice = parseAmount(source.minPrice);
  const maxPrice = parseAmount(source.maxPrice) ?? extractMaxPriceFromText(fallbackText);

  const categoryRaw = typeof source.category === "string" ? source.category.trim() : "";
  const category = categoryRaw.length > 0 ? categoryRaw.slice(0, 60) : null;

  const limitRaw = Number(source.limit);
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.min(Math.trunc(limitRaw), SEARCH_LIMITS.MAX_LIMIT)
      : SEARCH_LIMITS.DEFAULT_LIMIT;

  return {
    keywords,
    minPrice,
    // Un « maximum » inférieur au minimum est une incohérence : on le refuse.
    maxPrice: maxPrice !== null && minPrice !== null && maxPrice < minPrice ? null : maxPrice,
    category,
    inStockOnly: source.inStockOnly === true || source.in_stock_only === true,
    sort: readSort(source.sort),
    limit,
  };
}

/** Phrase lisible décrivant la recherche réellement effectuée. */
export function describeFilters(filters: CatalogSearchFilters, currency = "FCFA"): string {
  const parts: string[] = [];

  if (filters.keywords.length > 0) parts.push(`« ${filters.keywords.join(" ")} »`);
  if (filters.category) parts.push(`catégorie ${filters.category}`);
  if (filters.maxPrice !== null) {
    parts.push(`jusqu'à ${filters.maxPrice.toLocaleString("fr-FR")} ${currency}`);
  }
  if (filters.minPrice !== null) {
    parts.push(`à partir de ${filters.minPrice.toLocaleString("fr-FR")} ${currency}`);
  }
  if (filters.inStockOnly) parts.push("en stock uniquement");

  return parts.length === 0 ? "tout le catalogue" : parts.join(", ");
}

export interface ScorableProduct {
  name: string;
  category?: string | null;
  description?: string | null;
  price?: number | null;
  stock?: number | null;
}

/**
 * Contraintes DURES : budget et disponibilité.
 *
 * Elles s'appliquent à TOUTES les recherches, y compris celle par similarité :
 * un prix ou un stock peut avoir changé depuis l'indexation, et un acheteur ne
 * doit jamais se voir proposer un produit au-dessus de son budget.
 */
export function passesHardConstraints(
  product: ScorableProduct,
  filters: CatalogSearchFilters,
): boolean {
  if (filters.inStockOnly && Number(product.stock ?? 0) <= 0) return false;
  if (filters.maxPrice !== null && Number(product.price ?? 0) > filters.maxPrice) return false;
  if (filters.minPrice !== null && Number(product.price ?? 0) < filters.minPrice) return false;
  return true;
}

/**
 * Pertinence d'un produit pour une recherche (0 = aucune correspondance).
 *
 * Tous les mots demandés doivent apparaître : un produit qui n'en satisfait qu'un
 * seul est un faux ami (ex. « chaussures » sans « nike »).
 */
export function scoreProduct(product: ScorableProduct, filters: CatalogSearchFilters): number {
  if (!passesHardConstraints(product, filters)) return 0;
  if (filters.keywords.length === 0) return 1;

  const name = foldWord(product.name ?? "");
  const category = foldWord(product.category ?? "");
  const description = foldWord(product.description ?? "").slice(0, 400);

  let score = 0;
  let matched = 0;

  for (const keyword of filters.keywords) {
    const needle = foldWord(keyword);
    if (needle.length === 0) continue;

    if (name.includes(needle)) {
      score += name.startsWith(needle) ? 4 : 3;
      matched += 1;
      continue;
    }
    if (category.includes(needle)) {
      score += 2;
      matched += 1;
      continue;
    }
    if (description.includes(needle)) {
      score += 1;
      matched += 1;
    }
  }

  if (matched === 0 || matched < filters.keywords.length) return 0;
  return score;
}

/**
 * Classe et filtre les produits.
 *
 * Les produits sans correspondance (score 0) sont ÉCARTÉS dès qu'une recherche
 * par mots-clés est demandée : mieux vaut « aucun résultat » qu'une liste de
 * produits qui n'ont rien à voir avec la demande.
 */
export function rankProducts<T extends ScorableProduct>(
  products: readonly T[],
  filters: CatalogSearchFilters,
): T[] {
  const scored = products
    .map((product, index) => ({ product, index, score: scoreProduct(product, filters) }))
    .filter((entry) => entry.score > 0);

  if (filters.sort === "prix_croissant") {
    scored.sort(
      (a, b) => Number(a.product.price ?? 0) - Number(b.product.price ?? 0) || a.index - b.index,
    );
  } else if (filters.sort === "prix_decroissant") {
    scored.sort(
      (a, b) => Number(b.product.price ?? 0) - Number(a.product.price ?? 0) || a.index - b.index,
    );
  } else if (filters.sort === "pertinence") {
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
  }

  return scored.map((entry) => entry.product);
}



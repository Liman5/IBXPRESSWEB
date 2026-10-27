/**
 * IBXpress – Vitrine de DÉMONSTRATION alimentée par fakeStoreApi.
 *
 * POURQUOI
 *   La plateforme contient encore peu de produits : impossible de juger une mise
 *   en page « grand marketplace » (grilles, rayons, promotions, bannières) sur un
 *   catalogue presque vide. On complète donc l'espace avec de VRAIS produits et
 *   de VRAIES photos — uniquement quand la base ne renvoie AUCUN produit publié.
 *
 * CE QUI EST RÉEL ET CE QUI EST DE DÉMONSTRATION (transparence totale)
 *   RÉEL, repris tel quel de fakeStoreApi :
 *     * le titre, la description, la PHOTO, la note (`rating.rate`) et le nombre
 *       d'avis (`rating.count`).
 *   DÉMONSTRATION, calculé et signalé comme tel :
 *     * le PRIX est converti en FCFA au taux fixe ci-dessous (aucun taux réel
 *       n'est appliqué : c'est une maquette) ;
 *     * la « popularité » utilisée pour les tris est le NOMBRE D'AVIS réel
 *       (fakeStoreApi ne publie pas de ventes) ;
 *     * une remise de 20 % est posée sur un produit sur trois, uniquement pour
 *       montrer l'interface des promotions.
 *
 * Aucun de ces produits n'est commandable : leur identifiant ne correspond à
 * aucune ligne en base, et la page affiche un bandeau « Vitrine de
 * démonstration ». Ils disparaissent dès qu'un produit réel est publié.
 */

export interface DemoProduct {
  id: string;
  name: string;
  title: string;
  price: number;
  originalPrice: number | null;
  currency: string;
  discount: number;
  rating: number;
  reviewCount: number;
  image: string;
  images: string[];
  category: string;
  stock: number;
  sellerId: string | null;
  description: string;
  highlights: string[];
  tags: string[];
  sold: number;
  deliveryDays: number;
  freeShipping: boolean;
  shippingCost: number;
  isActive: boolean;
  createdAt: string;
  isDemo: true;
}

const API_URL = "https://fakestoreapi.com/products";

/** Durée du cache mémoire : la maquette ne rappelle pas l'API à chaque visite. */
const CACHE_MS = 30 * 60 * 1000;

/** Délai maximal accordé à fakeStoreApi : au-delà, on garde le repli local. */
const TIMEOUT_MS = 8000;

/**
 * Taux de conversion de DÉMONSTRATION (1 USD → 600 FCFA).
 * Il ne sert qu'à afficher une maquette : aucun montant réel n'en dépend.
 */
const XOF_PER_USD = 600;

/** Remise de démonstration : un produit sur trois, pour montrer l'interface. */
const DEMO_DISCOUNT_EVERY = 3;
const DEMO_DISCOUNT_PERCENT = 20;

/**
 * fakeStoreApi ne connaît que 4 rayons : on les rattache aux catégories
 * canoniques de la plateforme (`lib/products/categories`).
 */
const CATEGORY_MAP: Record<string, string> = {
  electronics: "Electronics",
  jewelery: "Accessories",
  "men's clothing": "Fashion",
  "women's clothing": "Fashion",
};

interface RawProduct {
  id?: unknown;
  title?: unknown;
  price?: unknown;
  description?: unknown;
  category?: unknown;
  image?: unknown;
  rating?: { rate?: unknown; count?: unknown };
}

const num = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const text = (value: unknown, max = 200): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

/** Identifiant de la boutique de démonstration affectée à un produit. */
function sellerIdAt(index: number, sellerIds: string[]): string | null {
  if (sellerIds.length === 0) return null;
  return sellerIds[index % sellerIds.length];
}

/** Prix « barré » d'une remise de démonstration (null = pas de remise). */
function withDemoDiscount(index: number, price: number): number | null {
  if (index % DEMO_DISCOUNT_EVERY !== 0) return null;
  const original = Math.round(price / (1 - DEMO_DISCOUNT_PERCENT / 100));
  return original > price ? original : null;
}

/** Une ligne fakeStoreApi → produit au format de la plateforme. */
export function mapDemoProduct(
  raw: RawProduct,
  index: number,
  sellerIds: string[] = [],
): DemoProduct | null {
  const image = text(raw.image, 500);
  const title = text(raw.title, 160);
  if (!image || !title) return null;

  const price = Math.max(1, Math.round(num(raw.price, 0) * XOF_PER_USD));
  const originalPrice = withDemoDiscount(index, price);
  const reviewCount = Math.trunc(num(raw.rating?.count, 0));

  return {
    id: `demo-fs-${num(raw.id, index + 1)}`,
    name: title,
    title,
    price,
    originalPrice,
    currency: "XOF",
    discount: originalPrice ? DEMO_DISCOUNT_PERCENT : 0,
    rating: Math.round(num(raw.rating?.rate, 0) * 10) / 10,
    reviewCount,
    image,
    images: [image],
    category: CATEGORY_MAP[text(raw.category, 60).toLowerCase()] ?? "",
    stock: 25,
    sellerId: sellerIdAt(index, sellerIds),
    description: text(raw.description, 600),
    highlights: [],
    tags: ["demo", "fakestoreapi"],
    // « Ventes » de démonstration = nombre d'avis réel (aucune vente inventée).
    sold: reviewCount,
    deliveryDays: 5,
    freeShipping: false,
    shippingCost: 0,
    isActive: true,
    // Dates décroissantes : le tri « Nouveautés » reste stable entre deux appels.
    createdAt: new Date(Date.UTC(2026, 0, 20 - Math.min(index, 19))).toISOString(),
    isDemo: true,
  };
}

let cache: { at: number; products: DemoProduct[] } | null = null;

/**
 * Charge la vitrine de démonstration. Renvoie `[]` en cas d'indisponibilité :
 * l'appelant garde alors son propre repli (aucune page ne casse).
 */
export async function loadDemoCatalog(sellerIds: string[] = []): Promise<DemoProduct[]> {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_MS) return cache.products;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(API_URL, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return [];

    const rows = (await response.json()) as RawProduct[];
    if (!Array.isArray(rows)) return [];

    const products = rows
      .map((row, index) => mapDemoProduct(row, index, sellerIds))
      .filter((item): item is DemoProduct => item !== null);

    if (products.length > 0) cache = { at: now, products };
    return products;
  } catch {
    // Réseau indisponible : on renvoie un résultat vide (jamais une erreur).
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export const DEMO_CATALOG_NOTE =
  "Produits de démonstration (fakeStoreApi) : photos et notes réelles, prix convertis au taux de maquette, remises indicatives. Non commandables, et masqués dès qu'un produit réel est publié.";


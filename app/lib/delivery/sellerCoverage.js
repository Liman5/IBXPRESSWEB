/**
 * IBXpress – Couverture de livraison des vendeurs du panier (web).
 *
 * MÊME RÈGLE QUE LE MOBILE : chaque vendeur a ses propres pays desservis ;
 * un pays desservi par l'un ne l'est pas forcément par les autres. Les données
 * viennent du serveur (`GET /api/shops/{sellerId}` → `delivery`), jamais d'une
 * valeur inventée. Aucun montant n'est calculé ici.
 */

import { deliveryApiFetch } from "./clientApi";

const TTL_MS = 5 * 60 * 1000;
const cache = new Map();

/** Couverture d'un vendeur, avec repli « non configurée ». */
export async function loadSellerCoverage(sellerId) {
  const id = String(sellerId ?? "");
  if (!id) return { sellerId: id, countries: [], configured: false };

  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const fallback = { sellerId: id, countries: [], configured: false };
  try {
    const response = await deliveryApiFetch(`/api/shops/${id}`, { method: "GET" });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body?.delivery) return fallback;

    const value = {
      sellerId: id,
      countries: Array.isArray(body.delivery.countries)
        ? body.delivery.countries.map((code) => String(code).toUpperCase())
        : [],
      configured: body.delivery.configured === true,
    };
    cache.set(id, { at: Date.now(), value });
    return value;
  } catch {
    return fallback;
  }
}

/** Charge en parallèle la couverture de plusieurs vendeurs. */
export async function loadCoverages(sellerIds) {
  const ids = [...new Set((sellerIds ?? []).map((id) => String(id ?? "")).filter(Boolean))];
  return Promise.all(ids.map((id) => loadSellerCoverage(id)));
}

/** Le pays est-il desservi par cette couverture ? (aucune supposition par défaut) */
export function isCountryServed(coverage, countryCode) {
  const code = String(countryCode ?? "").toUpperCase();
  if (!coverage || !/^[A-Z]{2}$/.test(code)) return false;
  return Array.isArray(coverage.countries) && coverage.countries.includes(code);
}

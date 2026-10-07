/**
 * IBXpress – Livraison : options proposées par les vendeurs pour une destination.
 *
 * POST /api/delivery/options
 *   { items: [{ productId, quantity }], addressId }
 *   → pour chaque vendeur concerné par le panier : ses modes activés, la
 *     distance vendeur → acheteur et le prix de chacun, correctement étiqueté
 *     (« Prix fixe », « Livraison estimée », « Sur devis »).
 *
 * RÈGLES
 *   * les montants des articles sont RELUS en base (jamais fournis par le
 *     client) : ils ne servent qu'au seuil de « livraison offerte », mais un
 *     montant inventé fausserait ce seuil ;
 *   * l'adresse doit appartenir à la session : on ne calcule pas une livraison
 *     vers l'adresse d'un autre ;
 *   * aucun prix n'est décidé ici : tout vient des lignes tarifaires du vendeur.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { loadAddressForUser } from "../../../lib/addresses/addressService";
import { listDeliveryOptions, type DeliveryOptionsResult } from "../../../lib/delivery/deliveryOptionService";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * Pays choisi par le client, vendeur par vendeur (spec §6) : « TG », « BJ »…
 * Une valeur libre est ignorée plutôt que de servir à calculer une livraison
 * vers un pays que personne n'a demandé.
 */
function readCountryBySeller(value: unknown): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};

  const result: Record<string, string> = {};
  for (const [sellerId, raw] of Object.entries(value as Record<string, unknown>)) {
    const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
    if (!UUID_RE.test(sellerId) || !/^[A-Z]{2}$/.test(code)) continue;
    result[sellerId] = code;
  }
  return result;
}

function asQuantity(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(Math.max(Math.trunc(parsed), 0), 99);
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const addressId = typeof payload.addressId === "string" ? payload.addressId.trim() : "";
    if (!UUID_RE.test(addressId)) {
      return jsonError(400, "Adresse de livraison requise pour calculer la livraison.");
    }

    const address = await loadAddressForUser(supabase, addressId, user.id);
    if (!address) {
      return jsonError(403, "Cette adresse de livraison ne vous appartient pas.");
    }

    const rawItems = Array.isArray(payload.items) ? payload.items : [];
    const wanted = new Map<string, number>();
    for (const entry of rawItems) {
      const row = (entry ?? {}) as Record<string, unknown>;
      const productId = typeof row.productId === "string" ? row.productId.trim() : "";
      const quantity = asQuantity(row.quantity);
      if (!UUID_RE.test(productId) || quantity <= 0) continue;
      wanted.set(productId, (wanted.get(productId) ?? 0) + quantity);
    }

    if (wanted.size === 0) {
      // Panier vide : aucune livraison à calculer, et surtout aucun prix inventé.
      return jsonOk({
        destination: {
          lat: address.lat === null || address.lat === undefined ? null : Number(address.lat),
          lng: address.lng === null || address.lng === undefined ? null : Number(address.lng),
          city: typeof address.city === "string" ? address.city : null,
          countryCode: typeof address.country === "string" ? address.country : null,
        },
        sellers: [],
      } satisfies DeliveryOptionsResult);
    }

    // Prix des articles RELUS en base : le client ne fournit aucun montant.
    const productsRes = await supabase
      .from("products")
      .select("id, seller_id, price, weight_kg")
      .in("id", [...wanted.keys()]);

    if (productsRes.error) {
      return jsonError(500, `Articles illisibles : ${productsRes.error.message}`);
    }

    const amountBySeller: Record<string, number> = {};
    const weightBySeller: Record<string, number | null> = {};
    const productIdsBySeller: Record<string, string[]> = {};
    const sellerIds = new Set<string>();

    for (const row of (productsRes.data ?? []) as Record<string, unknown>[]) {
      const sellerId = String(row.seller_id ?? "");
      if (sellerId.length === 0) continue;
      const quantity = wanted.get(String(row.id)) ?? 0;
      const price = Number(row.price ?? 0);
      const weight =
        row.weight_kg === null || row.weight_kg === undefined ? null : Number(row.weight_kg);

      sellerIds.add(sellerId);
      // Les produits de chaque vendeur : le panier regroupe l'affichage par vendeur.
      productIdsBySeller[sellerId] = [...(productIdsBySeller[sellerId] ?? []), String(row.id)];
      amountBySeller[sellerId] = (amountBySeller[sellerId] ?? 0) + price * quantity;

      // Le poids ne peut être estimé que si TOUS les articles du vendeur sont
      // pesés : sinon on préfère ne rien annoncer plutôt qu'un poids partiel.
      if (weight === null || !Number.isFinite(weight) || weight <= 0) {
        weightBySeller[sellerId] = null;
      } else if (weightBySeller[sellerId] !== null) {
        weightBySeller[sellerId] = (weightBySeller[sellerId] ?? 0) + weight * quantity;
      }
    }

    const result = await listDeliveryOptions(supabase, {
      sellerIds: [...sellerIds],
      destination: {
        lat: address.lat === null || address.lat === undefined ? null : Number(address.lat),
        lng: address.lng === null || address.lng === undefined ? null : Number(address.lng),
        city: typeof address.city === "string" ? address.city : null,
        countryCode: typeof address.country === "string" ? address.country : null,
      },
      productAmountBySeller: amountBySeller,
      productIdsBySeller,
      // Le pays de livraison choisi par le client, s'il en a choisi un.
      countryCodeBySeller: readCountryBySeller(payload.countryBySeller),
      weightKgBySeller: weightBySeller,
      weightKg: null,
      parcelValue: null,
    });

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}

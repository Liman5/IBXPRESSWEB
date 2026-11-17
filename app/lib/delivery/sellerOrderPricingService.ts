/**
 * IBXpress – Livraison : prix par mode pour une commande du VENDEUR (SERVEUR).
 *
 * POURQUOI CE MODULE
 * Le formulaire d'expédition ne doit plus demander un prix de livraison : le
 * système le connaît déjà. Il vient de la GRILLE DU VENDEUR (`delivery_rates` :
 * forfait, zone ou distance, par mode) et se calcule avec le MÊME service que le
 * panier (`listDeliveryOptions`) — donc aucun deuxième barème, aucune divergence
 * entre ce que le client a vu et ce que le vendeur voit.
 *
 * États possibles d'un mode :
 *   * `fixed`     → prix certain, affiché et confirmable immédiatement ;
 *   * `estimated` → estimation (distance) : ne vaut pas engagement ;
 *   * `quote`     → aucun tarif ne couvre ce mode : « à définir dans le chat ».
 *
 * SÉCURITÉ : l'autorisation est vérifiée par objet (le vendeur doit avoir au
 * moins une ligne dans la commande). Aucun identifiant ne vient du client.
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import { DELIVERY_MODE_LABELS, type DeliveryMode } from "./constants";
import { listDeliveryOptions } from "./deliveryOptionService";
import { asNullableString, asNumber, asString, type DbRow } from "./mappers";
import type { ServiceClient } from "./missionService";
import type { SellerModePrice, SellerOrderPricing } from "./types";

function round(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/**
 * Prix de chaque mode pour UNE commande du vendeur connecté.
 *
 * Renvoie aussi ce que le client a déjà réglé (`paid`) et le verrou
 * (`locked` = commande payée) : l'écran n'a plus rien à deviner.
 */
export async function getSellerOrderPricing(
  supabase: ServiceClient,
  sellerId: string,
  orderId: string,
): Promise<SellerOrderPricing> {
  /* 1. Autorisation par objet : cette commande doit contenir SES articles. */
  const itemsRes = await supabase
    .from("order_items")
    .select("product_id, quantity, unit_price")
    .eq("order_id", orderId)
    .eq("seller_id", sellerId);
  assertDbOk(itemsRes.error, "order_items");

  const items = (itemsRes.data ?? []) as DbRow[];
  if (items.length === 0) {
    throw new HttpError(403, "Cette commande ne contient aucun de vos articles.");
  }

  /* 2. Commande : devise, adresse de livraison et état de paiement. */
  const orderRes = await supabase
    .from("orders")
    .select("id, address_id, currency, payment_status")
    .eq("id", orderId)
    .maybeSingle();
  assertDbOk(orderRes.error, "orders");

  const order = orderRes.data as DbRow | null;
  if (!order) throw new HttpError(404, "Commande introuvable.");

  const productAmount = round(
    items.reduce(
      (total, row) => total + (asNumber(row.unit_price) ?? 0) * (Number(row.quantity) || 0),
      0,
    ),
  );
  const productIds = [
    ...new Set(items.map((row) => asString(row.product_id)).filter((id) => id.length > 0)),
  ];

  /* 3. Poids total : lu au catalogue. Un seul article non pesé ⇒ pas de poids
   *    partiel présenté comme complet (même règle que le panier). */
  let weightKg: number | null = null;
  if (productIds.length > 0) {
    const productsRes = await supabase
      .from("products")
      .select("id, weight_kg")
      .in("id", productIds);

    if (!productsRes.error) {
      const quantityByProduct = new Map<string, number>();
      for (const row of items) {
        const id = asString(row.product_id);
        quantityByProduct.set(id, (quantityByProduct.get(id) ?? 0) + (Number(row.quantity) || 0));
      }

      let totalWeight = 0;
      let incomplete = false;
      for (const row of (productsRes.data ?? []) as DbRow[]) {
        const weight = asNumber(row.weight_kg);
        const quantity = quantityByProduct.get(asString(row.id)) ?? 0;
        if (weight === null || weight <= 0) {
          incomplete = true;
          continue;
        }
        totalWeight += weight * quantity;
      }
      weightKg = incomplete ? null : round(totalWeight);
    }
  }

  /* 4. Destination réelle de la commande (jamais saisie par le client ici). */
  const addressId = asNullableString(order.address_id);
  let address: DbRow | null = null;
  if (addressId) {
    const addressRes = await supabase
      .from("addresses")
      .select("lat, lng, city, country")
      .eq("id", addressId)
      .maybeSingle();
    if (!addressRes.error) address = (addressRes.data as DbRow | null) ?? null;
  }

  const destination = {
    lat: address ? asNumber(address.lat) : null,
    lng: address ? asNumber(address.lng) : null,
    city: address ? asNullableString(address.city) : null,
    countryCode: address ? asNullableString(address.country) : null,
  };

  /* 5. Choix déjà enregistré par le client (mode + montant + zone). */
  const deliveryRes = await supabase
    .from("order_deliveries")
    .select("mode, amount, currency, status, selected_zone_id")
    .eq("order_id", orderId)
    .eq("seller_id", sellerId)
    .maybeSingle();

  const delivery = deliveryRes.error ? null : ((deliveryRes.data as DbRow | null) ?? null);

  /* 6. Prix par mode : MÊME service que le panier (grille du vendeur). */
  const { sellers } = await listDeliveryOptions(supabase, {
    sellerIds: [sellerId],
    destination,
    productAmountBySeller: { [sellerId]: productAmount },
    productIdsBySeller: { [sellerId]: productIds },
    countryCodeBySeller: { [sellerId]: destination.countryCode },
    weightKgBySeller: { [sellerId]: weightKg },
    zoneIdBySeller: {
      [sellerId]: delivery ? asNullableString(delivery.selected_zone_id) : null,
    },
  });

  const seller = sellers.find((entry) => entry.sellerId === sellerId) ?? null;

  const prices: SellerModePrice[] = (seller?.options ?? []).map((option) => ({
    mode: option.mode,
    label:
      option.customerLabel ||
      DELIVERY_MODE_LABELS[option.mode as DeliveryMode] ||
      String(option.mode),
    amount: option.amount === null ? null : round(option.amount),
    currency: option.currency,
    priceKind: option.priceKind,
    available: option.available,
    details: option.details,
  }));

  return {
    orderId,
    currency: asString(order.currency, "XOF"),
    productAmount,
    clientMode: delivery ? asNullableString(delivery.mode) : null,
    paid: delivery
      ? {
          mode: asNullableString(delivery.mode),
          amount: asNumber(delivery.amount),
          currency: asNullableString(delivery.currency),
          status: asNullableString(delivery.status),
        }
      : null,
    prices,
    /**
     * « Une fois que le client a payé, le prix de livraison est verrouillé. »
     * `cod_pending` et `written_off` ne sont PAS des paiements : la livraison
     * peut encore être chiffrée (le livreur encaisse à la remise).
     */
    locked: asString(order.payment_status, "") === "paid",
  };
}


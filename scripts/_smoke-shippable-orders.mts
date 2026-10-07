/**
 * Vérification en LECTURE SEULE de la liste des commandes à expédier d'un
 * vendeur (ce que renvoie GET /api/delivery/seller/orders).
 *
 * Usage : npx tsx scripts/_smoke-shippable-orders.mts [sellerId]
 */

import { readFileSync } from "node:fs";

function loadEnv(): void {
  const content = readFileSync(".env.local", "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    if (!process.env[line.slice(0, separator)]) {
      process.env[line.slice(0, separator)] = line.slice(separator + 1);
    }
  }
}

async function main(): Promise<void> {
  loadEnv();

  const sellerId = process.argv[2] ?? "9ca2fde2-31e8-401f-ab7a-55a4df0d7871";

  const { createServiceClient } = await import("../app/lib/supabaseServer");
  const { listSellerShippableOrders } = await import(
    "../app/lib/delivery/sellerOrderService"
  );

  const supabase = createServiceClient();
  const orders = await listSellerShippableOrders(supabase, sellerId);

  console.log(
    JSON.stringify(
      {
        vendeur: sellerId,
        commandes: orders.length,
        detail: orders.map((order) => ({
          commande: order.orderId,
          statut: order.status,
          montantVendeur: `${order.sellerAmount} ${order.currency}`,
          colis: order.parcelDescription,
          livraison: `${order.dropoff.address}, ${order.dropoff.city ?? "?"} (${order.dropoff.countryCode})`,
          destinataire: order.dropoff.contactName,
          expeditionExistante: order.missionId
            ? { id: order.missionId, statut: order.missionStatus }
            : null,
        })),
      },
      null,
      2,
    ),
  );
}

void main();

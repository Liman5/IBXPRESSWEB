/**
 * Vérification en LECTURE SEULE de l'écran « Commandes » de l'administration :
 * reproduit exactement ce que renvoie GET /api/admin/orders (service + agrégats).
 *
 * Usage : npx tsx scripts/_smoke-admin-orders.mts [status] [recherche]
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

  const { createServiceClient } = await import("../app/lib/supabaseServer");
  const { listOrdersForAdmin } = await import("../app/lib/admin/adminOrderService");

  const supabase = createServiceClient();
  const result = await listOrdersForAdmin(supabase, {
    status: process.argv[2] ?? null,
    search: process.argv[3] ?? null,
  });

  console.log(
    JSON.stringify(
      {
        indicateurs: result.stats,
        commandes: result.orders.map((order) => ({
          reference: order.reference,
          statut: order.status,
          montant: `${order.totalAmount} ${order.currency}`,
          acheteur: order.buyer.fullName ?? order.buyer.email ?? "—",
          livraison: order.dropoff
            ? `${order.dropoff.address}, ${order.dropoff.city ?? "?"}`
            : "aucune adresse",
          articles: order.items.map(
            (item) => `${item.quantity}× ${item.productName} (${item.sellerName ?? "vendeur ?"})`,
          ),
          expeditions: order.missions.map(
            (mission) => `${mission.status}${mission.driverName ? ` · ${mission.driverName}` : ""}`,
          ),
        })),
      },
      null,
      2,
    ),
  );
}

void main();

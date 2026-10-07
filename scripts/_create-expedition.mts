/**
 * IBXpress – Livraison : crée puis confirme l'expédition d'une commande en
 * passant EXACTEMENT par les services du domaine (mêmes règles que l'interface
 * vendeur : tarif calculé par le serveur, point de collecte du vendeur, journal
 * d'événements, contrôle d'éligibilité du livreur).
 *
 * Aucune donnée de colis n'est inventée : contenu et valeur viennent des lignes
 * de commande, adresse de livraison reprise de la commande.
 *
 * Usage : npx tsx scripts/_create-expedition.mts <orderId> [driverId]
 */

import { readFileSync } from "node:fs";

function loadEnv(): void {
  const content = readFileSync(".env.local", "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator);
    const value = line.slice(separator + 1);
    if (!process.env[key]) process.env[key] = value;
  }
}

async function main(): Promise<void> {
  loadEnv();

  const orderId = process.argv[2];
  if (!orderId) {
    throw new Error(
      "orderId requis : npx tsx scripts/_create-expedition.mts <orderId> [driverId]",
    );
  }
  const driverId = process.argv[3] ?? "c99c91f4-e4dc-4c46-a7b2-173989b4b926";

  const { createServiceClient } = await import("../app/lib/supabaseServer");
  const { createMission, confirmMission, loadMission } = await import(
    "../app/lib/delivery/missionService"
  );
  const { listDriverMissions } = await import("../app/lib/delivery/driverMissionService");
  const { MISSION_ACTORS } = await import("../app/lib/delivery/missionPermissions");
  const { DELIVERY_MODES } = await import("../app/lib/delivery/constants");

  const supabase = createServiceClient();

  // ── 1. Commande, lignes, vendeur, adresse de livraison (lecture) ──────────
  const orderRes = await supabase
    .from("orders")
    .select("id, user_id, status, address_id")
    .eq("id", orderId)
    .maybeSingle();
  if (orderRes.error) throw new Error(orderRes.error.message);
  if (!orderRes.data) throw new Error("Commande introuvable.");
  const order = orderRes.data;

  const itemsRes = await supabase
    .from("order_items")
    .select("product_id, product_name, quantity, unit_price, seller_id")
    .eq("order_id", orderId);
  if (itemsRes.error) throw new Error(itemsRes.error.message);
  const items = (itemsRes.data ?? []) as Array<Record<string, unknown>>;
  if (items.length === 0) throw new Error("Commande sans article.");

  const sellerId = items[0].seller_id ? String(items[0].seller_id) : null;
  if (!sellerId) throw new Error("Vendeur introuvable sur les lignes de commande.");

  const sellerRes = await supabase
    .from("seller_profiles")
    .select("id, user_id, shop_name")
    .eq("id", sellerId)
    .maybeSingle();
  if (sellerRes.error) throw new Error(sellerRes.error.message);
  const sellerUserId = String(sellerRes.data?.user_id ?? "");

  const addressRes = await supabase
    .from("addresses")
    .select("*")
    .eq("id", String(order.address_id))
    .maybeSingle();
  if (addressRes.error) throw new Error(addressRes.error.message);
  const address = addressRes.data as Record<string, unknown> | null;
  if (!address) throw new Error("Adresse de livraison de la commande introuvable.");

  const parcelValue = items.reduce(
    (total, item) => total + Number(item.unit_price) * Number(item.quantity),
    0,
  );
  const description = items
    .map((item) => String(item.product_name ?? ""))
    .filter((name) => name.length > 0)
    .join(", ");

  console.log(
    JSON.stringify(
      {
        etape: "lecture",
        commande: { id: order.id, statut: order.status },
        vendeur: { id: sellerId, user_id: sellerUserId, boutique: sellerRes.data?.shop_name },
        colis: { description, valeur: parcelValue },
        livraison: {
          adresse: address.street,
          ville: address.city,
          pays: address.country,
          contact: address.contact_name,
          telephone: address.contact_phone,
        },
      },
      null,
      2,
    ),
  );

  // ── 2. Création de l'expédition (règles serveur identiques à l'interface) ─
  const mission = await createMission(supabase, {
    actorType: MISSION_ACTORS.SELLER,
    actorId: sellerUserId,
    isAdmin: false,
    input: {
      orderId,
      sellerId,
      mode: DELIVERY_MODES.IBXPRESS_DRIVER,
      zoneId: null,
      rateId: null,
      pickupPointId: null,
      parcel: {
        description: description.length > 0 ? description : null,
        value: parcelValue,
        weightKg: null,
        isFragile: false,
      },
      dropoff: {
        address: String(address.street ?? ""),
        city: address.city === null ? null : String(address.city),
        countryCode: String(address.country ?? "TG"),
        lat: address.lat === null ? null : Number(address.lat),
        lng: address.lng === null ? null : Number(address.lng),
        instructions: null,
        contactName: address.contact_name === null ? null : String(address.contact_name),
        contactPhone: address.contact_phone === null ? null : String(address.contact_phone),
      },
    },
  });

  console.log(
    JSON.stringify(
      {
        etape: "creation",
        mission: {
          id: mission.id,
          statut: mission.status,
          mode: mission.mode,
          collecte: `${mission.pickup.address} (${mission.pickup.city})`,
          livraison: `${mission.dropoff.address} (${mission.dropoff.city})`,
          fraisLivraison: mission.pricing.deliveryFee,
          partLivreur: mission.pricing.driverAmount,
          devise: mission.pricing.currency,
          surDevis: mission.pricing.requiresQuote,
        },
      },
      null,
      2,
    ),
  );

  // ── 3. Confirmation → la mission entre dans le pool des livreurs ──────────
  const confirmed =
    mission.status === "created" && !mission.pricing.requiresQuote
      ? await confirmMission(supabase, {
          mission,
          actorType: MISSION_ACTORS.SELLER,
          actorId: sellerUserId,
        })
      : ((await loadMission(supabase, mission.id)) ?? mission);

  console.log(
    JSON.stringify(
      {
        etape: "confirmation",
        statut: confirmed.status,
        surDevis: confirmed.pricing.requiresQuote,
      },
      null,
      2,
    ),
  );

  // ── 4. Ce que voit désormais le livreur (source de vérité = le serveur) ───
  const driverView = await listDriverMissions(supabase, driverId);
  const openInDb = await supabase
    .from("delivery_orders")
    .select("id", { count: "exact", head: true })
    .eq("status", "waiting_for_driver");

  console.log(
    JSON.stringify(
      {
        etape: "vueLivreur",
        missionsOuvertesEnBase: openInDb.count ?? 0,
        missionsDisponibles: driverView.available.map((view) => ({
          missionId: view.mission.id,
          commande: view.mission.orderId,
          statut: view.mission.status,
          remuneration: view.payoutAmount,
        })),
        missionsActives: driverView.active.length,
        ecartees: driverView.rejectedCount,
        motifsEcartement: driverView.rejectedReasons,
      },
      null,
      2,
    ),
  );
}

void main();

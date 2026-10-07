/**
 * IBXpress – Livraison : reproduction COMPLÈTE du parcours de collecte, sur la
 * 2e commande en attente, afin d'obtenir le message d'erreur SQL exact du
 * chemin « code de collecte correct » (celui qui répond 500 en production).
 *
 * Le script ne touche PAS à la mission déjà en cours du livreur : il déroule un
 * second parcours complet (création → confirmation → acceptation → en route →
 * arrivée → code correct) et affiche le résultat brut de la RPC.
 *
 * Usage : npx tsx scripts/_e2e-pickup.mts <orderId>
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

const DRIVER_ID = "c99c91f4-e4dc-4c46-a7b2-173989b4b926";

async function main(): Promise<void> {
  loadEnv();

  const orderId = process.argv[2];
  if (!orderId) throw new Error("Usage : npx tsx scripts/_e2e-pickup.mts <orderId>");

  const { createServiceClient } = await import("../app/lib/supabaseServer");
  const { createMission, confirmMission, applyMissionTransition } = await import(
    "../app/lib/delivery/missionService"
  );
  const { acceptDriverMission } = await import("../app/lib/delivery/driverMissionService");
  const { issuePickupCode, loadPickupCode } = await import("../app/lib/delivery/pickupService");
  const { MISSION_ACTORS } = await import("../app/lib/delivery/missionPermissions");
  const { DELIVERY_EVENT_TYPES, DELIVERY_MODES, DELIVERY_STATUS } = await import(
    "../app/lib/delivery/constants"
  );
  const { CODE_PURPOSES } = await import("../app/lib/delivery/codePolicy");
  const { hashDeliveryCode } = await import("../app/lib/delivery/deliveryCodeCrypto");

  const supabase = createServiceClient();

  // ── 1. Commande, vendeur, adresse ────────────────────────────────────────
  const orderRes = await supabase
    .from("orders")
    .select("id, status, address_id")
    .eq("id", orderId)
    .maybeSingle();
  if (orderRes.error) throw new Error(orderRes.error.message);
  if (!orderRes.data) throw new Error("Commande introuvable.");

  const itemsRes = await supabase
    .from("order_items")
    .select("seller_id, product_name, quantity, unit_price")
    .eq("order_id", orderId);
  if (itemsRes.error) throw new Error(itemsRes.error.message);
  const items = (itemsRes.data ?? []) as Array<Record<string, unknown>>;
  const sellerId = String(items[0]?.seller_id ?? "");

  const sellerRes = await supabase
    .from("seller_profiles")
    .select("user_id")
    .eq("id", sellerId)
    .maybeSingle();
  const sellerUserId = String(sellerRes.data?.user_id ?? "");

  const addressRes = await supabase
    .from("addresses")
    .select("*")
    .eq("id", String(orderRes.data.address_id))
    .maybeSingle();
  const address = addressRes.data as Record<string, unknown>;

  const parcelValue = items.reduce(
    (total, item) => total + Number(item.unit_price) * Number(item.quantity),
    0,
  );

  // ── 2. Expédition + confirmation ─────────────────────────────────────────
  const created = await createMission(supabase, {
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
        description: String(items[0]?.product_name ?? ""),
        value: parcelValue,
        weightKg: null,
        isFragile: false,
      },
      dropoff: {
        address: String(address.street ?? ""),
        city: address.city === null ? null : String(address.city),
        countryCode: String(address.country ?? "TG"),
        lat: null,
        lng: null,
        instructions: null,
        contactName: null,
        contactPhone: null,
      },
    },
  });

  const confirmed = await confirmMission(supabase, {
    mission: created,
    actorType: MISSION_ACTORS.SELLER,
    actorId: sellerUserId,
  });
  console.log(
    JSON.stringify({ etape: "expedition", id: confirmed.id, statut: confirmed.status }, null, 2),
  );

  // ── 3. Le livreur accepte, puis progresse ────────────────────────────────
  const accepted = await acceptDriverMission(supabase, {
    missionId: confirmed.id,
    driverId: DRIVER_ID,
  });
  await issuePickupCode(supabase, { mission: accepted, actorId: null, reissue: false });

  let mission = accepted;
  for (const step of [
    {
      to: DELIVERY_STATUS.DRIVER_EN_ROUTE_TO_PICKUP,
      event: DELIVERY_EVENT_TYPES.DRIVER_EN_ROUTE,
    },
    {
      to: DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP,
      event: DELIVERY_EVENT_TYPES.DRIVER_ARRIVED_PICKUP,
    },
  ]) {
    mission = await applyMissionTransition(supabase, {
      missionId: mission.id,
      expectedStatus: mission.status,
      newStatus: step.to,
      eventType: step.event,
      actorType: "driver",
      actorId: null,
      metadata: { e2e: true },
    });
  }
  console.log(JSON.stringify({ etape: "progression", statut: mission.status }, null, 2));

  // ── 4. Code réel, puis appel de la MÊME RPC que l'API ────────────────────
  const code = await loadPickupCode(supabase, mission.id, true);
  if (!code?.code) throw new Error("Aucun code de collecte émis.");

  const rpc = await supabase.rpc("delivery_verify_code", {
    p_delivery_id: mission.id,
    p_purpose: CODE_PURPOSES.PICKUP,
    p_submitted_hash: hashDeliveryCode(code.code),
    p_expected_status: mission.status,
    p_new_status: DELIVERY_STATUS.PICKED_UP,
    p_event_type: DELIVERY_EVENT_TYPES.PACKAGE_PICKED_UP,
    p_intermediate_status: DELIVERY_STATUS.PICKUP_VERIFICATION,
    p_intermediate_event: DELIVERY_EVENT_TYPES.PICKUP_CONFIRMED,
    p_actor_type: "driver",
    p_actor_id: null,
    p_metadata: { driverId: DRIVER_ID, e2e: true },
  });

  console.log(
    JSON.stringify(
      {
        etape: "verification",
        erreurSql: rpc.error ? rpc.error.message : null,
        codeErreur: rpc.error ? ((rpc.error as { code?: string }).code ?? null) : null,
        reponse: rpc.data ?? null,
      },
      null,
      2,
    ),
  );
}

void main();

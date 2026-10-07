/**
 * IBXpress – Livraison : rattrapage des POSITIONS de livraison manquantes.
 *
 * Les expéditions créées depuis le panneau vendeur avant le correctif
 * `completeDropoffFromAddress` ont `dropoff_lat/lng = NULL` : le livreur n'a
 * alors ni itinéraire ni distance. Ce script reprend la position exacte de
 * l'adresse enregistrée par l'acheteur (`orders.address_id` → `addresses`).
 *
 * LECTURE SEULE par défaut ; `--apply` écrit.
 *   npx tsx scripts/_backfill-dropoff-points.mts            → liste seulement
 *   npx tsx scripts/_backfill-dropoff-points.mts --apply    → écrit
 *
 * Garanties :
 *   * seules les missions SANS coordonnées sont touchées (jamais d'écrasement) ;
 *   * le texte des adresses n'est jamais modifié ;
 *   * une adresse absente ou sans position est signalée, pas inventée.
 */

import { readFileSync } from "node:fs";

function loadEnv(): void {
  const content = readFileSync(".env.local", "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const at = line.indexOf("=");
    if (at <= 0) continue;
    const key = line.slice(0, at);
    if (!process.env[key]) process.env[key] = line.slice(at + 1);
  }
}

async function main(): Promise<void> {
  loadEnv();
  const apply = process.argv.includes("--apply");

  const { createServiceClient } = await import("../app/lib/supabaseServer");
  // Même conversion que le service (testée) : `Number(null)` vaut 0, une
  // position absente ne doit JAMAIS devenir (0, 0).
  const { toCoordinate } = await import("../app/lib/delivery/missionMappers");
  const db = createServiceClient();

  const missionsRes = await db
    .from("delivery_orders")
    .select("id, order_id, status, dropoff_address, dropoff_lat, dropoff_lng")
    .is("dropoff_lat", null)
    .order("created_at", { ascending: false });

  if (missionsRes.error) {
    console.error("Lecture impossible :", missionsRes.error.message);
    process.exitCode = 1;
    return;
  }

  const missions = missionsRes.data ?? [];
  console.log(`Missions sans position de livraison : ${missions.length}`);

  let updated = 0;
  let withoutAddress = 0;

  for (const mission of missions) {
    const orderRes = await db
      .from("orders")
      .select("id, address_id")
      .eq("id", mission.order_id)
      .maybeSingle();

    const addressId = typeof orderRes.data?.address_id === "string" ? orderRes.data.address_id : null;
    if (!addressId) {
      withoutAddress += 1;
      console.log(`  ${String(mission.id).slice(0, 8)} · ${mission.dropoff_address} · SKIP (aucune adresse de commande)`);
      continue;
    }

    const addressRes = await db
      .from("addresses")
      .select("lat, lng, formatted_address, accuracy_m")
      .eq("id", addressId)
      .maybeSingle();

    const lat = toCoordinate(addressRes.data?.lat);
    const lng = toCoordinate(addressRes.data?.lng);

    // (0, 0) est une SENTINELLE : position jamais mesurée. L'écrire enverrait le
    // livreur au large du golfe de Guinée — pire que l'absence de position.
    const isNullIsland = lat === 0 && lng === 0;

    if (lat === null || lng === null || isNullIsland) {
      withoutAddress += 1;
      console.log(
        `  ${String(mission.id).slice(0, 8)} · ${mission.dropoff_address} · SKIP ` +
          (isNullIsland
            ? "(adresse à position nulle 0,0 — à corriger par l'acheteur)"
            : "(adresse sans position)"),
      );
      continue;
    }

    if (!apply) {
      console.log(`  ${String(mission.id).slice(0, 8)} · ${mission.dropoff_address} → ${lat}, ${lng}  [à écrire]`);
      continue;
    }

    const update = await db
      .from("delivery_orders")
      .update({ dropoff_lat: lat, dropoff_lng: lng })
      .eq("id", mission.id)
      .is("dropoff_lat", null);

    if (update.error) {
      console.error(`  ${String(mission.id).slice(0, 8)} · ÉCHEC : ${update.error.message}`);
      process.exitCode = 1;
      continue;
    }

    updated += 1;
    console.log(`  ${String(mission.id).slice(0, 8)} · ${mission.dropoff_address} → ${lat}, ${lng}  ✓`);
  }

  console.log(
    apply
      ? `\nMissions mises à jour : ${updated} · ignorées : ${withoutAddress}`
      : `\nLecture seule. Relancez avec --apply pour écrire (${missions.length - withoutAddress} mission(s)).`,
  );
}

await main();

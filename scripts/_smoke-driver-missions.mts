/**
 * Vérification en LECTURE SEULE de l'espace livreur : reproduit exactement ce que
 * renvoie /api/delivery/driver/missions pour un livreur donné.
 *
 * Usage : npx tsx scripts/_smoke-driver-missions.mts [driverId]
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

  const driverId = process.argv[2] ?? "c99c91f4-e4dc-4c46-a7b2-173989b4b926";

  const { createServiceClient } = await import("../app/lib/supabaseServer");
  const { listDriverMissions } = await import("../app/lib/delivery/driverMissionService");

  const supabase = createServiceClient();

  // 1. Combien de missions ouvertes existent réellement (toutes zones/villes) ?
  const open = await supabase
    .from("delivery_orders")
    .select("id, status", { count: "exact", head: true })
    .eq("status", "waiting_for_driver");

  const all = await supabase
    .from("delivery_orders")
    .select("id, order_id, status, mode, created_at")
    .order("created_at", { ascending: false })
    .limit(10);

  const result = await listDriverMissions(supabase, driverId);

  /**
   * Simulation : que se passerait-il si une mission ouverte existait ?
   * (sans écrire quoi que ce soit en base)
   */
  const { checkDriverEligibility } = await import("../app/lib/delivery/eligibility");
  const { getDriverLevelDefinition } = await import("../app/lib/delivery/driverLevels");

  const level = getDriverLevelDefinition(result.driver.level);
  const simulation = checkDriverEligibility(
    {
      id: result.driver.id,
      userId: result.driver.userId,
      status: result.driver.status,
      level: result.driver.level,
      verificationLevel: result.driver.verificationLevel,
      isAvailable: result.driver.isAvailable,
      activeDeliveries: result.driver.activeDeliveries,
      countryCode: result.driver.countryCode,
      zones: null,
    },
    level,
    {
      id: "simulation",
      countryCode: "TG",
      zoneCode: null,
      coverageLevel: "local",
      parcelValue: 959,
      weightKg: null,
      requiresFragileHandling: false,
    },
  );

  console.log(
    JSON.stringify(
      {
        missionsOuvertesEnBase: open.count ?? 0,
        missionsExistantes: all.data ?? [],
        livreur: {
          status: result.driver.status,
          level: result.driver.level,
          verificationLevel: result.driver.verificationLevel,
          isAvailable: result.driver.isAvailable,
          activeDeliveries: result.driver.activeDeliveries,
          city: result.driver.city,
        },
        requiredVerificationLevel: result.requiredVerificationLevel,
        locationBlocked: result.locationBlocked,
        activeForMissions: result.activeForMissions,
        missionsActives: result.active.length,
        missionsDisponibles: result.available.length,
        ecartees: result.rejectedCount,
        motifsEcartement: result.rejectedReasons,
        simulationMissionOuverte: {
          eligible: simulation.eligible,
          motifs: simulation.reasons,
        },
      },
      null,
      2,
    ),
  );
}

void main();

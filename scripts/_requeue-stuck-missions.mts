/**
 * IBXpress – Livraison : réparation des missions **hors du pool**.
 *
 * Une mission libérée par un livreur passe en `reassignment_required` puis doit
 * être immédiatement reproposée (`delivery_requeue_mission` → `waiting_for_driver`).
 * Si la re-diffusion échoue, la mission reste en `reassignment_required` avec
 * `driver_id = NULL` : **plus aucun livreur ne la voit**, et la commande paraît
 * « disparue » dans l'espace livreur.
 *
 * Ce script liste ces missions et, avec `--apply`, rejoue la re-diffusion avec la
 * fonction corrigée (migration `48_fix_requeue_status_enum.sql`).
 *
 * Il n'écrit **rien** sans `--apply`.
 *
 * Usage :
 *   npx tsx scripts/_requeue-stuck-missions.mts            → lecture seule
 *   npx tsx scripts/_requeue-stuck-missions.mts --apply    → remet en pool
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

  const apply = process.argv.includes("--apply");

  const { createServiceClient } = await import("../app/lib/supabaseServer");
  const supabase = createServiceClient();

  // 1. Missions réellement bloquées hors du pool.
  const stuck = await supabase
    .from("delivery_orders")
    .select("id, order_id, status, driver_id, mode, delivery_fee, created_at")
    .eq("status", "reassignment_required")
    .is("driver_id", null)
    .order("created_at", { ascending: true });

  if (stuck.error) {
    console.error("Lecture impossible :", stuck.error.message);
    process.exitCode = 1;
    return;
  }

  const missions = stuck.data ?? [];
  console.log(`Missions bloquées hors du pool : ${missions.length}`);
  for (const mission of missions) {
    console.log(
      `  - ${mission.id} · commande ${mission.order_id} · ${mission.mode} · ` +
        `frais ${mission.delivery_fee} · créée ${mission.created_at}`,
    );
  }

  if (missions.length === 0) {
    console.log("Rien à réparer.");
    return;
  }

  if (!apply) {
    console.log(
      "\nLecture seule. Relancez avec --apply pour les remettre en `waiting_for_driver`.",
    );
    return;
  }

  // 2. Re-diffusion via la MÊME fonction que le service (aucune logique dupliquée).
  const { requeueMission } = await import("../app/lib/delivery/missionService");
  let repaired = 0;

  for (const mission of missions) {
    try {
      const requeued = await requeueMission(supabase, {
        missionId: mission.id,
        actorType: "admin",
        actorId: null,
      });
      repaired += 1;
      console.log(`  ✅ ${mission.id} → ${requeued.status}`);
    } catch (error) {
      console.error(
        `  ❌ ${mission.id} :`,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  console.log(`\nMissions remises en pool : ${repaired}/${missions.length}`);
  if (repaired < missions.length) process.exitCode = 1;
}

void main();

/**
 * IBXpress – Livraison : contrôle du délai de reprise de 24 h (§6, §12, §20.5).
 *
 * Règle vérifiée : un livreur qui a **refusé** ou **libéré** une mission ne peut
 * plus la reprendre avant 24 h, alors que les autres livreurs la voient
 * normalement. La décision est prise en base par la migration
 * `prisma/sql/49_driver_retake_cooldown.sql`.
 *
 * Ce script est en **LECTURE SEULE** par défaut :
 *   1. missions ouvertes (`waiting_for_driver`) ;
 *   2. refus et libérations enregistrés sur ces missions (`delivery_offers`) ;
 *   3. date limite de reprise calculée par la BASE, couple par couple
 *      (`delivery_driver_retake_blocked_until`) ;
 *   4. requête groupée utilisée par l'espace livreur (`delivery_driver_retake_blocks`).
 *
 * Avec `--probe`, il tente en plus une acceptation pour un couple bloqué : elle
 * **doit** être refusée (`RETAKE_TOO_SOON`). Aucune écriture n'est attendue —
 * si la base acceptait, ce serait précisément l'anomalie signalée.
 *
 * Usage :
 *   npx tsx scripts/_verify-retake-cooldown.mts            → lecture seule
 *   npx tsx scripts/_verify-retake-cooldown.mts --probe    → + refus réel testé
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

interface OfferRow {
  delivery_id: string;
  driver_id: string;
  status: string | null;
  offered_at: string | null;
  responded_at: string | null;
  released_at: string | null;
  release_reason: string | null;
}

interface BlockRow {
  delivery_id: string;
  blocked_until: string | null;
}

async function main(): Promise<void> {
  loadEnv();

  const probe = process.argv.includes("--probe");

  const { createServiceClient } = await import("../app/lib/supabaseServer");
  const { RETAKE_TOO_SOON_CODE, describeRetakeTooSoon, retakeBlockedNotice } = await import(
    "../app/lib/delivery/missionCooldown"
  );
  const supabase = createServiceClient();

  // 1. Missions ouvertes : les seules qu'un livreur peut accepter.
  const openRes = await supabase
    .from("delivery_orders")
    .select("id, order_id, status, created_at")
    .eq("status", "waiting_for_driver")
    .order("created_at", { ascending: true });

  if (openRes.error) {
    console.error("Lecture impossible :", openRes.error.message);
    process.exitCode = 1;
    return;
  }

  const open = openRes.data ?? [];
  const openIds = open.map((mission) => String(mission.id));

  console.log(`Missions ouvertes (waiting_for_driver) : ${open.length}`);
  for (const mission of open) {
    console.log(`  - ${mission.id} · commande ${mission.order_id} · créée ${mission.created_at}`);
  }

  if (openIds.length === 0) {
    console.log("Aucune mission ouverte : aucun blocage de reprise possible.");
    return;
  }

  // 2. Refus et libérations enregistrés sur ces missions (historique conservé).
  const offersRes = await supabase
    .from("delivery_offers")
    .select("delivery_id, driver_id, status, offered_at, responded_at, released_at, release_reason")
    .in("delivery_id", openIds)
    .in("status", ["declined", "cancelled"])
    .order("offered_at", { ascending: false });

  if (offersRes.error) {
    console.error("Lecture impossible (delivery_offers) :", offersRes.error.message);
    process.exitCode = 1;
    return;
  }

  const offers = (offersRes.data ?? []) as OfferRow[];
  console.log(`\nRefus / libérations enregistrés sur ces missions : ${offers.length}`);

  if (offers.length === 0) {
    console.log("Aucun livreur n'a refusé ni libéré ces missions : aucun blocage attendu.");
    return;
  }

  // 3. Décision de la BASE (migration 49) : date limite de reprise, couple par couple.
  let migrationMissing = false;
  const blocked: OfferRow[] = [];

  for (const offer of offers) {
    const until = await supabase.rpc("delivery_driver_retake_blocked_until", {
      p_delivery_id: offer.delivery_id,
      p_driver_id: offer.driver_id,
    });

    if (until.error) {
      migrationMissing = true;
      console.error(
        `\n❌ RPC delivery_driver_retake_blocked_until indisponible : ${until.error.message}`,
      );
      break;
    }

    const blockedUntil = (until.data ?? null) as string | null;
    const when = offer.released_at ?? offer.responded_at ?? offer.offered_at;
    const notice = retakeBlockedNotice(blockedUntil);

    if (notice) blocked.push(offer);

    console.log(
      `  - mission ${offer.delivery_id} · livreur ${offer.driver_id} · ${offer.status}` +
        ` · ${when ?? "date inconnue"}` +
        ` → ${blockedUntil ? `bloqué jusqu'au ${blockedUntil}` : "reprise libre"}`,
    );
    if (notice) console.log(`      « ${notice} »`);
  }

  if (migrationMissing) {
    console.error(
      "\n→ Exécutez prisma/sql/49_driver_retake_cooldown.sql dans le SQL Editor Supabase.",
    );
    process.exitCode = 1;
    return;
  }

  // 4. Requête groupée utilisée par l'espace livreur (migration 49b).
  const firstDriver = offers[0].driver_id;
  const grouped = await supabase.rpc("delivery_driver_retake_blocks", {
    p_driver_id: firstDriver,
    p_delivery_ids: openIds,
  });

  if (grouped.error) {
    console.error(`\n❌ RPC delivery_driver_retake_blocks indisponible : ${grouped.error.message}`);
    process.exitCode = 1;
    return;
  }

  const groupedRows = (grouped.data ?? []) as BlockRow[];
  console.log(`\nBlocages en cours (requête groupée, livreur ${firstDriver}) : ${groupedRows.length}`);
  for (const row of groupedRows) {
    console.log(`  - mission ${row.delivery_id} → reprise le ${row.blocked_until}`);
  }

  console.log(`\nCouples (mission, livreur) bloqués par le délai de 24 h : ${blocked.length}`);

  if (!probe) {
    console.log("Lecture seule. Relancez avec --probe pour tester un refus réel d'acceptation.");
    return;
  }

  if (blocked.length === 0) {
    console.log(
      "Aucun couple bloqué : rien à tester (attendez qu'un livreur refuse ou libère une mission).",
    );
    return;
  }

  // 5. Refus RÉEL de l'acceptation (aucune écriture attendue).
  const target = blocked[0];
  const attempt = await supabase.rpc("delivery_accept_mission", {
    p_delivery_id: target.delivery_id,
    p_driver_id: target.driver_id,
  });

  const message = attempt.error?.message ?? "";
  console.log(`\nTentative d'acceptation · mission ${target.delivery_id} · livreur ${target.driver_id}`);
  console.log(`  réponse base : ${message || "ACCEPTÉE (⚠️ inattendu)"}`);

  if (!message.includes(RETAKE_TOO_SOON_CODE)) {
    console.error(`  ❌ Attendu : un refus contenant ${RETAKE_TOO_SOON_CODE}.`);
    process.exitCode = 1;
    return;
  }

  const detail = message.split("CONFLIT_LIVRAISON:")[1]?.trim() ?? message;
  console.log(`  ✅ refusée comme prévu → « ${describeRetakeTooSoon(detail) ?? detail} »`);
}

void main();

/**
 * Vérification du correctif 44 : rejoue la validation d'un code de collecte
 * VALIDE sur une mission réellement en `driver_arrived_pickup` (ou
 * `pickup_verification`) et affiche le résultat brut de la RPC.
 *
 * AVANT l'application de prisma/sql/44_fix_pickup_code_ambiguous_column.sql :
 *   erreurSql = « column reference "attempts" is ambiguous » (code 42702)
 * APRÈS application :
 *   reponse = [{ ok: true, … }] et la mission passe à `picked_up`
 *
 * ⚠️ La validation consomme le code (usage unique) et fait avancer la mission :
 * c'est le comportement normal du parcours. Utilisez une mission de test si le
 * code doit rester disponible pour le livreur.
 *
 * Usage : npx tsx scripts/_verify-pickup-fix.mts <missionId>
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

  const missionId = process.argv[2];
  if (!missionId) throw new Error("Usage : npx tsx scripts/_verify-pickup-fix.mts <missionId>");

  const { createServiceClient } = await import("../app/lib/supabaseServer");
  const { loadMission } = await import("../app/lib/delivery/missionService");
  const { loadPickupCode } = await import("../app/lib/delivery/pickupService");
  const { DELIVERY_EVENT_TYPES, DELIVERY_STATUS } = await import(
    "../app/lib/delivery/constants"
  );
  const { CODE_PURPOSES } = await import("../app/lib/delivery/codePolicy");
  const { hashDeliveryCode } = await import("../app/lib/delivery/deliveryCodeCrypto");

  const supabase = createServiceClient();
  const mission = await loadMission(supabase, missionId);
  if (!mission) throw new Error("Mission introuvable.");

  const allowed = [
    DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP,
    DELIVERY_STATUS.PICKUP_VERIFICATION,
  ] as const;
  if (!allowed.includes(mission.status as (typeof allowed)[number])) {
    throw new Error(
      `La mission doit être en driver_arrived_pickup ou pickup_verification (actuel : ${mission.status}).`,
    );
  }

  const code = await loadPickupCode(supabase, mission.id, true);
  if (!code?.code) throw new Error("Aucun code de collecte émis pour cette mission.");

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
    p_metadata: { verification: "scripts/_verify-pickup-fix.mts" },
  });

  const after = await loadMission(supabase, mission.id);

  console.log(
    JSON.stringify(
      {
        mission: mission.id,
        statutAvant: mission.status,
        erreurSql: rpc.error ? rpc.error.message : null,
        codeErreur: rpc.error ? ((rpc.error as { code?: string }).code ?? null) : null,
        reponse: rpc.data ?? null,
        statutApres: after?.status ?? null,
        verdict: rpc.error
          ? "ÉCHEC : appliquer prisma/sql/44_fix_pickup_code_ambiguous_column.sql dans Supabase."
          : "OK : le code de collecte est validé et consommé.",
      },
      null,
      2,
    ),
  );
}

void main();

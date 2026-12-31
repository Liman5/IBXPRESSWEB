/**
 * IBXpress – Tâche périodique de maintenance (Vercel Cron ou tout planificateur).
 *
 * Appel protégé par `CRON_SECRET` :
 *   Authorization: Bearer <CRON_SECRET>
 *
 * E9 — DEUX FAMILLES DE TÂCHES, dans un seul cron (plan Hobby : 1 exécution/jour) :
 *
 *  A. STOCKAGE : fichiers R2 orphelins de plus de 24 h (SEULEMENT si
 *     `R2_ORPHAN_CLEANUP_MODE=apply` ; sinon rapport) + compteurs de débit expirés.
 *  B. LIVRAISON : missions jamais confirmées (72 h), rémunérations livreur dues
 *     (après le délai de sécurité, sans dossier ouvert), positions GPS au-delà de
 *     la rétention (90 j), codes expirés non utilisés.
 *
 * `?dryRun=1` permet de vérifier le résultat sans rien modifier.
 */

import {processPreview} from "../../../lib/smart/notices";
import { handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient } from "../../../lib/supabaseServer";
import { runStorageMaintenance } from "../../../lib/storage/maintenance";
import { runDeliveryMaintenance } from "../../../lib/ops/deliveryMaintenance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function authorize(request: Request): "ok" | "missing" | "denied" {
  const secret = (process.env.CRON_SECRET ?? "").trim();
  if (!secret) return "missing";

  const header = request.headers.get("authorization") ?? "";
  // Comparaison simple et stricte : le secret ne transite jamais en clair
  // ailleurs, et l'en-tête est fourni par le planificateur, pas par un client.
  return header === `Bearer ${secret}` ? "ok" : "denied";
}

async function run(request: Request): Promise<Response> {
  try {
    const authorization = authorize(request);
    if (authorization === "missing") {
      return jsonError(
        503,
        "CRON_SECRET n'est pas configuré : la tâche de maintenance est désactivée.",
      );
    }
    if (authorization === "denied") {
      return jsonError(401, "Non autorisé.");
    }

    const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
    const supabase = createServiceClient();

    /*
     * Les deux familles sont indépendantes : un échec de stockage ne doit pas
     * empêcher l'exploitation livraison (et inversement). Chacune capture ses
     * erreurs dans son propre rapport.
     */
    if(!dryRun)await supabase.rpc("banner_campaigns_tick");
    const storage = await runStorageMaintenance(supabase, { apply: !dryRun }).catch((error) => ({
      error: error instanceof Error ? error.message : "Maintenance du stockage impossible.",
    }));

    /*
     * SÉCURITÉ (E9) : l'exploitation livraison reste en SIMULATION tant que
     * `DELIVERY_AUTOMATION_MODE` ne vaut pas `apply`. Elle annule des missions et
     * libère des rémunérations : ce n'est pas une tâche qui doit démarrer sans une
     * décision explicite du propriétaire. Le rapport `dryRun` le dit toujours.
     */
    const automationEnabled = (process.env.DELIVERY_AUTOMATION_MODE ?? "").trim() === "apply";
    const delivery = await runDeliveryMaintenance(supabase, { apply: automationEnabled && !dryRun });

    const protection = process.env.TRUST_PROTECTION === "enabled"
      ? await supabase.rpc("trust_release_due", {p_apply: automationEnabled && !dryRun})
        .then(({data,error})=>error?{error:"Lot de protection à reprendre."}:{count:data,applied:automationEnabled&&!dryRun})
      : {disabled:true};
    const driverProtection = process.env.TRUST_PROTECTION === "enabled"
      ? await supabase.rpc("trust_driver_batch", {p_apply: automationEnabled && !dryRun})
        .then(({data,error})=>error?{error:"Lot livreur à reprendre."}:{count:data,applied:automationEnabled&&!dryRun})
      : {disabled:true};
    const notices = process.env.TRUST_NOTIFICATIONS === "enabled" && !dryRun && automationEnabled
      ? await supabase.rpc("trust_tick").then(({data,error})=>error?{error:"Notifications à reprendre."}:{count:data})
      : {disabled:true};
    const smart = dryRun?{disabled:true}:await supabase.rpc("smart_maintain").then(({error})=>({available:!error}),()=>({available:false}));
    const preview=!dryRun&&automationEnabled?await processPreview(supabase).catch(()=>({error:true})):{disabled:true};
    return jsonOk({ storage, delivery, protection, driverProtection,notices, smart,preview, dryRun, automationEnabled });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Vercel Cron utilise GET. */
export async function GET(request: Request): Promise<Response> {
  return run(request);
}

/** Déclenchement manuel par un planificateur qui ne ferait que POST. */
export async function POST(request: Request): Promise<Response> {
  return run(request);
}

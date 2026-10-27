/**
 * IBXpress – Tâche périodique de maintenance (Vercel Cron ou tout planificateur).
 *
 * Appel protégé par `CRON_SECRET` :
 *   Authorization: Bearer <CRON_SECRET>
 *
 * - nettoie les fichiers R2 orphelins de plus de 24 h (SEULEMENT si
 *   `R2_ORPHAN_CLEANUP_MODE=apply` ; sinon la tâche ne fait qu'un rapport) ;
 * - purge les compteurs de limitation de débit expirés.
 *
 * `?dryRun=1` permet de vérifier le résultat sans rien supprimer.
 */

import { handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient } from "../../../lib/supabaseServer";
import { runStorageMaintenance } from "../../../lib/storage/maintenance";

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
    const report = await runStorageMaintenance(supabase, { apply: !dryRun });

    return jsonOk({ report, dryRun });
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

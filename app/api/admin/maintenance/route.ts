/**
 * IBXpress – Administration : maintenance du stockage.
 *
 * GET  : SIMULATION. Montre ce qui serait supprimé, sans rien supprimer.
 * POST : { apply: true } exécute. Les orphelins R2 ne sont réellement supprimés
 *        que si `R2_ORPHAN_CLEANUP_MODE=apply` (double validation). Les compteurs
 *        de débit expirés sont purgés.
 *
 * Réservé aux administrateurs IBXpress.
 */

import { handleApiError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";
import { runStorageMaintenance } from "../../../lib/storage/maintenance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();
    const report = await runStorageMaintenance(supabase, { apply: false });

    return jsonOk({
      report,
      note:
        "Simulation : aucun fichier n'a été supprimé. Pour appliquer, utilisez POST { apply: true } (et R2_ORPHAN_CLEANUP_MODE=apply).",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const payload = await readJsonBody(request).catch(
      () => ({}) as Record<string, unknown>,
    );

    const supabase = createServiceClient();
    const report = await runStorageMaintenance(supabase, {
      apply: payload.apply === true,
    });

    return jsonOk({ report });
  } catch (error) {
    return handleApiError(error);
  }
}

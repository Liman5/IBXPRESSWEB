/**
 * IBXpress – Administration : modification d'un CLUSTER LIVE.
 *
 * PATCH /api/admin/live/clusters/{clusterId}
 * Permet : changer le statut (ACTIVE/DRAINING/MAINTENANCE/UNAVAILABLE/DISABLED),
 * activer/désactiver, marquer par défaut, ajuster priorité et poids de capacité.
 *
 * Aucun secret n'est modifiable ici : les clés API restent dans l'environnement.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../../lib/supabaseServer";
import { normalizeClusterUpdate } from "../../../../../lib/live/clusterAdmin";
import { loadLiveCluster, mapClusterRow } from "../../../../../lib/live/clusters";
import { clearInfrastructureCache } from "../../../../../lib/live/infrastructure";
import { isUuid } from "../../../../../lib/live/policy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ clusterId: string }>;
}

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAdmin(request);
    const { clusterId } = await context.params;
    if (!isUuid(clusterId)) return jsonError(400, "Identifiant de cluster invalide.");

    const body = await readJsonBody(request);
    const validation = normalizeClusterUpdate(body);
    if (!validation.ok) {
      return jsonError(400, validation.errors[0] ?? "Modification invalide.", validation.errors);
    }

    const supabase = createServiceClient();

    /*
     * « Dernier cluster par défaut » : on refuse de retirer le défaut s'il n'en
     * reste aucun autre, sinon l'application n'aurait plus de repli.
     */
    if (validation.value.is_default === false) {
      const others = await supabase
        .from("live_clusters")
        .select("id")
        .eq("is_default", true)
        .neq("id", clusterId);

      if (!others.error && (others.data ?? []).length === 0) {
        return jsonError(409, "Au moins un cluster doit rester par défaut.");
      }
    }

    const { data, error } = await supabase
      .from("live_clusters")
      .update({ ...validation.value, updated_at: new Date().toISOString() })
      .eq("id", clusterId)
      .select("*")
      .maybeSingle();

    if (error) {
      if (/duplicate|unique|single_default/i.test(error.message ?? "")) {
        return jsonError(409, "Un autre cluster est déjà marqué par défaut.");
      }
      console.error("[admin/live/clusters] mise à jour impossible:", error);
      return jsonError(500, "Impossible de modifier ce cluster pour le moment.");
    }

    if (!data) return jsonError(404, "Cluster introuvable.");

    /* Le cache de configuration doit refléter le changement immédiatement. */
    clearInfrastructureCache();

    const refreshed = (await loadLiveCluster(supabase, clusterId)) ?? mapClusterRow(data as Record<string, unknown>);
    return jsonOk({ cluster: refreshed });
  } catch (error) {
    return handleApiError(error);
  }
}

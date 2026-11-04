/**
 * IBXpress – Administration : CLUSTERS LIVE.
 *
 * GET  /api/admin/live/clusters  → liste des clusters + nombre de lives actifs
 * POST /api/admin/live/clusters  → création d'un cluster (aucun secret en base)
 *
 * Réservé aux administrateurs (`requireAdmin`). Les clés API LiveKit ne sont
 * JAMAIS manipulées ici : elles restent dans les variables d'environnement.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import { normalizeClusterCreate } from "../../../../lib/live/clusterAdmin";
import { ensureDefaultCluster, listLiveClusters, mapClusterRow } from "../../../../lib/live/clusters";
import { clearInfrastructureCache } from "../../../../lib/live/infrastructure";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    // Base vierge : le cluster LiveKit Cloud est matérialisé une seule fois.
    await ensureDefaultCluster(supabase);

    const { clusters, available } = await listLiveClusters(supabase);
    return jsonOk({ clusters, available });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const body = await readJsonBody(request);

    const validation = normalizeClusterCreate(body);
    if (!validation.ok) {
      return jsonError(400, validation.errors[0] ?? "Cluster invalide.", validation.errors);
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("live_clusters")
      .insert(validation.value)
      .select("*")
      .maybeSingle();

    if (error) {
      // Doublon de slug : message clair, sans détail technique.
      if (/duplicate|unique|single_default/i.test(error.message ?? "")) {
        return jsonError(409, "Un cluster utilise déjà cet identifiant ou est déjà par défaut.");
      }
      console.error("[admin/live/clusters] création impossible:", error);
      return jsonError(500, "Impossible de créer le cluster pour le moment.");
    }

    clearInfrastructureCache();
    return jsonOk({ cluster: data ? mapClusterRow(data as Record<string, unknown>) : null }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

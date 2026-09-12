/**
 * IBXpress – Livraison : dossier de preuve d'une mission (§19).
 *
 * GET            : liste des preuves (métadonnées, aucun chemin de stockage).
 * GET ?proofId=  : URL signée TEMPORAIRE pour consulter un fichier précis.
 *
 * Accessible à l'acheteur, au vendeur, au livreur assigné et à IBXpress.
 * Le contrôle est fait côté serveur à partir de la session.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk } from "../../../../../lib/http";
import { createServiceClient, isAdminUser, requireUser } from "../../../../../lib/supabaseServer";
import { loadMission, loadSellerIdForUser } from "../../../../../lib/delivery/missionService";
import {
  createProofSignedUrl,
  listProofs,
  loadProofRecord,
} from "../../../../../lib/delivery/pickupService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { missionId } = await context.params;
    const proofId = getQueryParam(request, "proofId");

    const supabase = createServiceClient();
    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Expédition introuvable.");

    const isBuyer = mission.buyerId === user.id;
    const isSeller = (await loadSellerIdForUser(supabase, user.id)) === mission.sellerId;
    const isAdmin = await isAdminUser(request);

    let isDriver = false;
    if (!isBuyer && !isSeller && !isAdmin && mission.driverId) {
      const driverRes = await supabase
        .from("delivery_drivers")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();
      const driverId = driverRes.data?.id ? String(driverRes.data.id) : null;
      isDriver = driverId !== null && driverId === mission.driverId;
    }

    if (!isBuyer && !isSeller && !isAdmin && !isDriver) {
      return jsonError(403, "Vous n'avez pas accès aux preuves de cette expédition.");
    }

    if (proofId) {
      const record = await loadProofRecord(supabase, mission.id, proofId);
      if (!record || !record.storagePath) {
        return jsonError(404, "Preuve introuvable ou sans fichier.");
      }
      const signed = await createProofSignedUrl(supabase, record.storagePath);
      return jsonOk({ ...signed, proofId: record.id, kind: record.kind });
    }

    const proofs = await listProofs(supabase, mission.id);
    return jsonOk({ proofs });
  } catch (error) {
    return handleApiError(error);
  }
}

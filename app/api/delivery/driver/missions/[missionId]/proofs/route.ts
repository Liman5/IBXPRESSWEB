/**
 * IBXpress – Livraison : preuves de collecte côté livreur (§14).
 *
 * POST (multipart/form-data) :
 *   kind       : pickup_photo | packaging_photo | weight | package_number | signature
 *   file       : obligatoire pour les photos et la signature
 *   valueText  : obligatoire pour weight / package_number
 *   lat, lng, accuracy : localisation si l'appareil l'a fournie
 *
 * Les fichiers vont dans un bucket PRIVÉ ; aucune URL publique n'est créée.
 * Une photo n'est jamais exigée arbitrairement : la politique est appliquée au
 * moment de la validation du code de collecte (§14).
 */

import { HttpError, handleApiError, jsonError, jsonOk } from "../../../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../../../lib/supabaseServer";
import { PROOF_KINDS } from "../../../../../../lib/delivery/codePolicy";
import { canRecordProof } from "../../../../../../lib/delivery/deliveryService";
import {
  addTextProof,
  uploadProofFile,
} from "../../../../../../lib/delivery/pickupService";
import { loadMission } from "../../../../../../lib/delivery/missionService";
import { DRIVER_ACTIVE_STATUSES } from "../../../../../../lib/delivery/driverMissionService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

/**
 * Preuves que le livreur peut déposer (§14 collecte, §19 livraison).
 * La fenêtre de dépôt est bornée côté serveur par `canRecordProof`.
 */
const ALLOWED_PROOF_KINDS: readonly string[] = [
  PROOF_KINDS.PICKUP_PHOTO,
  PROOF_KINDS.PACKAGING_PHOTO,
  PROOF_KINDS.WEIGHT,
  PROOF_KINDS.PACKAGE_NUMBER,
  PROOF_KINDS.SIGNATURE,
  PROOF_KINDS.DELIVERY_PHOTO,
  PROOF_KINDS.OTHER,
];

function optionalNumber(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { driverId, user } = await requireDriver(request);
    const { missionId } = await context.params;

    const supabase = createServiceClient();
    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Expédition introuvable.");
    if (mission.driverId !== driverId) {
      return jsonError(403, "Cette mission n'est pas la vôtre.");
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new HttpError(400, "Envoi de preuve invalide.");
    }

    const kind = typeof form.get("kind") === "string" ? String(form.get("kind")) : "";
    if (!ALLOWED_PROOF_KINDS.includes(kind)) {
      return jsonError(400, "Type de preuve invalide.");
    }

    // §14 / §19 : la fenêtre de dépôt est décidée par le serveur (statut +
    // délai après livraison), jamais par le client.
    if (
      !canRecordProof({
        kind,
        status: mission.status,
        deliveredAt: mission.deliveredAt,
      }) &&
      !DRIVER_ACTIVE_STATUSES.includes(mission.status)
    ) {
      return jsonError(409, "La mission n'est plus active : aucune preuve ne peut être ajoutée.", {
        status: mission.status,
      });
    }

    const lat = optionalNumber(form.get("lat"));
    const lng = optionalNumber(form.get("lng"));
    const accuracyM = optionalNumber(form.get("accuracy"));

    const file = form.get("file");
    const valueText = form.get("valueText");

    if (file instanceof File) {
      const proof = await uploadProofFile(supabase, {
        mission,
        kind,
        buffer: await file.arrayBuffer(),
        mimeType: file.type,
        sizeBytes: file.size,
        actorId: user.id,
        lat,
        lng,
        accuracyM,
      });
      return jsonOk({ proof }, 201);
    }

    if (typeof valueText === "string" && valueText.trim().length > 0) {
      const proof = await addTextProof(supabase, {
        mission,
        kind,
        valueText: valueText.trim(),
        actorId: user.id,
        lat,
        lng,
        accuracyM,
      });
      return jsonOk({ proof }, 201);
    }

    return jsonError(400, "Fournissez un fichier (photo, signature) ou une valeur (poids, numéro).");
  } catch (error) {
    return handleApiError(error);
  }
}

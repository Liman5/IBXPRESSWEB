/**
 * IBXpress – Paiement à la livraison : encaissement par le livreur (spec §21).
 *
 * GET  /api/delivery/driver/missions/{id}/cod
 *   → état COD de la commande liée (montant attendu, encaissé, incident).
 *
 * POST /api/delivery/driver/missions/{id}/cod
 *   { collected: true, amount? }            → le livreur a encaissé
 *   { collected: false, incident: "…" }     → le colis sera remis sans paiement,
 *                                             avec un motif explicite
 *
 * Le livreur ne peut agir que sur SA mission, une fois arrivé chez le client.
 * Le serveur est seul juge du montant : il est plafonné au total de la commande.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../../../lib/supabaseServer";
import { loadMission } from "../../../../../../lib/delivery/missionService";
import { declareCodCollection, loadCodForMission } from "../../../../../../lib/orders/codService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { driverId } = await requireDriver(request);
    const { missionId } = await context.params;
    const supabase = createServiceClient();

    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Mission introuvable.");
    if (mission.driverId !== driverId) return jsonError(403, "Cette mission n'est pas la vôtre.");

    const cod = await loadCodForMission(supabase, mission);

    return jsonOk({ cod });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { driverId, user } = await requireDriver(request);
    const { missionId } = await context.params;
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Mission introuvable.");
    if (mission.driverId !== driverId) return jsonError(403, "Cette mission n'est pas la vôtre.");

    const collected = payload.collected === true;
    const rawAmount = payload.amount;
    const amount =
      rawAmount === null || rawAmount === undefined || rawAmount === "" ? null : Number(rawAmount);

    if (collected && amount !== null && !Number.isFinite(amount)) {
      return jsonError(400, "Montant encaissé invalide.");
    }

    const cod = await declareCodCollection(supabase, {
      mission,
      driverUserId: user.id,
      collected,
      amount,
      incident: typeof payload.incident === "string" ? payload.incident : null,
    });

    return jsonOk({ cod });
  } catch (error) {
    return handleApiError(error);
  }
}

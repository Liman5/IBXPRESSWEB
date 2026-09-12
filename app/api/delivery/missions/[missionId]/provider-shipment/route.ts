/**
 * IBXpress – Livraison : expédition confiée à un transporteur (§31).
 *
 * GET  : liste les expéditions externes enregistrées pour cette mission.
 * POST : enregistre/mettre à jour (mode MANUEL) — { providerCode, externalRef,
 *        quotedAmount, trackingUrl, status }.
 *
 * Réservé au vendeur propriétaire et à IBXpress. Aucun partenaire à API n'étant
 * branché, un code non déployé renvoie 503 : l'application ne simule rien.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import {
  createServiceClient,
  isAdminUser,
  requireUser,
} from "../../../../../lib/supabaseServer";
import { loadMission, loadSellerIdForUser } from "../../../../../lib/delivery/missionService";
import {
  asPartnerStatus,
  listMissionProviderShipments,
  upsertProviderShipment,
} from "../../../../../lib/delivery/providerService";
import { PARTNER_SHIPMENT_STATUS } from "../../../../../lib/delivery/partners/types";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

function optionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { missionId } = await context.params;
    const supabase = createServiceClient();

    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Expédition introuvable.");

    const isAdmin = await isAdminUser(request);
    const sellerId = await loadSellerIdForUser(supabase, user.id);
    if (!isAdmin && (!sellerId || mission.sellerId !== sellerId) && mission.buyerId !== user.id) {
      return jsonError(403, "Vous n'avez pas accès à cette expédition.");
    }

    const shipments = await listMissionProviderShipments(supabase, missionId);
    return jsonOk({ shipments });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { missionId } = await context.params;
    const payload = await readJsonBody(request);

    const supabase = createServiceClient();
    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Expédition introuvable.");

    const isAdmin = await isAdminUser(request);
    const sellerId = await loadSellerIdForUser(supabase, user.id);
    if (!isAdmin && (!sellerId || mission.sellerId !== sellerId)) {
      return jsonError(403, "Vous n'êtes pas le vendeur de cette expédition.");
    }

    const providerCode =
      typeof payload.providerCode === "string" && payload.providerCode.trim().length > 0
        ? payload.providerCode.trim().toLowerCase()
        : "";

    if (providerCode.length === 0) {
      return jsonError(400, "Précisez le transporteur choisi.");
    }

    const externalRef =
      typeof payload.externalRef === "string" && payload.externalRef.trim().length > 0
        ? payload.externalRef.trim().slice(0, 120)
        : null;

    const trackingUrl =
      typeof payload.trackingUrl === "string" && payload.trackingUrl.trim().length > 0
        ? payload.trackingUrl.trim().slice(0, 500)
        : null;

    const status =
      typeof payload.status === "string" && payload.status.trim().length > 0
        ? asPartnerStatus(payload.status)
        : PARTNER_SHIPMENT_STATUS.CREATED;

    const shipment = await upsertProviderShipment(supabase, {
      mission,
      providerCode,
      externalRef,
      quotedAmount: optionalNumber(payload.quotedAmount),
      trackingUrl,
      status,
      actorId: user.id,
      actorType: isAdmin ? "admin" : "seller",
    });

    return jsonOk({ shipment, actedAs: isAdmin ? "admin" : "seller" });
  } catch (error) {
    return handleApiError(error);
  }
}

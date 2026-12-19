/**
 * IBXpress – Livraison : code de livraison côté ACHETEUR (§18).
 *
 * GET  : affiche le code du client (généré automatiquement dès que le colis est
 *        pris en charge) — réservé à l’acheteur de la commande, sauf
 *        s’il est aussi le livreur assigné.
 * POST : régénère le code (perdu, expiré, verrouillé) — même autorisation.
 *
 * Le code n'est JAMAIS renvoyé au livreur : c'est le client qui le lui donne
 * de vive voix une fois le colis remis (§18). Le vendeur n'y a pas accès.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import {
  createServiceClient,
  requireUser,
} from "../../../../../lib/supabaseServer";
import {
  isDeliveryCodeAvailableStatus,
  issueDeliveryCode,
  loadDeliveryCode,
} from "../../../../../lib/delivery/deliveryService";
import { loadMission } from "../../../../../lib/delivery/missionService";

export const dynamic = "force-dynamic";
function privateCode(payload:unknown){
 const response=jsonOk(payload);
 response.headers.set("Cache-Control","private, no-store");
 return response;
}

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

async function assertCodeBuyer(request: Request, missionId: string) {
  const user = await requireUser(request);
  const supabase = createServiceClient();

  const mission = await loadMission(supabase, missionId);
  if (!mission) throw new Error("MISSION_NOT_FOUND");

  if (mission.buyerId !== user.id) {
    throw new Error("NOT_ALLOWED");
  }

  if(mission.driverId){
 const assigned=await supabase.from("delivery_drivers").select("user_id").eq("id",mission.driverId).maybeSingle();
 if(assigned.error)throw assigned.error;
 if (assigned.data?.user_id === user.id) throw new Error("BUYER_IS_ASSIGNED_DRIVER");
 }
  return { supabase, mission, userId: user.id };
}

function mapAccessError(error: unknown): Response | null {
  if (error instanceof Error && error.message === "MISSION_NOT_FOUND") {
    return jsonError(404, "Livraison introuvable.");
  }
  if (error instanceof Error && error.message === "BUYER_IS_ASSIGNED_DRIVER") {
    return jsonError(403, "Ce compte est à la fois l’acheteur et le livreur assigné. Il ne peut pas confirmer sa propre remise. Pour cette livraison, signalez le problème à l’assistance.", { reason: "buyer_is_assigned_driver" });
  }
  if (error instanceof Error && error.message === "NOT_ALLOWED") {
    return jsonError(403, "Seul l'acheteur de cette commande peut consulter ce code.");
  }
  return null;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { missionId } = await context.params;

    let contextData;
    try {
      contextData = await assertCodeBuyer(request, missionId);
    } catch (error) {
      const mapped = mapAccessError(error);
      if (mapped) return mapped;
      throw error;
    }

    const { supabase, mission } = contextData;

    if (!isDeliveryCodeAvailableStatus(mission.status)) {
      return jsonError(
        409,
        "Le code de livraison sera disponible dès que le colis aura été pris en charge.",
        { status: mission.status },
      );
    }

    const existing = await loadDeliveryCode(supabase, mission.id, true);
    // Un code consommé reste consultable en lecture seule : l'acheteur doit
    // pouvoir vérifier ce qui a été utilisé.
    if (existing && existing.consumedAt !== null) {
      return privateCode({ code: existing, consumed: true });
    }
    if (existing) return privateCode({ code: existing, consumed: false });

    return privateCode({ code: null, consumed: false });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { missionId } = await context.params;

    let contextData;
    try {
      contextData = await assertCodeBuyer(request, missionId);
    } catch (error) {
      const mapped = mapAccessError(error);
      if (mapped) return mapped;
      throw error;
    }

    const { supabase, mission, userId } = contextData;

    if(mission.buyerId!==userId)return jsonError(403,"Seul le client peut générer ce code.");
    const {expected}=await readJsonBody(request);
    if(expected!=null&&(typeof expected!=="number"||!Number.isInteger(expected)||expected<1))return jsonError(400,"Version de code invalide.");
    const code = await issueDeliveryCode(supabase, {
      mission,
      actorId: userId,
      expected:expected??null,
    });

    return privateCode({ code, consumed: false });
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * IBXpress – Livraison : code de collecte côté vendeur (§13).
 *
 * GET  : affiche le code — réservé au
 *        vendeur propriétaire de la mission et à IBXpress.
 *
 * Le code n'est JAMAIS renvoyé au livreur ni à l'acheteur : c'est le vendeur
 * qui le communique de vive voix (§13).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import {
  createServiceClient,
  isAdminUser,
  requireUser,
} from "../../../../../lib/supabaseServer";
import { loadMission, loadSellerIdForUser } from "../../../../../lib/delivery/missionService";
import { issuePickupCode,loadPickupCode } from "../../../../../lib/delivery/pickupService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

async function assertSellerOrAdmin(
  request: Request,
  missionId: string,
): Promise<{
  supabase: ReturnType<typeof createServiceClient>;
  mission: NonNullable<Awaited<ReturnType<typeof loadMission>>>;
  isOwner:boolean;
  userId: string;
}> {
  const user = await requireUser(request);
  const supabase = createServiceClient();

  const mission = await loadMission(supabase, missionId);
  if (!mission) throw new Error("MISSION_NOT_FOUND");

  const isAdmin = await isAdminUser(request);
  const sellerId = await loadSellerIdForUser(supabase, user.id);

  if (!isAdmin && (!sellerId || mission.sellerId !== sellerId)) {
    throw new Error("NOT_ALLOWED");
  }

  return { supabase, mission, userId: user.id,isOwner:!!sellerId&&mission.sellerId===sellerId };
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { missionId } = await context.params;

    let contextData;
    try {
      contextData = await assertSellerOrAdmin(request, missionId);
    } catch (error) {
      if (error instanceof Error && error.message === "MISSION_NOT_FOUND") {
        return jsonError(404, "Livraison introuvable.");
      }
      if (error instanceof Error && error.message === "NOT_ALLOWED") {
        return jsonError(403, "Vous n'êtes pas le vendeur de cette expédition.");
      }
      throw error;
    }

    const { supabase, mission } = contextData;
    if (!mission) return jsonError(404, "Livraison introuvable.");

    if (!["driver_arrived_pickup","pickup_verification"].includes(mission.status)) return jsonError(409,"Attendez l’arrivée du livreur.");
    const code=await loadPickupCode(supabase, mission.id,true);

    return jsonOk({code});
  } catch(error){ return handleApiError(error); }
}

export async function POST(request:Request, context:RouteContext){
 try {
 const {missionId}=await context.params;
 const {supabase,mission,userId,isOwner}=await assertSellerOrAdmin(request,missionId);
 if(!isOwner)return jsonError(403,"Seul le vendeur peut générer ce code.");
 if(!mission.driverId)return jsonError(409,"Attendez l’arrivée du livreur.");
 const {expected}=await readJsonBody(request);
 if(expected!=null&&(typeof expected!=="number"||!Number.isInteger(expected)||expected<1||expected>5))return jsonError(400,"Version de code invalide.");
 const code=await issuePickupCode(supabase,mission,mission.driverId,userId,expected??null);
 return jsonOk({code});
 }catch(error){
 if(error instanceof Error&&error.message==="NOT_ALLOWED")return jsonError(403,"Seul le vendeur peut générer ce code.");
 if(error instanceof Error&&error.message==="MISSION_NOT_FOUND")return jsonError(404,"Livraison introuvable.");
 return handleApiError(error);
 }
}

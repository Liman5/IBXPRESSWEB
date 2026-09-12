/**
 * IBXpress – Boutique du vendeur : vitrine (migration 28).
 *
 * GET  : réglages de la boutique du vendeur connecté (créés à la volée).
 * POST : mise à jour des réglages.
 *
 * Le vendeur provient TOUJOURS de la session : aucun `sellerId` n'est accepté
 * depuis la requête, et un compte sans boutique (`seller_profiles`) reçoit 403.
 * Les réglages sont persistés en base, donc partagés entre le site et le mobile.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { loadSellerIdForUser } from "../../../lib/delivery/missionService";
import {
  loadShopSettings,
  validateShopSettings,
} from "../../../lib/seller/shopService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();
    const sellerId = await loadSellerIdForUser(supabase, user.id);
    if (!sellerId) {
      return jsonError(403, "Un compte vendeur est requis pour gérer une boutique.");
    }

    const shop = await loadShopSettings(supabase, sellerId);
    return jsonOk({ shop });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const validation = validateShopSettings(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Réglages de boutique invalides.", validation.errors);
    }

    const supabase = createServiceClient();
    const sellerId = await loadSellerIdForUser(supabase, user.id);
    if (!sellerId) {
      return jsonError(403, "Un compte vendeur est requis pour gérer une boutique.");
    }

    // La vitrine est créée si nécessaire, puis mise à jour.
    await loadShopSettings(supabase, sellerId);

    const { error } = await supabase
      .from("seller_shop_settings")
      .update(validation.value)
      .eq("seller_id", sellerId);

    if (error) {
      return jsonError(500, `Enregistrement impossible : ${error.message}`);
    }

    const shop = await loadShopSettings(supabase, sellerId);
    return jsonOk({ shop, updated: Object.keys(validation.value) });
  } catch (error) {
    return handleApiError(error);
  }
}

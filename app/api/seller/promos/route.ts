/**
 * IBXpress – Boutique du vendeur : promotions (migration 28).
 *
 * GET    : promotions du vendeur connecté.
 * POST   : création ou modification d'une promotion (`promoId` optionnel).
 * DELETE : suppression d'une promotion (`?promoId=…`).
 *
 * Le serveur vérifie que la promotion appartient bien au vendeur connecté avant
 * toute modification : un `promoId` d'un autre vendeur est refusé.
 */

import { saveOffer } from "../../../lib/benefits";
import {
  getQueryParam,
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { loadSellerIdForUser } from "../../../lib/delivery/missionService";
import {
  mapPromoRow,
  validatePromoInput,
} from "../../../lib/seller/shopService";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

async function requireSeller(request: Request) {
  const user = await requireUser(request);
  const supabase = createServiceClient();
  const sellerId = await loadSellerIdForUser(supabase, user.id);
  return { supabase, sellerId, actor: user.id };
}

export async function GET(request: Request): Promise<Response> {
  try {
    const { supabase, sellerId } = await requireSeller(request);
    if (!sellerId) return jsonError(403, "Un compte vendeur est requis.");

    const { data, error } = await supabase
      .from("seller_promos")
      .select("*")
      .eq("seller_id", sellerId)
      .eq("issuer", "seller")
      .order("created_at", { ascending: false });

    if (error)
      return jsonError(
        500,
        `Lecture des promotions impossible : ${error.message}`,
      );

    return jsonOk({
      promos: ((data ?? []) as Array<Record<string, unknown>>).map(mapPromoRow),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const payload = await readJsonBody(request);
    if (payload.marketing === true) {
      const { supabase, sellerId, actor } = await requireSeller(request);
      if (!sellerId) return jsonError(403, "Compte vendeur nécessaire.");
      if ((payload.offer as any)?.coins !== false)
        return jsonError(400, "Coupon attendu.");
      const rate = await supabase.rpc("consume_rate_limit", {
        p_key: "benefits:offer:" + actor,
        p_limit: 30,
        p_window_seconds: 60,
      });
      if (rate.error || rate.data !== true)
        return jsonError(429, "Réessayez dans une minute.");
      return jsonOk(await saveOffer(supabase, actor, sellerId, payload));
    }
    const validation = validatePromoInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Promotion invalide.", validation.errors);
    }

    const { supabase, sellerId } = await requireSeller(request);
    if (!sellerId) return jsonError(403, "Un compte vendeur est requis.");
    if (validation.value.promo_type === "coupon")
      return jsonError(409, "Créez les coupons dans Espace vendeur → Coupons et promotions.");

    const rawId = typeof payload.promoId === "string" ? payload.promoId : null;
    const promoId = rawId && UUID_RE.test(rawId) ? rawId : null;

    if (promoId) {
      // La promotion doit appartenir au vendeur connecté.
      const { data: existing, error: readError } = await supabase
        .from("seller_promos")
        .select("id, seller_id,phase,live_id,promo_type")
        .eq("id", promoId)
        .maybeSingle();

      if (readError)
        return jsonError(500, `Lecture impossible : ${readError.message}`);
      if (!existing || String(existing.seller_id) !== sellerId) {
        return jsonError(404, "Promotion introuvable pour ce vendeur.");
      }

      if (existing.phase !== "legacy" || existing.live_id || existing.promo_type === "coupon")
        return jsonError(409, "Utilisez le gestionnaire de coupons.");
      const { error } = await supabase
        .from("seller_promos")
        .update(validation.value)
        .eq("id", promoId)
        .eq("phase", "legacy")
        .eq("seller_id", sellerId);

      if (error)
        return jsonError(500, `Mise à jour impossible : ${error.message}`);
      return jsonOk({ promoId, updated: true });
    }

    const { data, error } = await supabase
      .from("seller_promos")
      .insert({ seller_id: sellerId, ...validation.value })
      .select("id")
      .maybeSingle();

    if (error) return jsonError(500, `Création impossible : ${error.message}`);
    return jsonOk({ promoId: data?.id ?? null, created: true }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const promoId = getQueryParam(request, "promoId");
    if (!promoId || !UUID_RE.test(promoId)) {
      return jsonError(400, "Identifiant de promotion invalide.");
    }

    const { supabase, sellerId } = await requireSeller(request);
    if (!sellerId) return jsonError(403, "Un compte vendeur est requis.");

    const { data, error } = await supabase
      .from("seller_promos")
      .delete()
      .eq("phase", "legacy")
      .is("live_id", null)
      .eq("id", promoId)
      .eq("seller_id", sellerId)
      .select("id");

    if (error)
      return jsonError(500, `Suppression impossible : ${error.message}`);
    if (!data || data.length === 0) {
      return jsonError(404, "Promotion introuvable pour ce vendeur.");
    }

    return jsonOk({ deleted: data.length });
  } catch (error) {
    return handleApiError(error);
  }
}

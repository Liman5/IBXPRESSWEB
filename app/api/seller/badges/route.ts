/**
 * IBXpress – Bandeaux dynamiques du vendeur (migration 40).
 *
 * GET    : modèles disponibles + réglages du vendeur connecté.
 * POST   : active / personnalise un bandeau (texte, emoji, animation, ciblage).
 * DELETE : retire un réglage (?presetId=…&scope=all|product&productId=…).
 *
 * Le vendeur est déduit de la session : impossible de modifier les bandeaux d'un
 * autre vendeur. Les modèles et leurs règles automatiques viennent du serveur
 * (`app/lib/badges/catalog.ts`), jamais du client.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { loadSellerIdForUser } from "../../../lib/delivery/missionService";
import { BADGE_PRESETS } from "../../../lib/badges/catalog";
import { normalizeBadgeSetting } from "../../../lib/badges/resolve";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

async function requireSeller(request: Request) {
  const user = await requireUser(request);
  const supabase = createServiceClient();
  const sellerId = await loadSellerIdForUser(supabase, user.id);
  return { supabase, sellerId };
}

export async function GET(request: Request): Promise<Response> {
  try {
    const { supabase, sellerId } = await requireSeller(request);
    if (!sellerId) return jsonError(403, "Un compte vendeur est requis.");

    const { data, error } = await supabase
      .from("product_badges")
      .select("*")
      .eq("seller_id", sellerId);

    if (error) return jsonError(500, `Lecture des bandeaux impossible : ${error.message}`);

    return jsonOk({
      presets: BADGE_PRESETS,
      settings: data ?? [],
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const payload = await readJsonBody(request);
    const setting = normalizeBadgeSetting(payload);
    if (!setting) {
      return jsonError(400, "Bandeau inconnu : utilisez un modèle de la liste.");
    }

    const { supabase, sellerId } = await requireSeller(request);
    if (!sellerId) return jsonError(403, "Un compte vendeur est requis.");

    // Le produit ciblé doit appartenir au vendeur.
    if (setting.scope === "product" && setting.productId) {
      const { data: product } = await supabase
        .from("products")
        .select("id, seller_id")
        .eq("id", setting.productId)
        .maybeSingle();
      if (!product || String(product.seller_id) !== sellerId) {
        return jsonError(404, "Produit introuvable pour ce vendeur.");
      }
    }

    // Un réglage existant pour ce couple (modèle, portée) est remplacé : on évite
    // ainsi les doublons que deux index partiels n'interdiraient pas côté client.
    let existingQuery = supabase
      .from("product_badges")
      .select("id")
      .eq("seller_id", sellerId)
      .eq("preset_id", setting.presetId)
      .eq("scope", setting.scope);

    existingQuery =
      setting.scope === "product"
        ? existingQuery.eq("product_id", setting.productId)
        : existingQuery.is("product_id", null);

    const { data: existing, error: readError } = await existingQuery.maybeSingle();
    if (readError) return jsonError(500, `Lecture impossible : ${readError.message}`);

    const values = {
      seller_id: sellerId,
      preset_id: setting.presetId,
      scope: setting.scope,
      product_id: setting.scope === "product" ? setting.productId : null,
      custom_text: setting.customText,
      emoji: setting.emoji,
      animation: setting.animation,
      enabled: setting.enabled,
    };

    const { data, error } = existing?.id
      ? await supabase.from("product_badges").update(values).eq("id", existing.id).select("id").maybeSingle()
      : await supabase.from("product_badges").insert(values).select("id").maybeSingle();

    if (error) return jsonError(500, `Enregistrement impossible : ${error.message}`);
    return jsonOk({ badgeId: data?.id ?? null, updated: Boolean(existing?.id) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const presetId = getQueryParam(request, "presetId");
    if (!presetId) return jsonError(400, "Modèle de bandeau manquant.");

    const scope = getQueryParam(request, "scope") === "product" ? "product" : "all";
    const productId = getQueryParam(request, "productId");

    const { supabase, sellerId } = await requireSeller(request);
    if (!sellerId) return jsonError(403, "Un compte vendeur est requis.");

    let query = supabase
      .from("product_badges")
      .delete()
      .eq("seller_id", sellerId)
      .eq("preset_id", presetId)
      .eq("scope", scope);

    if (scope === "product") {
      if (!productId || !UUID_RE.test(productId)) {
        return jsonError(400, "Produit ciblé invalide.");
      }
      query = query.eq("product_id", productId);
    } else {
      query = query.is("product_id", null);
    }

    const { data, error } = await query.select("id");
    if (error) return jsonError(500, `Suppression impossible : ${error.message}`);

    return jsonOk({ deleted: (data ?? []).length });
  } catch (error) {
    return handleApiError(error);
  }
}

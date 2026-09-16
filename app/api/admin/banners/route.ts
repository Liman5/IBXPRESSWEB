/**
 * IBXpress – administration des bannières du marketplace (migration 42).
 *
 * GET    : toutes les bannières (actives et inactives) + campagnes à valider.
 * POST   : création ou modification d'une bannière.
 * DELETE : suppression (`?bannerId=…`).
 *
 * L'ADMIN peut soit téléverser sa propre publicité, soit laisser la bannière
 * d'une CAMPAGNE VENDEUR : approuver une campagne crée automatiquement sa
 * bannière (`POST /api/admin/campaigns`).
 */

import { getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";
import {
  loadBanners,
  mapBannerRow,
  mapCampaignRow,
  validateBannerInput,
} from "../../../lib/marketplace/bannerService";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    const [bannersRes, campaignsRes] = await Promise.all([
      supabase.from("marketplace_banners").select("*").order("position", { ascending: true }),
      supabase.from("seller_campaigns").select("*").order("created_at", { ascending: false }),
    ]);

    if (bannersRes.error) {
      return jsonError(500, `Bannières indisponibles : ${bannersRes.error.message}`);
    }
    if (campaignsRes.error) {
      return jsonError(500, `Campagnes indisponibles : ${campaignsRes.error.message}`);
    }

    const campaignRows = campaignsRes.data ?? [];
    const sellerIds = [...new Set(campaignRows.map((row) => String(row.seller_id)))];
    const names = new Map<string, string>();
    if (sellerIds.length > 0) {
      const { data: sellers } = await supabase
        .from("seller_profiles")
        .select("id, shop_name")
        .in("id", sellerIds);
      for (const seller of sellers ?? []) names.set(String(seller.id), String(seller.shop_name ?? ""));
    }

    return jsonOk({
      banners: (bannersRes.data ?? []).map((row) => mapBannerRow(row as never)),
      campaigns: campaignRows.map((row) =>
        mapCampaignRow(row as never, names.get(String(row.seller_id)) ?? null),
      ),
      placements: Object.keys(await loadBanners(supabase)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = await readJsonBody(request);
    const validation = validateBannerInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Bannière invalide.", validation.errors);
    }

    const supabase = createServiceClient();
    const body = payload as Record<string, unknown>;
    const bannerId = typeof body.bannerId === "string" && UUID_RE.test(body.bannerId) ? body.bannerId : null;

    if (bannerId) {
      const { error } = await supabase
        .from("marketplace_banners")
        .update(validation.value)
        .eq("id", bannerId);
      if (error) return jsonError(500, `Mise à jour impossible : ${error.message}`);
      return jsonOk({ bannerId, updated: true });
    }

    const { data, error } = await supabase
      .from("marketplace_banners")
      .insert({ ...validation.value, created_by: admin.id })
      .select("id")
      .maybeSingle();

    if (error) return jsonError(500, `Création impossible : ${error.message}`);
    return jsonOk({ bannerId: data?.id ?? null, created: true }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const bannerId = getQueryParam(request, "bannerId");
    if (!bannerId || !UUID_RE.test(bannerId)) {
      return jsonError(400, "Identifiant de bannière invalide.");
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("marketplace_banners")
      .delete()
      .eq("id", bannerId)
      .select("id");

    if (error) return jsonError(500, `Suppression impossible : ${error.message}`);
    if (!data || data.length === 0) return jsonError(404, "Bannière introuvable.");
    return jsonOk({ deleted: data.length });
  } catch (error) {
    return handleApiError(error);
  }
}

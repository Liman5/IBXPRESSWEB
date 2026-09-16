/**
 * IBXpress – campagnes de sponsoring du vendeur (migration 42).
 *
 * GET  : campagnes du vendeur connecté, avec leur statut réel.
 * POST : soumission d'une nouvelle campagne (statut TOUJOURS « pending »).
 *
 * Le vendeur fournit une image (R2), un titre, un lien et l'emplacement
 * souhaité. **Aucune publication automatique** : la bannière n'est créée
 * qu'après validation de l'administration. Aucun paiement n'est encaissé par la
 * plateforme (aucun prestataire connecté) : le champ `amountNote` est purement
 * informatif.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { loadSellerIdForUser } from "../../../lib/delivery/missionService";
import { mapCampaignRow, validateBannerInput } from "../../../lib/marketplace/bannerService";

export const dynamic = "force-dynamic";

/** Emplacements qu'un vendeur peut réserver (l'admin garde les autres). */
const SELLER_PLACEMENTS = ["top", "sponsored", "trending", "new_products", "mid", "bottom"];

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();
    const sellerId = await loadSellerIdForUser(supabase, user.id);
    if (!sellerId) return jsonError(403, "Un compte vendeur est requis.");

    const { data, error } = await supabase
      .from("seller_campaigns")
      .select("*")
      .eq("seller_id", sellerId)
      .order("created_at", { ascending: false });

    if (error) return jsonError(500, `Campagnes indisponibles : ${error.message}`);

    return jsonOk({ campaigns: (data ?? []).map((row) => mapCampaignRow(row as never)) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);
    const validation = validateBannerInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Campagne invalide.", validation.errors);
    }

    const placement = String(validation.value.placement);
    if (!SELLER_PLACEMENTS.includes(placement)) {
      return jsonError(400, "Emplacement non réservable par un vendeur.");
    }

    const title = String(validation.value.title ?? "").trim();
    if (title.length < 3) return jsonError(400, "Un titre de campagne est requis.");

    const supabase = createServiceClient();
    const sellerId = await loadSellerIdForUser(supabase, user.id);
    if (!sellerId) return jsonError(403, "Un compte vendeur est requis.");

    const { data, error } = await supabase
      .from("seller_campaigns")
      .insert({
        seller_id: sellerId,
        title,
        subtitle: validation.value.subtitle,
        image_url: validation.value.image_url,
        link_url: validation.value.link_url,
        placement,
        // Statut forcé : le vendeur ne peut pas s'auto-approuver.
        status: "pending",
        starts_at: validation.value.starts_at,
        ends_at: validation.value.ends_at,
        amount_note: typeof payload.amountNote === "string" ? payload.amountNote.slice(0, 200) : null,
      })
      .select("id")
      .maybeSingle();

    if (error) return jsonError(500, `Envoi impossible : ${error.message}`);

    return jsonOk(
      {
        campaignId: data?.id ?? null,
        status: "pending",
        notice:
          "Campagne envoyée : elle sera affichée dans le marketplace après validation par IBXpress.",
      },
      201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}

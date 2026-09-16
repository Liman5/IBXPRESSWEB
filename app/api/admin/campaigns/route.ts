/**
 * IBXpress – campagnes de sponsoring : validation par l'administration.
 *
 * POST { campaignId, action: "approve" | "reject" | "end", adminNote? }
 *
 * Approuver une campagne CRÉE AUTOMATIQUEMENT sa bannière dans l'emplacement
 * choisi par le vendeur : elle apparaît alors dans le marketplace sans
 * intervention supplémentaire. Rejeter ou terminer la campagne DÉSACTIVE la
 * bannière correspondante.
 *
 * ⚠️ Aucun prestataire de paiement n'est connecté : la validation ne déclenche
 * aucun encaissement. Le montant éventuel reste une simple mention (amount_note).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";
import { mapCampaignRow } from "../../../lib/marketplace/bannerService";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const ACTIONS = ["approve", "reject", "end"] as const;

export async function POST(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = await readJsonBody(request);

    const campaignId = typeof payload.campaignId === "string" ? payload.campaignId : "";
    if (!UUID_RE.test(campaignId)) return jsonError(400, "Campagne invalide.");

    const action = typeof payload.action === "string" ? payload.action : "";
    if (!(ACTIONS as readonly string[]).includes(action)) {
      return jsonError(400, "Action inconnue : utilisez approve, reject ou end.");
    }

    const adminNote =
      typeof payload.adminNote === "string" && payload.adminNote.trim().length > 0
        ? payload.adminNote.trim().slice(0, 500)
        : null;

    const supabase = createServiceClient();

    const { data: campaign, error: readError } = await supabase
      .from("seller_campaigns")
      .select("*")
      .eq("id", campaignId)
      .maybeSingle();

    if (readError) return jsonError(500, `Lecture impossible : ${readError.message}`);
    if (!campaign) return jsonError(404, "Campagne introuvable.");

    const status = action === "approve" ? "approved" : action === "reject" ? "rejected" : "ended";

    const { error: updateError } = await supabase
      .from("seller_campaigns")
      .update({ status, admin_note: adminNote, reviewed_by: admin.id, reviewed_at: new Date().toISOString() })
      .eq("id", campaignId);

    if (updateError) return jsonError(500, `Mise à jour impossible : ${updateError.message}`);

    if (status === "approved") {
      // La bannière reprend l'image, le titre et le lien de la campagne.
      const { error: bannerError } = await supabase.from("marketplace_banners").upsert(
        {
          placement: campaign.placement,
          kind: "seller_campaign",
          title: campaign.title,
          subtitle: campaign.subtitle,
          image_url: campaign.image_url,
          link_url: campaign.link_url,
          seller_id: campaign.seller_id,
          campaign_id: campaign.id,
          is_active: true,
          starts_at: campaign.starts_at,
          ends_at: campaign.ends_at,
          created_by: admin.id,
        },
        { onConflict: "campaign_id" },
      );

      if (bannerError) {
        return jsonError(500, `Campagne validée mais bannière non publiée : ${bannerError.message}`);
      }
    } else {
      // Rejet / fin de campagne : la bannière est retirée du marketplace.
      await supabase
        .from("marketplace_banners")
        .update({ is_active: false })
        .eq("campaign_id", campaignId);
    }

    const { data: refreshed } = await supabase
      .from("seller_campaigns")
      .select("*")
      .eq("id", campaignId)
      .maybeSingle();

    return jsonOk({
      campaign: refreshed ? mapCampaignRow(refreshed as never) : null,
      status,
      // Rappel explicite : aucun encaissement n'est géré par la plateforme.
      paymentNote:
        "Aucun prestataire de paiement n'est connecté : le règlement de la campagne doit être traité hors plateforme.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

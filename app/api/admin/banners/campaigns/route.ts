/**
 * IBXpress – Administration de la régie publicitaire : CAMPAGNES.
 *
 * GET  /api/admin/banners/campaigns?status=&placement=  → toutes les campagnes.
 * POST /api/admin/banners/campaigns  { campaignId, action, note }
 *      → valider, refuser, mettre en pause, reprendre, terminer, activer.
 * PUT  /api/admin/banners/campaigns  { ...campagne, price?, activate? }
 *      → l'administration CRÉE SA PROPRE BANNIÈRE (offerte par défaut).
 *
 * L'argent ne circule jamais ici sans passer par le registre : une bannière
 * offerte a un prix de 0 et ne génère aucun mouvement.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import {
  applyCampaignAction,
  CAMPAIGN_ACTIONS,
  campaignStats,
  createCampaign,
  deleteCampaign,
  listAllCampaigns,
  loadPlacements,
  loadSettings,
  payCampaign,
  runTick,
} from "../../../../lib/banners/bannerService";
import { validateBannerCampaignInput } from "../../../../lib/banners/validation";

import { notifyAdsDecision } from "../../../../lib/notifications/integrations";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    await runTick(supabase);

    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const placementCode = url.searchParams.get("placement");

    const campaigns = await listAllCampaigns(supabase, { status, placementCode, limit: 200 });

    // Vue d'ensemble : ce qui est réellement en train de tourner, tout de suite.
    const running = campaigns.filter((campaign) => campaign.status === "active");

    /*
     * REVENUS PUBLICITAIRES = argent RÉELLEMENT ENCAISSÉ.
     *
     * On ne compte donc QUE les campagnes réglées :
     *   * `pending_payment` n'a rien payé ;
     *   * `cancelled` / `rejected` / `draft` non plus (ou plus) ;
     *   * une bannière de la MAISON (administration) est offerte : elle est
     *     exclue, sinon elle gonflerait artificiellement le chiffre.
     *
     * C'est ce qui rendait le total instable : il incluait des campagnes jamais
     * encaissées, et il baissait dès qu'une ligne disparaissait.
     */
    const ids=campaigns.filter(c=>c.kind==="seller").map(c=>c.id);
    const charges=ids.length?await supabase.from("ledger_transactions").select("banner_campaign_id,amount,currency").eq("tx_type","banner_campaign").eq("status","posted").in("banner_campaign_id",ids):{data:[],error:null};
    if(charges.error)return jsonError(503,"Règlements indisponibles.");
    const paid=new Map((charges.data??[]).map(t=>[t.banner_campaign_id,t]));

    const totals = campaigns.reduce(
      (acc, campaign) => ({
        impressions: acc.impressions + campaign.impressions,
        clicks: acc.clicks + campaign.clicks,
        revenue:
          acc.revenue +
          (paid.get(campaign.id)?.currency===campaign.currency ? Number(paid.get(campaign.id)?.amount??0) : 0),
      }),
      { impressions: 0, clicks: 0, revenue: 0 },
    );

    return jsonOk({
      campaigns,
      summary: {
        total: campaigns.length,
        running: running.length,
        queued: campaigns.filter((campaign) => ["paid", "pending_review", "scheduled"].includes(campaign.status)).length,
        awaitingReview: campaigns.filter((campaign) => campaign.status === "pending_review").length,
        ...totals,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const campaignId = typeof payload.campaignId === "string" ? payload.campaignId : "";
    if (!UUID_RE.test(campaignId)) return jsonError(400, "Campagne invalide.");

    const action = typeof payload.action === "string" ? payload.action : "";
    if (action==="studio_approve" || action==="studio_correct") {
      const {data,error}=await supabase.from("banner_campaigns").select("studio_review,status,payer_id").eq("id",campaignId).maybeSingle();
      if(error || !data?.studio_review || data.status!=="draft") return jsonError(409,"Ce brouillon ne peut plus être vérifié.");
      const note=typeof payload.note==="string"?payload.note.trim().slice(0,500):"";
      if(action==="studio_correct"&&!note) return jsonError(400,"Renseignez le motif de correction.");
      const decision=action==="studio_approve"?"human_approved":"corrections";
      const reviewedAt=new Date().toISOString();
      const {data:updated,error:writeError}=await supabase.from("banner_campaigns").update({
        studio_review:{...data.studio_review,decision,moderatedAt:reviewedAt,note},
        status:action==="studio_approve"?"pending_payment":"rejected",reviewed_by:admin.id,reviewed_at:reviewedAt,admin_note:note||null
      }).eq("id",campaignId).eq("status","draft").select("id").maybeSingle();
      if(writeError || !updated) return jsonError(409,"Le brouillon a changé. Rechargez la liste.");
      if(data.payer_id) await notifyAdsDecision(supabase,{userId:data.payer_id,campaignId,
        decision:decision==="human_approved"?"Votre publicité est validée. Vous pouvez confirmer le paiement.":"Votre publicité doit être corrigée."});
      await supabase.from("ads_interventions").insert({campaign_id:campaignId,actor:admin.id,action,note});
      return jsonOk({message:"Décision enregistrée."});
    }
    if (!(CAMPAIGN_ACTIONS as readonly string[]).includes(action)) {
      return jsonError(400, "Action inconnue.");
    }

    // Statistiques jointes : l'administration suit l'événement sans changer d'écran.
    const campaign = await applyCampaignAction(supabase, campaignId, action, {
      actorId: admin.id,
      isAdmin: true,
      note: typeof payload.note === "string" ? payload.note : null,
    });

    await supabase.from("ads_interventions").insert({campaign_id:campaignId,actor:admin.id,action,note:typeof payload.note==="string"?payload.note.slice(0,500):null});
    const stats = await campaignStats(supabase, campaignId);

    return jsonOk({ campaign, stats, message: "Campagne mise à jour." });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const id = new URL(request.url).searchParams.get("id") ?? "";
    const supabase = createServiceClient();

    const report = await deleteCampaign(supabase, id);

    // Le message dit exactement ce qui s'est passé : la bannière disparaît de
    // la vitrine, et le visuel est retiré du stockage quand il n'est plus utilisé.
    return jsonOk({
      ...report,
      message: report.imageRemoved
        ? "Campagne supprimée et visuel retiré du stockage."
        : `Campagne supprimée. ${report.imageNote ?? ""}`.trim(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const [{ settings }, placements] = await Promise.all([
      loadSettings(supabase),
      loadPlacements(supabase, { onlyActive: true }),
    ]);

    const validation = validateBannerCampaignInput(payload, {
      placements: placements.map((placement) => ({
        code: placement.code,
        label: placement.label,
        width: placement.width,
        height: placement.height,
      })),
      settings: {
        max_days: settings.maxDays,
        allow_future_booking: settings.allowFutureBooking,
        // Bannière de la MAISON : l'absence d'adresse n'est pas un refus. L'admin
        // peut annoncer une opération sans lien de destination.
        allowMissingTarget: true,
      },
    });

    if (!validation.ok || !validation.value) {
      return jsonError(400, "Bannière refusée.", validation.errors);
    }

    /*
     * BANNIÈRE DE LA MAISON : TOUJOURS OFFERTE.
     *
     * Une bannière créée par l'administration est une annonce IBXpress : elle ne
     * se facture pas à elle-même. Le prix est donc FORCÉ à 0 côté serveur, quel
     * que soit ce que le navigateur envoie — sinon un montant laissé dans le
     * formulaire débitait le portefeuille de l'administration pour rien.
     */
    const price = 0;

    const campaign = await createCampaign(supabase, {
      payerId: admin.id,
      sellerId: typeof payload.sellerId === "string" && UUID_RE.test(payload.sellerId) ? payload.sellerId : null,
      kind: "admin",
      value: validation.value,
      isSandbox: false,
      forcedPrice: price,
      adminNote: typeof payload.adminNote === "string" ? payload.adminNote : null,
    });

    const payment = await payCampaign(supabase, campaign.id, admin.id);

    // L'administration veut voir sa bannière tout de suite : on l'active.
    let finalCampaign = payment.campaign;
    if (payment.paid && payload.activate !== false) {
      finalCampaign = await applyCampaignAction(supabase, campaign.id, "activate", {
        actorId: admin.id,
        isAdmin: true,
      });
    }

    return jsonOk(
      {
        campaign: finalCampaign,
        paid: payment.paid,
        /*
         * MESSAGE HONNÊTE. Si le règlement n'a pas abouti (solde insuffisant),
         * on ne peut pas annoncer une bannière « diffusée » : on relaie la raison
         * exacte renvoyée par le registre.
         */
        message: payment.paid
          ? price > 0
            ? "Bannière créée et réglée depuis votre solde."
            : "Bannière créée et diffusée (offerte par IBXpress)."
          : payment.message || "Bannière créée, mais non réglée (voir le portefeuille IBX).",
      },
      201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}

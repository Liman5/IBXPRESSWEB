import { analyzeStudio, studioImage, studioFingerprint } from "../../../../lib/banners/studioReview";
/**
 * IBXpress – Régie publicitaire : une campagne (propriétaire).
 *
 * GET  /api/banners/campaigns/{id}          → la campagne + ses statistiques.
 * POST /api/banners/campaigns/{id}          → { action: "pay"|"pause"|"resume"|"cancel"|"end" }
 *
 * Le serveur revalide qui agit et depuis quel état : une action interdite est
 * refusée, jamais « rattrapée » par l'interface.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import {
  applyCampaignAction,
  campaignStats,
  getCampaign,
  payCampaign,
  runTick,
} from "../../../../lib/banners/bannerService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ campaignId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { campaignId } = await context.params;
    if (!UUID_RE.test(campaignId)) return jsonError(400, "Campagne invalide.");

    const supabase = createServiceClient();
    await runTick(supabase);

    const campaign = await getCampaign(supabase, campaignId);
    if (!campaign) return jsonError(404, "Campagne introuvable.");
    if (campaign.payerId !== user.id) return jsonError(403, "Cette campagne ne vous appartient pas.");

    const stats = await campaignStats(supabase, campaignId);
    return jsonOk({ campaign, stats });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { campaignId } = await context.params;
    if (!UUID_RE.test(campaignId)) return jsonError(400, "Campagne invalide.");

    const payload = await readJsonBody(request);
    const action = typeof payload.action === "string" ? payload.action : "";
    const supabase = createServiceClient();

    if (action === "review") {
      // Ne déclenche jamais de paiement. La décision humaine reste prioritaire.
      const {data:c,error}=await supabase.from("banner_campaigns").select("*")
        .eq("id",campaignId).eq("payer_id",user.id).eq("status","draft").maybeSingle();
      if(error || !c || c.studio_review?.decision!=="human" || !c.studio_review.acceptedAt || !c.seller_id)
        return jsonError(409,"Ce brouillon ne peut plus être analysé.");
      const owner=await supabase.from("seller_profiles").select("id").eq("id",c.seller_id).eq("user_id",user.id).maybeSingle();
      if(!owner.data) return jsonError(403,"Accès à la boutique requis.");
      const {data:slot}=await supabase.from("banner_placements").select("width,height").eq("code",c.placement_code).eq("is_active",true).maybeSingle();
      if(!slot) return jsonError(409,"Emplacement indisponible.");
      const product=c.objective==="product" ? (await supabase.from("products").select("name,price,old_price").eq("seller_id",c.seller_id).eq("id",c.product_id).maybeSingle()).data : null;
      if(c.objective==="product" && (!product || (c.studio_review.renderedPrice!=null && Number(product.price)!==Number(c.studio_review.renderedPrice))))
        return jsonError(409,"Le produit a changé. Préparez un nouveau visuel.");
      const limit=Number(process.env.IBX_ADS_REVIEW_LIMIT??5);
      const quota=await supabase.rpc("consume_rate_limit",{p_key:"ibx-ads-review:"+user.id,p_limit:Number.isFinite(limit)?Math.max(1,Math.min(30,limit)):5,p_window_seconds:3600});
      if(quota.error || quota.data!==true) return jsonError(429,"Réessayez la vérification un peu plus tard.");
      try {
        const bytes=await studioImage(user.id,c.image_url,c.image_key);
        const context={format:[slot.width,slot.height],objective:c.objective,title:c.title,subtitle:c.subtitle,product,destination:c.target_url};
        const review=await analyzeStudio(bytes,context);
        const approved=review.decision==="approved";
        const updated=await supabase.from("banner_campaigns").update({
          studio_review:{...review,acceptedAt:c.studio_review.acceptedAt,renderedPrice:c.studio_review.renderedPrice,version:2,fingerprint:studioFingerprint(bytes,context)},
          status:approved && !c.wallet_transaction_id?"pending_payment":"draft"
        }).eq("id",campaignId).eq("payer_id",user.id).eq("status","draft").eq("updated_at",c.updated_at).eq("studio_review->>decision","human").select("id").maybeSingle();
        if(!updated.data) return jsonError(409,"Rechargez la campagne pour consulter sa dernière version.");
        return jsonOk({campaign:await getCampaign(supabase,campaignId),paid:false,message:approved?"Visuel validé. Confirmez la publication.":review.decision==="human"?"Vérification humaine en attente. Aucun débit.":"Corrigez le visuel avant publication."});
      } catch {return jsonError(503,"Analyse temporairement indisponible. Votre brouillon est conservé.");}
    }

    // Reprendre un paiement en attente (solde rechargé entre-temps).
    if (action === "pay" || action === "publish") {
      const result = await payCampaign(supabase, campaignId, user.id, action==="publish");
      return jsonOk({
        campaign: result.campaign,
        paid: result.paid,
        message: result.message,
        walletType: result.walletType,
        availableBefore: result.availableBefore,
        availableAfter: result.availableAfter,
      });
    }

    const campaign = await applyCampaignAction(supabase, campaignId, action, {
      actorId: user.id,
      isAdmin: false,
      note: typeof payload.note === "string" ? payload.note : null,
    });

    return jsonOk({ campaign, message: "Campagne mise à jour." });
  } catch (error) {
    return handleApiError(error);
  }
}

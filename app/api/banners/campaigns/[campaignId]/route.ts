import {
  analyzeStudio,
  studioImage,
  studioFingerprint,
} from "../../../../lib/banners/studioReview";
/**
 * IBXpress – Régie publicitaire : une campagne (propriétaire).
 *
 * GET  /api/banners/campaigns/{id}          → la campagne + ses statistiques.
 * POST /api/banners/campaigns/{id}          → { action: "pay"|"pause"|"resume"|"cancel"|"end" }
 *
 * Le serveur revalide qui agit et depuis quel état : une action interdite est
 * refusée, jamais « rattrapée » par l'interface.
 */

import {
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "../../../../lib/http";
import {
  createServiceClient,
  requireUser,
} from "../../../../lib/supabaseServer";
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

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

async function paymentProof(
  db: ReturnType<typeof createServiceClient>,
  id: string,
  user: string,
) {
  const { data: c } = await db
    .from("banner_campaigns")
    .select("wallet_transaction_id,price,currency,is_sandbox")
    .eq("id", id)
    .eq("payer_id", user)
    .maybeSingle();
  if (!c?.wallet_transaction_id || c.is_sandbox) return null;
  const { data: tx } = await db
    .from("ledger_transactions")
    .select("id,amount,currency,created_at")
    .eq("id", c.wallet_transaction_id)
    .eq("banner_campaign_id", id)
    .eq("created_by", user)
    .eq("tx_type", "banner_campaign")
    .eq("status", "posted")
    .eq("amount", c.price)
    .eq("currency", c.currency)
    .maybeSingle();
  if (!tx) return null;
  const reversed = await db
    .from("ledger_transactions")
    .select("id")
    .eq("reverses_transaction_id", tx.id)
    .eq("status", "posted")
    .limit(1);
  if (reversed.error || reversed.data?.length) return null;
  return {
    reference: tx.id,
    amount: Number(tx.amount),
    currency: tx.currency,
    date: tx.created_at,
  };
}

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { campaignId } = await context.params;
    if (!UUID_RE.test(campaignId)) return jsonError(400, "Campagne invalide.");

    const supabase = createServiceClient();
    await runTick(supabase);

    const campaign = await getCampaign(supabase, campaignId);
    if (!campaign) return jsonError(404, "Campagne introuvable.");
    if (campaign.payerId !== user.id)
      return jsonError(403, "Cette campagne ne vous appartient pas.");

    const stats = await campaignStats(supabase, campaignId);
    return jsonOk({
      campaign,
      stats,
      proof: await paymentProof(supabase, campaignId, user.id),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { campaignId } = await context.params;
    if (!UUID_RE.test(campaignId)) return jsonError(400, "Campagne invalide.");

    const payload = await readJsonBody(request);
    const action = typeof payload.action === "string" ? payload.action : "";
    const supabase = createServiceClient();

    if(action==="refund"){
      const {data,error}=await supabase.rpc("cancel_banner_reservation",{cid:campaignId,actor:user.id})
      if(error||!data){const {data:c}=await supabase.from("banner_campaigns").select("id").eq("id",campaignId).eq("payer_id",user.id).eq("status","scheduled").maybeSingle();if(c)await supabase.from("ads_interventions").insert({campaign_id:c.id,actor:user.id,action:"Échec du remboursement"});}
      if(error||!data)return jsonError(409,"Réservation non remboursable ou déjà démarrée.")
      return jsonOk({campaign:await getCampaign(supabase,campaignId),message:"Réservation annulée. Votre remboursement a été crédité sur votre Wallet IBX. Référence "+data})
    }
    if(action==="discard"){
      const {data,error}=await supabase.rpc("discard_banner_draft",{cid:campaignId,actor:user.id})
      if(error||!data)return jsonError(409,"Brouillon protégé ou introuvable.")
      return jsonOk({deleted:true})
    }
    if (action === "receipt") {
      const proof = await paymentProof(supabase, campaignId, user.id);
      const c = await getCampaign(supabase, campaignId);
      if (!c || c.payerId !== user.id || !proof)
        return jsonError(409, "Aucun paiement confirmé pour cette campagne.");
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF();
      pdf
        .setFillColor("#151C2C")
        .rect(0, 0, 210, 42, "F")
        .setTextColor("#FFFFFF")
        .setFontSize(22)
        .text("IBXpress Ads", 18, 23);
      pdf
        .setFontSize(12)
        .text("Reçu publicitaire", 18, 33)
        .setTextColor("#142034");
      const rows = [
        ["Campagne", c.title],
        ["Identifiant", c.id],
        ["Annonceur", c.sellerName ?? user.id],
        ["Emplacement", c.placementLabel ?? c.placementCode],
        ["Durée", c.days + " j"],
        ["Paiement", "Wallet IBX"],
        ["Transaction", proof.reference],
        ["Date", new Date(proof.date).toISOString()],
      ];
      rows.forEach(([label, value], index) => {
        const y = 60 + index * 19;
        pdf.setFontSize(10).setTextColor("#536176").text(label, 18, y);
        pdf
          .setTextColor("#152232")
          .text(
            pdf
              .splitTextToSize(String(value).replace(/[\\r\\n]/g, " "), 120)
              .slice(0, 3),
            70,
            y,
          );
      });
      pdf
        .setFontSize(16)
        .setTextColor("#D85810")
        .text(
          "Montant payé     " + proof.amount + " " + proof.currency,
          18,
          225,
        );
      const response = jsonOk({
        filename: "IBXpress-Ads-" + c.id + ".pdf",
        pdf: Buffer.from(pdf.output("arraybuffer")).toString("base64"),
      });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    if(["archive","restore"].includes(action)){
      const update=supabase.from("banner_campaigns").update({archived_at:action==="restore"?null:new Date().toISOString()}).eq("id",campaignId).eq("payer_id",user.id).eq("kind","seller").in("status",["expired","cancelled","rejected"])
      const result = await update.select("id").maybeSingle();
      if (!result.data)
        return jsonError(
          409,
          "Cette campagne ne peut pas être retirée dans son état actuel.",
        );
      return jsonOk({
        campaign: await getCampaign(supabase, campaignId),
        message:
          action === "restore" ? "Campagne restaurée." : "Campagne retirée.",
      });
    }
    if (action === "review") {
      // Ne déclenche jamais de paiement. La décision humaine reste prioritaire.
      const { data: c, error } = await supabase
        .from("banner_campaigns")
        .select("*")
        .eq("id", campaignId)
        .eq("payer_id", user.id)
        .eq("status", "draft")
        .maybeSingle();
      if (
        error ||
        !c ||
        !["human", "corrections"].includes(c.studio_review?.decision) ||
        !c.studio_review.acceptedAt ||
        !c.seller_id
      )
        return jsonError(409, "Ce brouillon ne peut plus être analysé.");
      const owner = await supabase
        .from("seller_profiles")
        .select("id")
        .eq("id", c.seller_id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (!owner.data) return jsonError(403, "Accès à la boutique requis.");
      const { data: slot } = await supabase
        .from("banner_placements")
        .select("width,height")
        .eq("code", c.placement_code)
        .eq("is_active", true)
        .maybeSingle();
      if (!slot) return jsonError(409, "Emplacement indisponible.");
      const product =
        c.objective === "product"
          ? (
              await supabase
                .from("products")
                .select("name,price,old_price")
                .eq("seller_id", c.seller_id)
                .eq("id", c.product_id)
                .maybeSingle()
            ).data
          : null;
      if (
        c.objective === "product" &&
        (!product ||
          (c.studio_review.renderedPrice != null &&
            Number(product.price) !== Number(c.studio_review.renderedPrice)))
      )
        return jsonError(
          409,
          "Le produit a changé. Préparez un nouveau visuel.",
        );
      const limit = Number(process.env.IBX_ADS_REVIEW_LIMIT ?? 5);
      const quota = await supabase.rpc("consume_rate_limit", {
        p_key: "ibx-ads-review:" + user.id,
        p_limit: Number.isFinite(limit) ? Math.max(1, Math.min(30, limit)) : 5,
        p_window_seconds: 3600,
      });
      if (quota.error || quota.data !== true)
        return jsonError(429, "Réessayez la vérification un peu plus tard.");
      try {
        const bytes = await studioImage(user.id, c.image_url, c.image_key,payload.localRender);
        const context = {
          mode: c.studio_review.design?.mode,
          format: [slot.width, slot.height],
          objective: c.objective,
          title: c.title,
          subtitle: c.subtitle,
          product,
          destination: c.product_id||c.shop_id||c.target_url,
        };
        const review = await analyzeStudio(bytes, context);
        if(review.decision==="human"&&review.reason?.includes("indisponible"))await supabase.from("ads_interventions").insert({campaign_id:campaignId,actor:user.id,action:"Vérification indisponible"});
        const approved = review.decision === "approved";
        const updated = await supabase
          .from("banner_campaigns")
          .update({
            studio_review: {
              ...review,deferred:c.studio_review.deferred,formatWidth:c.studio_review.formatWidth,formatHeight:c.studio_review.formatHeight,
              design: c.studio_review.design,
              catalogPrice: product?.price,
              acceptedAt: c.studio_review.acceptedAt,
              renderedPrice: c.studio_review.renderedPrice,
              version: 2,
              fingerprint: studioFingerprint(bytes, context),
            },
            status:
              approved && !c.wallet_transaction_id
                ? "pending_payment"
                : "draft",
          })
          .eq("id", campaignId)
          .eq("payer_id", user.id)
          .eq("status", "draft")
          .eq("updated_at", c.updated_at)
          .eq("studio_review->>decision", c.studio_review.decision)
          .select("id")
          .maybeSingle();
        if (!updated.data)
          return jsonError(
            409,
            "Rechargez la campagne pour consulter sa dernière version.",
          );
        return jsonOk({
          campaign: await getCampaign(supabase, campaignId),
          paid: false,
          message: approved
            ? "Visuel validé. Confirmez la publication."
            : review.decision === "human"
              ? "Vérification humaine en attente. Aucun débit."
              : "Corrigez le visuel avant publication.",
        });
      } catch {
        await supabase.from("ads_interventions").insert({campaign_id:campaignId,actor:user.id,action:"Échec de vérification"});
        return jsonError(
          503,
          "Analyse temporairement indisponible. Votre brouillon est conservé.",
        );
      }
    }

    // Reprendre un paiement en attente (solde rechargé entre-temps).
    if(action==="pay")return jsonError(409,"Confirmez le devis avant de payer.");
    if (action === "publish" || action === "confirm") {
      const result = await payCampaign(
        supabase,
        campaignId,
        user.id,
        action === "publish",
        action === "confirm"
          ? {
              localRender:payload.localRender,revision: String(payload.revision),
              wallet: String(payload.wallet),
            }
          : undefined,
      );
      return jsonOk({
        campaign: result.campaign,
        proof: result.paid
          ? await paymentProof(supabase, campaignId, user.id)
          : null,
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

/**
 * IBXpress – Régie publicitaire : campagnes du vendeur.
 *
 * GET  /api/banners/campaigns  → les campagnes de la personne connectée.
 * POST /api/banners/campaigns  → crée la campagne PUIS la règle depuis le solde IBX.
 *
 * Le prix n'est jamais envoyé par le client : il est calculé par la base
 * (`banner_price_for`), puis débité par le registre
 * (`wallet_charge_banner_campaign`) avec une clé d'idempotence — un rejeu ne
 * débite jamais deux fois.
 */

import {
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { loadSellerIdForUser } from "../../../lib/delivery/missionService";
import {
  createCampaign,
  listCampaignsForUser,
  loadPlacements,
  loadSettings,
  payCampaign,
  payerWalletBalances,
  placementOccupancy,
  runTick,
} from "../../../lib/banners/bannerService";
import {
  analyzeStudio,
  studioImage,
  studioFingerprint,
  verifyStudioReceipt,
} from "../../../lib/banners/studioReview";
import { validateBannerCampaignInput } from "../../../lib/banners/validation";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    await runTick(supabase);

    const sellerId = await loadSellerIdForUser(supabase, user.id);

    const [campaigns, wallets] = await Promise.all([
      listCampaignsForUser(supabase, user.id, sellerId),
      payerWalletBalances(supabase, user.id),
    ]);

    return jsonOk({ campaigns, sellerId, wallets });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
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
      },
    });

    if (!validation.ok || !validation.value) {
      return jsonError(400, "Campagne refusée.", validation.errors);
    }

    const placement = placements.find(
      (entry) => entry.code === validation.value!.placementCode,
    )!;

    // Capacité atteinte : selon le réglage, on met en file d'attente ou on refuse.
    const capacityMode = placement.capacityMode ?? settings.capacityMode;
    if (capacityMode === "refuse") {
      const occupancy = await placementOccupancy(supabase, placement);
      if (occupancy.free <= 0) {
        return jsonError(
          409,
          "Cet emplacement est actuellement complet. Choisissez un autre emplacement ou une autre date.",
          {
            placement: placement.code,
            capacity: placement.capacity,
            active: occupancy.active,
          },
        );
      }
    }

    const sellerId = await loadSellerIdForUser(supabase, user.id);

    const value = validation.value;
    if (value.objective === "shop" && value.shopId !== sellerId)
      return jsonError(403, "Cette boutique ne vous appartient pas.");
    let product: {
      name: string;
      price: number;
      old_price: number | null;
    } | null = null;
    if (value.objective === "product") {
      const lookup = await supabase
        .from("products")
        .select("name,price,old_price")
        .eq("seller_id", sellerId ?? "")
        .eq("id", value.productId!)
        .maybeSingle();
      if (lookup.error || !lookup.data)
        return jsonError(403, "Ce produit ne vous appartient pas.");
      product = lookup.data as {
        name: string;
        price: number;
        old_price: number | null;
      };
    }

    const studioAsset = [value.imageKey, value.imageUrl].some(
      (entry) => typeof entry === "string" && entry.includes("/studio-"),
    );
    if (studioAsset && payload.submitForReview !== true)
      return jsonError(
        409,
        "Les visuels du studio doivent être vérifiés avant paiement.",
      );
    if (payload.submitForReview === true) {
      if (!sellerId) return jsonError(403, "Un compte vendeur est requis.");
      if (payload.acceptRules !== true)
        return jsonError(400, "Acceptez les standards publicitaires IBXpress.");
      if (!verifyStudioReceipt(user.id, payload))
        return jsonError(400, "Le visuel a changé. Préparez-le de nouveau.");
      if (
        payload.renderedPrice != null &&
        Number(payload.renderedPrice) !== Number(product?.price)
      )
        return jsonError(409, "Le prix a changé. Préparez un nouveau visuel.");
      // Verify schema and limit before reading anything from R2 or calling IBX AI.
      const cutoff = new Date(Date.now() - 3600000).toISOString();
      const recent = await supabase
        .from("banner_campaigns")
        .select("studio_review")
        .eq("payer_id", user.id)
        .gte("created_at", cutoff)
        .not("studio_review", "is", null);
      if (recent.error)
        return jsonError(
          503,
          "Le studio est temporairement indisponible. Votre visuel est conservé.",
        );
      const options = (payload.design ?? {}) as Record<string, unknown>;
      const design = Object.fromEntries(
        [
          "mode",
          "templateId",
          "uploadUrl",
          "background",
          "accent",
          "ink",
          "showPrice",
          "position",
        ]
          .filter(
            (k) =>
              typeof options[k] === "boolean" ||
              typeof options[k] === "number" ||
              (typeof options[k] === "string" && options[k].length <= 2048),
          )
          .map((k) => [k, options[k]]),
      );
      const editId =
        typeof payload.editId === "string" ? payload.editId : undefined;
      const revision =
        typeof payload.revision === "string" ? payload.revision : undefined;
      if (editId) {
        const { data: previous } = await supabase
          .from("banner_campaigns")
          .select("status,wallet_transaction_id,updated_at")
          .eq("id", editId)
          .eq("payer_id", user.id)
          .eq("seller_id", sellerId)
          .maybeSingle();
        if (
          !previous ||
          previous.updated_at !== revision ||
          previous.wallet_transaction_id ||
          !["draft", "rejected", "pending_payment"].includes(previous.status)
        )
          return jsonError(409, "Brouillon indisponible ou déjà payé.");
      }
      const contexts = {
        mode: design.mode,
        format: [placement.width, placement.height],
        objective: value.objective,
        title: value.title,
        subtitle: value.subtitle,
        product,
        destination: value.targetUrl,
      };
      const bytes = await studioImage(user.id, value.imageUrl, value.imageKey);
      const fingerprint = studioFingerprint(bytes, contexts);
      const cached = await supabase
        .from("banner_campaigns")
        .select("studio_review")
        .eq("payer_id", user.id)
        .eq("studio_review->>fingerprint", fingerprint)
        .limit(1)
        .maybeSingle();
      if (cached.error) return jsonError(503, "Vérification indisponible.");
      const cachedReview = editId
        ? undefined
        : (cached.data?.studio_review as Record<string, unknown> | undefined);
      const configured = Number(process.env.IBX_ADS_REVIEW_LIMIT ?? 5);
      const limit = Number.isFinite(configured)
        ? Math.max(1, Math.min(30, configured))
        : 5;
      if (!cachedReview || payload.humanReview === true) {
        const quota = await supabase.rpc("consume_rate_limit", {
          p_key: "ibx-ads-review:" + user.id,
          p_limit: limit,
          p_window_seconds: 3600,
        });
        if (quota.error)
          return jsonError(
            503,
            "La vérification est temporairement indisponible. Réessayez plus tard.",
          );
        if (quota.data !== true)
          return jsonError(429, "Limite horaire de vérifications atteinte.");
      }
      const review =
        payload.humanReview === true
          ? {
              ...cachedReview,
              decision: "human",
              reason: "Vérification humaine demandée.",
            }
          : (cachedReview ?? (await analyzeStudio(bytes, contexts)));
      const campaign = await createCampaign(supabase, {
        editId,
        revision,
        payerId: user.id,
        sellerId,
        kind: "seller",
        value: { ...value, isDynamic: false },
        isSandbox: settings.sandboxEnabled,
        studioReview: {
          ...review,
          design,
          catalogPrice: product?.price ?? null,
          fingerprint,
          acceptedAt: new Date().toISOString(),
          version: 1,
          renderedPrice: payload.renderedPrice ?? null,
        },
      });
      return jsonOk(
        {
          campaign,
          paid: false,
          notice:
            review.decision === "approved"
              ? "Visuel validé. Confirmez le règlement depuis la campagne."
              : "La campagne est enregistrée sans débit.",
        },
        201,
      );
    }

    const campaign = await createCampaign(supabase, {
      payerId: user.id,
      sellerId,
      kind: "seller",
      value: validation.value,
      isSandbox: settings.sandboxEnabled,
    });

    const result = await payCampaign(supabase, campaign.id, user.id);

    return jsonOk(
      {
        campaign: result.campaign,
        paid: result.paid,
        message: result.message,
        walletType: result.walletType,
        availableBefore: result.availableBefore,
        availableAfter: result.availableAfter,
        notice: result.paid
          ? "Votre campagne est enregistrée. IBXpress gère la programmation, la file d'attente et la rotation."
          : "Votre campagne est enregistrée mais reste à régler : rechargez votre solde IBX puis reprenez le paiement.",
      },
      result.paid ? 201 : 202,
    );
  } catch (error) {
    return handleApiError(error);
  }
}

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
  listAllCampaigns,
  loadPlacements,
  loadSettings,
  payCampaign,
  runTick,
} from "../../../../lib/banners/bannerService";
import { validateBannerCampaignInput } from "../../../../lib/banners/validation";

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
    const totals = campaigns.reduce(
      (acc, campaign) => ({
        impressions: acc.impressions + campaign.impressions,
        clicks: acc.clicks + campaign.clicks,
        revenue: acc.revenue + (campaign.status === "pending_payment" ? 0 : campaign.price),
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
    if (!(CAMPAIGN_ACTIONS as readonly string[]).includes(action)) {
      return jsonError(400, "Action inconnue.");
    }

    // Statistiques jointes : l'administration suit l'événement sans changer d'écran.
    const campaign = await applyCampaignAction(supabase, campaignId, action, {
      actorId: admin.id,
      isAdmin: true,
      note: typeof payload.note === "string" ? payload.note : null,
    });

    const stats = await campaignStats(supabase, campaignId);

    return jsonOk({ campaign, stats, message: "Campagne mise à jour." });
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
      },
    });

    if (!validation.ok || !validation.value) {
      return jsonError(400, "Bannière refusée.", validation.errors);
    }

    const price = payload.price === undefined || payload.price === null ? 0 : Number(payload.price);
    if (!Number.isFinite(price) || price < 0) return jsonError(400, "Prix invalide.");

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
        message: price > 0
          ? "Bannière créée et réglée depuis votre solde."
          : "Bannière créée et diffusée (offerte par IBXpress).",
      },
      201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}

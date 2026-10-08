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

    // Reprendre un paiement en attente (solde rechargé entre-temps).
    if (action === "pay") {
      const result = await payCampaign(supabase, campaignId, user.id);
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

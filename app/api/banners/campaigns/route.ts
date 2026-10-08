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

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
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

    const placement = placements.find((entry) => entry.code === validation.value!.placementCode)!;

    // Capacité atteinte : selon le réglage, on met en file d'attente ou on refuse.
    const capacityMode = placement.capacityMode ?? settings.capacityMode;
    if (capacityMode === "refuse") {
      const occupancy = await placementOccupancy(supabase, placement);
      if (occupancy.free <= 0) {
        return jsonError(
          409,
          "Cet emplacement est actuellement complet. Choisissez un autre emplacement ou une autre date.",
          { placement: placement.code, capacity: placement.capacity, active: occupancy.active },
        );
      }
    }

    const sellerId = await loadSellerIdForUser(supabase, user.id);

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

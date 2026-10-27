/**
 * IBXpress – Administration de la régie publicitaire : EMPLACEMENTS.
 *
 * GET  /api/admin/banners/placements → tous les emplacements, actifs ou non,
 *                                      avec leur occupation réelle et leur grille.
 * POST /api/admin/banners/placements → crée ou met à jour un emplacement.
 *
 * C'est ici que l'administration fixe le FORMAT (largeur × hauteur) : le vendeur
 * n'a donc jamais à connaître un nombre de pixels.
 */

import { handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import {
  loadPlacements,
  loadSettings,
  placementOccupancy,
  placementShutdownReport,
  runTick,
  savePlacement,
} from "../../../../lib/banners/bannerService";
import { buildPricingGrid, explicitPricesFromSettings } from "../../../../lib/banners/pricing";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    await runTick(supabase);

    const [{ settings }, placements] = await Promise.all([
      loadSettings(supabase),
      loadPlacements(supabase, { onlyActive: false }),
    ]);

    const explicitPrices = explicitPricesFromSettings(settings as unknown as Record<string, unknown>);

    const enriched = await Promise.all(
      placements.map(async (placement) => {
        const occupancy = await placementOccupancy(supabase, placement);
        return {
          ...placement,
          ...occupancy,
          pricing: buildPricingGrid({
            days: settings.offeredDays,
            placementPrice24h: placement.price24h,
            basePrice24h: settings.basePrice24h,
            explicitPrices,
            discount7dPercent: settings.discount7dPercent,
          }),
        };
      }),
    );

    // Règle explicite : les campagnes DÉJÀ PAYÉES sur un emplacement désactivé
    // continuent jusqu'à leur terme ; l'administration en est prévenue ici.
    const shutdownWarnings = await placementShutdownReport(supabase);

    return jsonOk({ placements: enriched, currency: settings.currency, shutdownWarnings });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const placement = await savePlacement(supabase, payload);
    return jsonOk({ placement, message: "Emplacement enregistré." }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

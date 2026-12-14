import art from "../../../lib/banners/art.json";
import photos from "../../../lib/banners/studioAssets.json";
/**
 * IBXpress – Régie publicitaire : catalogue public.
 *
 * GET /api/banners/catalog
 *
 * Renvoie tout ce qu'il faut pour construire l'écran « Promouvoir » :
 *   * les emplacements disponibles avec leur FORMAT (largeur × hauteur) ;
 *   * l'occupation réelle de chacun (campagnes en diffusion, en attente, places
 *     libres) — un vendeur voit immédiatement s'il peut réserver maintenant ;
 *   * la GRILLE DE PRIX (1 à 7 jours, tarifs de l'administration) ;
 *   * les réglages publics utiles (durées proposées, validation automatique…).
 *
 * Route PUBLIQUE : aucune donnée privée (aucune campagne, aucun nom de vendeur).
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient } from "../../../lib/supabaseServer";
import {
  loadPlacements,
  loadSettings,
  placementOccupancy,
  runTick,
} from "../../../lib/banners/bannerService";
import { buildPricingGrid, explicitPricesFromSettings } from "../../../lib/banners/pricing";

import { configuredTemplates } from "../../../lib/banners/studio";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const supabase = createServiceClient();

    // On fait d'abord « battre » la régie : expirations, activations et file
    // d'attente sont ainsi à jour au moment où le vendeur regarde.
    await runTick(supabase);

    const [{ settings, available }, placements] = await Promise.all([
      loadSettings(supabase),
      loadPlacements(supabase, { onlyActive: true }),
    ]);

    if (!available || placements.length === 0) {
      // Migration 82 non appliquée : on le dit, sans casser l'écran.
      return jsonOk({
        available: false,
        currency: settings.currency,
        notice:
          "Le système de publicité n'est pas encore activé sur cette installation (migration 82 à exécuter).",
        settings: null,
        placements: [],
      });
    }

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

    const policy=(await supabase.from("banner_settings").select("studio_policy").eq("id",1).maybeSingle()).data?.studio_policy
    return jsonOk({
      hero:policy?.hero||photos.hero.url,
      art:[...art,...(policy?.extra||[])],
      available: true,
      currency: settings.currency,
      settings: {
        basePrice24h: settings.basePrice24h,
        offeredDays: settings.offeredDays,
        maxDays: settings.maxDays,
        autoApprove: settings.autoApprove,
        capacityMode: settings.capacityMode,
        allowFutureBooking: settings.allowFutureBooking,
        sandboxEnabled: settings.sandboxEnabled,
        discount7dPercent: settings.discount7dPercent,
      },
      placements: enriched,
      studioTemplates: configuredTemplates(settings.studioTemplates).filter(template=>template.enabled),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * IBXpress – Régie publicitaire : diffusion (vitrine).
 *
 * GET /api/banners/serve?placement=HOME_HERO
 *
 * Renvoie les bannières RÉELLEMENT diffusables pour un emplacement, déjà
 * ordonnées selon le mode de rotation de l'emplacement (équitable, pondéré ou
 * aléatoire). Chaque bannière porte son `campaignId` : c'est lui qui permet
 * d'enregistrer une impression ou un clic (statistiques réelles).
 *
 * Route PUBLIQUE : aucune donnée privée n'y transite.
 */

import { handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient } from "../../../lib/supabaseServer";
import { loadPlacements, loadServingBanners, runTick } from "../../../lib/banners/bannerService";
import { rotationOrder } from "../../../lib/banners/rotation";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const code = new URL(request.url).searchParams.get("placement");
    if (!code) return jsonError(400, "Indiquez l'emplacement à servir (paramètre « placement »).");

    const supabase = createServiceClient();

    // La vitrine est l'endroit le plus fréquenté : c'est ici que le « battement »
    // a le plus de chances de tourner, et donc que les campagnes s'activent.
    await runTick(supabase);

    const placements = await loadPlacements(supabase, { onlyActive: true });
    const placement = placements.find((entry) => entry.code === code.toUpperCase());
    if (!placement) return jsonError(404, "Emplacement inconnu.");

    const banners = await loadServingBanners(supabase, placement.code);

    // Graine = tranche de temps : deux appels rapprochés donnent le même ordre
    // (pas de clignotement), mais l'ordre évolue au fil de la journée.
    const seed = Math.floor(Date.now() / 15000);

    return jsonOk({
      placement: {
        code: placement.code,
        label: placement.label,
        width: placement.width,
        height: placement.height,
        rotationMode: placement.rotationMode,
      },
      banners: rotationOrder(banners, { mode: placement.rotationMode, seed }),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

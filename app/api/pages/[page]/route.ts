/**
 * IBXpress – Composition d'une page (PUBLIC).
 *
 * GET /api/pages/[page]            → sections ACTIVES, dans l'ordre
 *     ?ref=<slug|id>               → composition propre à une catégorie, un
 *                                    produit ou une boutique (phase 2)
 *
 * Route publique : elle ne expose QUE l'organisation de la page (ordre, nom,
 * type, configuration d'affichage). Aucune donnée privée, aucun réglage
 * financier, aucun brouillon de campagne.
 *
 * Tant que la migration 84 n'est pas exécutée, la composition par défaut est
 * renvoyée (`available: false`) : la page d'accueil reste utilisable.
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient } from "../../../lib/supabaseServer";
import { loadSections } from "../../../lib/pages/pageService";
import { visibleSections } from "../../../lib/pages/sectionTypes";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ page: string }> },
): Promise<Response> {
  try {
    const { page } = await context.params;
    const ref = new URL(request.url).searchParams.get("ref") ?? "";
    const supabase = createServiceClient();

    const { sections, available, notice } = await loadSections(supabase, page, ref);

    return jsonOk({
      page,
      available,
      notice,
      sections: visibleSections(sections),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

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
import { loadCategoryImages, loadSections } from "../../../lib/pages/pageService";
import { defaultSections, visibleSections } from "../../../lib/pages/sectionTypes";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ page: string }> },
): Promise<Response> {
  try {
    const { page } = await context.params;
    const ref = new URL(request.url).searchParams.get("ref") ?? "";
    const supabase = createServiceClient();

    let result = await loadSections(supabase, page, ref);

    /*
     * Ciblage : une catégorie (ou un produit) qui n'a PAS sa propre composition
     * reçoit celle de la page entière (`page_ref = ''`). On évite ainsi de
     * recopier la configuration pour chaque catégorie, tout en gardant la
     * possibilité d'en personnaliser une seule.
     */
    let scope = "exact";
    if (ref && result.sections.length === 0) {
      result = await loadSections(supabase, page, "");
      scope = "default";
    }

    // Visuels DÉFINITIFS des catégories (vides tant que la migration 85 n'est pas
    // exécutée : la vitrine garde ses images de maquette).
    const categoryImages = await loadCategoryImages(supabase);

    /*
     * Page pas encore configurée par l'administration (aucune ligne) : on sert la
     * composition PAR DÉFAUT de cette page, pour que la vitrine reste toujours
     * composée. L'administration, elle, voit la vérité (liste vide dans son
     * écran) et peut ajouter ou réordonner ses sections.
     */
    let sections = visibleSections(result.sections);
    const composedFrom = sections.length > 0 ? "database" : "defaults";
    if (sections.length === 0 && result.available) {
      sections = visibleSections(defaultSections(page));
    }

    return jsonOk({
      page,
      ref,
      scope,
      composedFrom,
      available: result.available,
      reason: result.reason,
      diagnostic: result.diagnostic,
      notice: result.notice,
      sections,
      categoryImages,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

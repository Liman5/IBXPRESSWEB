/**
 * IBXpress – Administration : organisation des pages.
 *
 * GET    /api/admin/pages?page=home&ref=      → TOUTES les sections (même désactivées)
 * PATCH  /api/admin/pages                     → { id, label, kind, isEnabled, settings }
 * POST   /api/admin/pages                     → { action: "create" | "reorder", ... }
 * DELETE /api/admin/pages?id=<uuid>           → supprime une section
 *
 * L'administration seule peut écrire : `requireAdmin` vérifie le jeton AVANT
 * toute écriture. Aucun nom de section, aucun ordre, aucun emplacement n'est
 * codé en dur : tout ce qui est enregistré ici pilote réellement la page.
 */

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";
import {
  createSection,
  deleteSection,
  loadCategoryImages,
  loadProductOptions,
  loadSections,
  saveOrder,
  saveCategoryImage,
  saveSection,
} from "../../../lib/pages/pageService";

export const dynamic = "force-dynamic";

type Payload = Record<string, unknown>;

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const url = new URL(request.url);
    const page = url.searchParams.get("page") ?? "home";
    const ref = url.searchParams.get("ref") ?? "";
    const supabase = createServiceClient();

    const result = await loadSections(supabase, page, ref);

    // `withProducts=1` : la liste des produits publiés, pour la SÉLECTION
    // MANUELLE d'une section (nom + photo, jamais un identifiant à l'aveugle).
    const products =
      url.searchParams.get("withProducts") === "1" ? await loadProductOptions(supabase) : [];

    // Visuels définitifs des catégories (prioritaires sur la maquette de test).
    const categoryImages = await loadCategoryImages(supabase);

    return jsonOk({
      page,
      available: result.available,
      notice: result.notice,
      reason: result.reason,
      diagnostic: result.diagnostic,
      sections: result.sections,
      products,
      categoryImages,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = (await readJsonBody(request)) as Payload;
    const supabase = createServiceClient();

    const section = await saveSection(supabase, String(payload.id ?? ""), payload, admin.id);
    return jsonOk({ section, message: "Section enregistrée." });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = (await readJsonBody(request)) as Payload;
    const supabase = createServiceClient();

    const action = String(payload.action ?? "");

    if (action === "reorder") {
      const applied = await saveOrder(
        supabase,
        String(payload.page ?? "home"),
        String(payload.ref ?? ""),
        payload.ids,
      );
      return jsonOk({ applied, message: "Ordre des sections enregistré." });
    }

    if (action === "create") {
      const section = await createSection(supabase, payload, admin.id);
      return jsonOk({ section, message: "Section ajoutée." });
    }

    // Visuel définitif d'une catégorie (vide = retour à la maquette de test).
    if (action === "categoryImage") {
      const saved = await saveCategoryImage(
        supabase,
        String(payload.slug ?? ""),
        String(payload.imageUrl ?? ""),
        payload.label ? String(payload.label) : null,
        admin.id,
      );
      return jsonOk({
        ...saved,
        message: saved.imageUrl ? "Visuel de catégorie enregistré." : "Visuel retiré : la maquette reprend.",
      });
    }

    throw new HttpError(400, "Action inconnue. Utilisez « create » ou « reorder ».");
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const id = new URL(request.url).searchParams.get("id") ?? "";
    const supabase = createServiceClient();

    await deleteSection(supabase, id);
    return jsonOk({ message: "Section supprimée." });
  } catch (error) {
    return handleApiError(error);
  }
}

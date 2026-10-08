/**
 * IBXpress – Administration de la régie publicitaire : RÉGLAGES.
 *
 * GET   /api/admin/banners/settings  → prix, durées, validation, simulation.
 * PATCH /api/admin/banners/settings  → enregistre les réglages.
 *
 * Rien ici n'est codé en dur dans l'application : tout ce que l'administration
 * saisit pilote réellement la tarification et l'activation des campagnes.
 */

import { handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import { loadSettings, saveSettings } from "../../../../lib/banners/bannerService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();
    const { settings, available } = await loadSettings(supabase);
    return jsonOk({ settings, available });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const settings = await saveSettings(supabase, payload, admin.id);
    return jsonOk({ settings, message: "Réglages enregistrés." });
  } catch (error) {
    return handleApiError(error);
  }
}

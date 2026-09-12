/**
 * IBXpress – Livraison : catalogue des transporteurs (§31).
 *
 * GET : liste les partenaires déclarés, en indiquant explicitement ceux pour
 *       lesquels AUCUN adapter réel n'est déployé (`implemented: false`).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireAdmin, requireUser } from "../../../lib/supabaseServer";
import { listProviderCatalog, setProviderActive } from "../../../lib/delivery/providerService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireUser(request);
    const supabase = createServiceClient();

    const providers = await listProviderCatalog(supabase);

    return jsonOk({
      providers,
      /** Aucun partenaire à API n'est intégré aujourd'hui. */
      apiPartnersImplemented: providers.some(
        (provider) => provider.implemented && provider.supportsApi,
      ),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Activation / désactivation d'un transporteur (administration seulement). */
export async function POST(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const payload = await readJsonBody(request);

    const code = typeof payload.code === "string" ? payload.code.trim().toLowerCase() : "";
    if (code.length === 0) return jsonError(400, "Précisez le transporteur visé.");
    if (typeof payload.isActive !== "boolean") {
      return jsonError(400, "Précisez « isActive » (true ou false).");
    }

    const supabase = createServiceClient();
    const provider = await setProviderActive(supabase, {
      code,
      isActive: payload.isActive,
      notes: typeof payload.notes === "string" ? payload.notes : undefined,
    });

    return jsonOk({ provider });
  } catch (error) {
    return handleApiError(error);
  }
}

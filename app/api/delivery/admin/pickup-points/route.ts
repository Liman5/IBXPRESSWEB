/**
 * IBXpress – Livraison : points relais (administration, §32).
 *
 * GET  : liste (tous statuts, ou ?active=1).
 * POST : crée ou met à jour un point relais (upsert par code).
 *
 * Les points relais sont publics en lecture (adresse de retrait) mais seuls
 * l'API serveur et l'administration les modifient.
 */

import { handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin, requireUser } from "../../../../lib/supabaseServer";
import { listPickupPoints, upsertPickupPoint } from "../../../../lib/delivery/pickupPointService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireUser(request);
    const supabase = createServiceClient();

    const url = new URL(request.url);
    const activeOnly = url.searchParams.get("active") === "1";

    const points = await listPickupPoints(supabase, { activeOnly });
    return jsonOk({ points });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const point = await upsertPickupPoint(supabase, payload as Record<string, unknown>);
    return jsonOk({ point }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}


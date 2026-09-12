/**
 * IBXpress – Livraison : points de collecte du vendeur (§6).
 *
 * POST   : créer un point de collecte
 * PATCH  : modifier un point de collecte (?id=...)
 * DELETE : supprimer un point de collecte (?id=...)
 *
 * Les coordonnées GPS du vendeur ne sont jamais publiques : elles ne sont
 * transmises qu'au livreur assigné, via l'API, pendant une mission active.
 */

import { HttpError, getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { assertDbOk, createServiceClient, requireSeller } from "../../../lib/supabaseServer";
import { mapPickupPointRow, toPickupPointRow } from "../../../lib/delivery/mappers";
import { validatePickupPointInput } from "../../../lib/delivery/validation";

export const dynamic = "force-dynamic";

function requireId(request: Request, body: Record<string, unknown>): string {
  const id = getQueryParam(request, "id") ?? (typeof body.id === "string" ? body.id : null);
  if (!id) throw new HttpError(400, "Identifiant de point de collecte requis.");
  return id;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);

    const validation = validatePickupPointInput(payload, sellerId);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Point de collecte invalide.", validation.errors);
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("seller_pickup_points")
      .insert(toPickupPointRow(validation.value))
      .select("*")
      .maybeSingle();

    assertDbOk(error, "seller_pickup_points");
    if (!data) throw new HttpError(500, "Le point de collecte n'a pas pu être créé.");

    return jsonOk({ pickupPoint: mapPickupPointRow(data) }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);
    const id = requireId(request, payload);

    const validation = validatePickupPointInput(payload, sellerId);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Point de collecte invalide.", validation.errors);
    }

    const { id: _ignored, ...row } = toPickupPointRow(validation.value);
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("seller_pickup_points")
      .update(row)
      .eq("id", id)
      .eq("seller_id", sellerId)
      .select("*")
      .maybeSingle();

    assertDbOk(error, "seller_pickup_points");
    if (!data) return jsonError(404, "Point de collecte introuvable.");

    return jsonOk({ pickupPoint: mapPickupPointRow(data) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const id = getQueryParam(request, "id");
    if (!id) throw new HttpError(400, "Identifiant de point de collecte requis.");

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("seller_pickup_points")
      .delete()
      .eq("id", id)
      .eq("seller_id", sellerId)
      .select("id");

    assertDbOk(error, "seller_pickup_points");
    if (!data || data.length === 0) return jsonError(404, "Point de collecte introuvable.");

    return jsonOk({ deleted: true, id });
  } catch (error) {
    return handleApiError(error);
  }
}

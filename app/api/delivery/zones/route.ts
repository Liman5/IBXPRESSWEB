/**
 * IBXpress – Livraison : zones desservies par le vendeur (§2).
 *
 * POST   : créer une zone
 * PATCH  : modifier une zone (?id=...)
 * DELETE : supprimer une zone (?id=...)
 *
 * Toutes les requêtes sont filtrées par seller_id issu du compte authentifié :
 * un vendeur ne peut pas toucher la zone d'un autre vendeur, même en
 * connaissant son identifiant.
 */

import { HttpError, getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { assertDbOk, createServiceClient, requireSeller } from "../../../lib/supabaseServer";
import { mapZoneRow, toZoneRow } from "../../../lib/delivery/mappers";
import { validateZoneInput } from "../../../lib/delivery/validation";

export const dynamic = "force-dynamic";

/** Violation d'unicité PostgreSQL : la zone existe déjà pour ce vendeur. */
const UNIQUE_VIOLATION = "23505";

function requireId(request: Request, body: Record<string, unknown>): string {
  const fromQuery = getQueryParam(request, "id");
  const fromBody = typeof body.id === "string" ? body.id : null;
  const id = fromQuery ?? fromBody;
  if (!id) throw new HttpError(400, "Identifiant de zone requis.");
  return id;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);

    const validation = validateZoneInput(payload, sellerId);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Zone invalide.", validation.errors);
    }

    const { id: _ignored, ...row } = toZoneRow(validation.value);
    const supabase = createServiceClient();
    const { data, error } = await supabase.from("delivery_zones").insert(row).select("*").maybeSingle();

    /**
     * `UNIQUE (seller_id, name)` : « Lomé - Agoè » ne peut exister qu'une fois
     * par vendeur. Un 409 explicite vaut mieux qu'une erreur SQL brute.
     */
    if (error && error.code === UNIQUE_VIOLATION) {
      return jsonError(409, `La zone « ${validation.value.name} » existe déjà pour votre boutique.`);
    }
    assertDbOk(error, "delivery_zones");
    if (!data) throw new HttpError(500, "La zone n'a pas pu être créée.");

    return jsonOk({ zone: mapZoneRow(data) }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);
    const id = requireId(request, payload);

    const validation = validateZoneInput(payload, sellerId);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Zone invalide.", validation.errors);
    }

    const { id: _ignored, ...row } = toZoneRow(validation.value);
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("delivery_zones")
      .update(row)
      .eq("id", id)
      .eq("seller_id", sellerId)
      .select("*")
      .maybeSingle();

    assertDbOk(error, "delivery_zones");
    if (!data) return jsonError(404, "Zone introuvable.");

    return jsonOk({ zone: mapZoneRow(data) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const id = getQueryParam(request, "id");
    if (!id) throw new HttpError(400, "Identifiant de zone requis.");

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("delivery_zones")
      .delete()
      .eq("id", id)
      .eq("seller_id", sellerId)
      .select("id");

    assertDbOk(error, "delivery_zones");
    if (!data || data.length === 0) return jsonError(404, "Zone introuvable.");

    return jsonOk({ deleted: true, id });
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * IBXpress – Livraison : tarifs du vendeur (§3 : 5 modèles de tarification).
 *
 * POST   : créer un tarif
 * PATCH  : modifier un tarif (?id=...)
 * DELETE : supprimer un tarif (?id=...)
 *
 * Rappel : aucun montant n'est validé côté client uniquement. Les montants
 * sont validés ici (modèle par modèle) puis utilisés par le calcul serveur
 * (app/lib/delivery/pricing.ts).
 */

import { HttpError, getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { assertDbOk, createServiceClient, requireSeller } from "../../../lib/supabaseServer";
import { mapRateRow, toRateRow } from "../../../lib/delivery/mappers";
import { validateRateInput } from "../../../lib/delivery/validation";

export const dynamic = "force-dynamic";

const UNIQUE_VIOLATION = "23505";

function requireId(request: Request, body: Record<string, unknown>): string {
  const id = getQueryParam(request, "id") ?? (typeof body.id === "string" ? body.id : null);
  if (!id) throw new HttpError(400, "Identifiant de tarif requis.");
  return id;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);

    const validation = validateRateInput(payload, sellerId);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Tarif invalide.", validation.errors);
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("delivery_rates")
      .insert(toRateRow(validation.value))
      .select("*")
      .maybeSingle();

    if (error && error.code === UNIQUE_VIOLATION) {
      return jsonError(409, "Un tarif existe déjà pour cette zone et ce mode de livraison.");
    }
    assertDbOk(error, "delivery_rates");
    if (!data) throw new HttpError(500, "Le tarif n'a pas pu être créé.");

    return jsonOk({ rate: mapRateRow(data) }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);
    const id = requireId(request, payload);

    const validation = validateRateInput(payload, sellerId);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Tarif invalide.", validation.errors);
    }

    const { id: _ignored, ...row } = toRateRow(validation.value);
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("delivery_rates")
      .update(row)
      .eq("id", id)
      .eq("seller_id", sellerId)
      .select("*")
      .maybeSingle();

    if (error && error.code === UNIQUE_VIOLATION) {
      return jsonError(409, "Un tarif existe déjà pour cette zone et ce mode de livraison.");
    }
    assertDbOk(error, "delivery_rates");
    if (!data) return jsonError(404, "Tarif introuvable.");

    return jsonOk({ rate: mapRateRow(data) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const id = getQueryParam(request, "id");
    if (!id) throw new HttpError(400, "Identifiant de tarif requis.");

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("delivery_rates")
      .delete()
      .eq("id", id)
      .eq("seller_id", sellerId)
      .select("id");

    assertDbOk(error, "delivery_rates");
    if (!data || data.length === 0) return jsonError(404, "Tarif introuvable.");

    return jsonOk({ deleted: true, id });
  } catch (error) {
    return handleApiError(error);
  }
}

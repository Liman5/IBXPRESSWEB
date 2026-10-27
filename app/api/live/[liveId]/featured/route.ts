/**
 * IBXpress – Live shopping : produit en vedette.
 *
 * POST /api/live/{liveId}/featured   { productId: uuid | null }
 *
 * Le produit doit appartenir au vendeur du live. La reponse contient le
 * produit RELU EN BASE (prix, stock) : le navigateur du vendeur n'est jamais cru.
 * Les spectateurs sont prevenus instantanement par un message de donnees
 * LiveKit envoye par le SERVEUR (un spectateur ne peut pas en envoyer).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { isUuid } from "../../../../lib/live/policy";
import { setFeaturedProduct } from "../../../../lib/live/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const supabase = createServiceClient();
    const product = await setFeaturedProduct(supabase, {
      liveId,
      userId: user.id,
      productId: payload.productId ?? null,
    });

    return jsonOk({ product });
  } catch (error) {
    return handleApiError(error);
  }
}

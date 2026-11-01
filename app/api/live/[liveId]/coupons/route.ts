/**
 * IBXpress – Coupons du live (Phase 4).
 *
 * GET  /api/live/{liveId}/coupons : coupon visible par les spectateurs (public).
 * POST /api/live/{liveId}/coupons : création (vendeur propriétaire uniquement).
 *
 * Aucun montant de remise n'est accepté depuis le client : la remise réelle est
 * calculée par `create_order` en base au moment du paiement.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { isUuid } from "../../../../lib/live/policy";
import { createLiveCoupon, getPublicLiveCoupon } from "../../../../lib/live/coupons";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    const supabase = createServiceClient();
    const coupon = await getPublicLiveCoupon(supabase, liveId);
    return jsonOk({ coupon });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const supabase = createServiceClient();
    const coupon = await createLiveCoupon(supabase, {
      liveId,
      userId: user.id,
      code: payload.code,
      discount: payload.discount,
      maxUses: payload.maxUses,
      minOrder: payload.minOrder,
      durationMinutes: payload.durationMinutes,
    });

    return jsonOk({ coupon }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

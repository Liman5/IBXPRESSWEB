/**
 * IBXpress – Coupon du live : désactivation par le vendeur propriétaire.
 *
 * DELETE /api/live/{liveId}/coupons/{couponId}
 */

import { handleApiError, jsonError, jsonOk } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";
import { isUuid } from "../../../../../lib/live/policy";
import { deactivateLiveCoupon } from "../../../../../lib/live/coupons";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string; couponId: string }>;
}

export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId, couponId } = await context.params;
    if (!isUuid(liveId) || !isUuid(couponId)) {
      return jsonError(400, "Identifiant invalide.");
    }

    const user = await requireUser(request);
    const supabase = createServiceClient();
    await deactivateLiveCoupon(supabase, { liveId, couponId, userId: user.id });
    return jsonOk({ disabled: true });
  } catch (error) {
    return handleApiError(error);
  }
}

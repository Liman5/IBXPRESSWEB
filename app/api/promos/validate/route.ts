/**
 * IBXpress – Validation d'un code promo (aperçu du panier).
 *
 * POST { items: [{ productId, quantity }], code }
 *   → 200 { ok: true, promo: {…}, eligibleSubtotal, discountAmount }
 *   → 400 { ok: false, error, details: { reason } }
 *
 * Route PUBLIQUE : elle sert uniquement à AFFICHER la remise avant paiement.
 * L'application réelle de la remise reste faite par la transaction
 * `public.create_order` (migration 47), avec exactement les mêmes règles — un
 * client ne peut donc pas fabriquer sa remise.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient,getRequestUser } from "../../../lib/supabaseServer";
import { validateOrderItemsOnly } from "../../../lib/orders/orderValidation";
import {
  PROMO_REJECTION_LABELS,
  PROMO_REJECTION_REASONS,
  computeEligibleSubtotal,
  evaluatePromoCoupon,
  findPromoCouponByCode,
  normalizePromoCode,
} from "../../../lib/promos/promoService";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    const payload = await readJsonBody(request);
    const body =
      typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};

    /*
     * On valide UNIQUEMENT les lignes du panier : à ce stade l'acheteur n'a pas
     * encore choisi d'adresse. Exiger l'adresse ici rendait tout code promo
     * invalide (« Adresse de livraison requise »).
     */
    const validation = validateOrderItemsOnly(body.items);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Panier invalide.", validation.errors);
    }

    const code = normalizePromoCode(body.code);
    if (!code) {
      return jsonError(400, PROMO_REJECTION_LABELS[PROMO_REJECTION_REASONS.CODE_MISSING], {
        reason: PROMO_REJECTION_REASONS.CODE_MISSING,
      });
    }

    const supabase = createServiceClient();
    const promo = await findPromoCouponByCode(supabase,code,(await getRequestUser(request))?.id);
    const eligibleSubtotal = promo
      ? await computeEligibleSubtotal(supabase, promo, validation.value)
      : 0;

    const evaluation = evaluatePromoCoupon({ promo, eligibleSubtotal });
    if (!evaluation.ok) {
      return jsonError(400, evaluation.message, { reason: evaluation.reason });
    }

    if (!promo) {
      return jsonError(400, PROMO_REJECTION_LABELS[PROMO_REJECTION_REASONS.CODE_INVALID], {
        reason: PROMO_REJECTION_REASONS.CODE_INVALID,
      });
    }

    return jsonOk({
      promo: {
        code: promo.code,
        label: promo.label,
        discountPercent: promo.discountPercent,
        minOrder: promo.minOrder,
        endDate: promo.endDate,
      },
      eligibleSubtotal,
      discountAmount: evaluation.discountAmount,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

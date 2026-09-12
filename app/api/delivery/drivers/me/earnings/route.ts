/**
 * IBXpress – Livraison : rémunérations du livreur connecté (§21, §28).
 *
 * GET : liste ses rémunérations + cumuls (en attente / disponible / versé).
 * Le livreur ne peut ni modifier son état ni déclencher un versement : la
 * lecture est la seule opération autorisée côté livreur.
 */

import { handleApiError, jsonOk } from "../../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../../lib/supabaseServer";
import { listDriverPayouts } from "../../../../../lib/delivery/payoutService";
import { DELIVERY_CONFIG } from "../../../../../lib/delivery/config";
import { explainPayoutState } from "../../../../../lib/delivery/payoutPolicy";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const { driverId } = await requireDriver(request);
    const supabase = createServiceClient();

    const { payouts, summary } = await listDriverPayouts(supabase, driverId);

    return jsonOk({
      payouts: payouts.map((payout) => ({
        ...payout,
        explanation: explainPayoutState(payout),
      })),
      summary,
      holdHours: DELIVERY_CONFIG.payout.holdHours,
      /** Aucun prestataire de paiement n'est intégré à ce stade. */
      payoutProviderConfigured: false,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * IBXpress – IBX AI : achat d'un forfait avec le Wallet IBX.
 *
 * GET  /api/ibx-ai/subscription/purchase?plan=decouverte
 *   → récapitulatif : plan (prix, crédits, durée) + solde Wallet + canAfford
 *
 * POST /api/ibx-ai/subscription/purchase
 *   { planCode, requestKey }
 *   → débit atomique du Wallet + activation + dotation de crédits
 *
 * SÉCURITÉ
 *   * identité = session serveur (`requireUser`) ; aucun `userId` accepté ;
 *   * le PRIX n'est jamais transmis par le client : il est lu en base ;
 *   * `requestKey` rend l'opération idempotente (double clic / rejeu) ;
 *   * aucune passerelle externe : Wallet IBX uniquement.
 */

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { assertIbxAiEnabled } from "../../../../lib/ibx-ai/flags";
import {
  purchaseSubscription,
  quotePurchase,
} from "../../../../lib/ibx-ai/subscriptions/purchaseService";
import { listPlans } from "../../../../lib/ibx-ai/subscriptions/plansService";
import { resolveUserAccess } from "../../../../lib/ibx-ai/subscriptions/subscriptionService";
import { notifyIbxAi } from "../../../../lib/ibx-ai/notify";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const url = new URL(request.url);
    const planCode = (url.searchParams.get("plan") ?? "").trim();

    const [plans, access] = await Promise.all([
      listPlans(supabase, { activeOnly: true }),
      resolveUserAccess(supabase, user.id),
    ]);

    if (!planCode) {
      return jsonOk({ plans, access });
    }

    const quote = await quotePurchase(supabase, user.id, planCode);
    return jsonOk({ plans, access, quote });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const body = await readJsonBody(request);
    const planCode = String(body.planCode ?? "").trim().toLowerCase();
    const requestKey = String(body.requestKey ?? "").trim();

    if (!/^[a-z0-9_-]{2,32}$/.test(planCode)) {
      throw new HttpError(400, "Forfait invalide.");
    }
    if (requestKey.length < 8 || requestKey.length > 120) {
      throw new HttpError(400, "Clé de demande invalide (8 à 120 caractères).");
    }

    const purchase = await purchaseSubscription(supabase, {
      userId: user.id,
      planCode,
      requestKey,
    });

    /* Réponse complète : l'app affiche immédiatement le nouvel état. */
    const access = await resolveUserAccess(supabase, user.id);

    /* Notification UNIQUEMENT pour un achat réel (jamais sur un rejeu). */
    if (!purchase.replayed) {
      await notifyIbxAi(supabase, { userId: user.id, kind: "purchase" });
    }

    return jsonOk({
      purchase,
      access,
      message: purchase.replayed
        ? "Cet achat a déjà été effectué : aucun nouveau débit."
        : `Forfait ${purchase.planCode} activé : ${purchase.amountXof} FCFA débités de votre Wallet IBX.`,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

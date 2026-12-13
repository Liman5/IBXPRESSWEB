/**
 * IBXpress – IBX AI : MES CRÉDITS.
 *
 * GET /api/ibx-ai/credits
 *   → solde disponible, réservé, prochaine expiration, lots récents,
 *     derniers mouvements, outils autorisés (nom + coût en crédits).
 *
 * Aucun coût n'est codé dans l'interface : ils viennent tous de cette réponse.
 * Aucun identifiant de compte n'est accepté : il vient de la session.
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { loadIbxAiSession } from "../../../lib/ibx-ai/context/session";
import { getCreditOverview } from "../../../lib/ibx-ai/credits/creditsService";
import { assertIbxAiEnabled } from "../../../lib/ibx-ai/flags";
import { publicToolList } from "../../../lib/ibx-ai/tools/registry";

import { visionConfigured } from "../../../lib/ibx-ai/routing";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);

    const overview = await getCreditOverview(session.supabase, session.userId);

    return jsonOk({
      balance: overview.balance,
      grants: overview.grants,
      entries: overview.entries,
      plan: session.plan
        ? {
            code: session.plan.code,
            name: session.plan.name,
            priceXofMonth: session.plan.priceXofMonth,
            monthlyCredits: session.plan.monthlyCredits,
            dailyRequestLimit: session.plan.dailyRequestLimit,
            graceDays: session.plan.graceDays,
          }
        : null,
      access: {
        hasAccess: session.access.hasAccess,
        status: session.access.status,
        inGrace: session.access.inGrace,
        endsAt: session.access.endsAt,
      },
      tools: publicToolList(session.pricing, session.plan, session.planOrder),
      /**
       * CONTEXTE RÉEL DE LA SESSION (source de vérité serveur).
       * Le mobile / le web affichent ce rôle — jamais une supposition locale.
       */
      context: {
        role: session.role,
        isSeller: session.sellerId !== null,
        shopName: session.sellerShopName,
        isAdmin: session.isAdmin,
        vision: visionConfigured(),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

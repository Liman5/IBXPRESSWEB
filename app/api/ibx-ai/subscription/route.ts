/**
 * IBXpress – IBX AI : MON abonnement (utilisateur connecté).
 *
 * GET /api/ibx-ai/subscription
 *   → { access, plans, events }
 *
 * RÈGLES
 *   * l'identité vient UNIQUEMENT de la session (`requireUser`) : aucun
 *     identifiant de compte n'est accepté dans l'URL ni dans le corps ;
 *   * un compte sans abonnement reçoit automatiquement le plan gratuit par
 *     défaut (source `auto_free`) — jamais un accès inventé ;
 *   * aucune donnée d'un autre compte n'est lisible ;
 *   * la route est fermée si l'atelier IBX AI est désactivé (`assertIbxAiEnabled`).
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { assertIbxAiEnabled } from "../../../lib/ibx-ai/flags";
import { listPlans } from "../../../lib/ibx-ai/subscriptions/plansService";
import {
  listSubscriptionEvents,
  resolveUserAccess,
} from "../../../lib/ibx-ai/subscriptions/subscriptionService";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();

    /* Identité serveur : le corps et l'URL ne peuvent désigner personne d'autre. */
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const [access, plans, events] = await Promise.all([
      resolveUserAccess(supabase, user.id),
      listPlans(supabase, { activeOnly: true }),
      listSubscriptionEvents(supabase, user.id, 10),
    ]);

    return jsonOk({ access, plans, events });
  } catch (error) {
    return handleApiError(error);
  }
}

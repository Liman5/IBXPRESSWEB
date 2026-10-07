/**
 * IBXpress – Webhook d'un partenaire de paiement.
 *
 * POST /api/wallet/webhooks/{provider}
 *
 * RÈGLE : cet appel n'a AUCUN droit particulier. Il ne peut créditer un
 * portefeuille que si, et seulement si :
 *   * la signature HMAC du corps BRUT est valide ;
 *   * la référence correspond à une intention connue ;
 *   * le montant et la devise correspondent à cette intention ;
 *   * l'événement n'a pas déjà été traité.
 * Tout événement (accepté OU refusé) est conservé dans `payment_webhooks`.
 */

import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import { createServiceClient } from "../../../../lib/supabaseServer";
import { processPaymentWebhook } from "../../../../lib/wallet/paymentWebhookService";
import { isKnownProvider, providerSecret } from "../../../../lib/wallet/webhook";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ provider: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { provider: rawProvider } = await context.params;
    const provider = String(rawProvider ?? "").toLowerCase();

    if (!isKnownProvider(provider)) {
      // Un partenaire inconnu est REFUSÉ : on ne devine pas comment vérifier sa
      // signature, et on n'accepte donc aucune annonce de paiement.
      return jsonError(404, "Partenaire de paiement inconnu.");
    }

    const rawBody = await request.text();
    if (rawBody.length === 0 || rawBody.length > 200_000) {
      return jsonError(400, "Corps de requête invalide.");
    }

    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return jsonError(400, "Corps JSON illisible.");
    }

    const supabase = createServiceClient();
    const result = await processPaymentWebhook(supabase, {
      provider,
      rawBody,
      payload,
      request,
      secret: providerSecret(provider),
    });

    // Toujours 200 : un partenaire qui reçoit une erreur rejoue indéfiniment le
    // même événement. Le statut réel est dans le corps et dans la base.
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}

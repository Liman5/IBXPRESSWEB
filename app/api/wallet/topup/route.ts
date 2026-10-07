/**
 * IBXpress – Recharge du portefeuille : création d'une intention de paiement.
 *
 * POST /api/wallet/topup  { amount, provider? }
 *   → enregistre une intention de recharge (montant borné, devise de référence).
 *
 * ⚠️ AUCUN ARGENT N'EST PRÉLEVÉ : le partenaire de paiement n'est pas activé. La
 * réponse le dit explicitement, avec la référence de l'intention. Dès qu'un compte
 * marchand sera ouvert, le même appel produira un paiement réel et le webhook
 * vérifié créditera le portefeuille.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { WALLET_CURRENCY } from "../../../lib/wallet/constants";
import { createTopupIntent } from "../../../lib/wallet/paymentIntentService";
import { validateTopupAmount } from "../../../lib/wallet/rules";
import { isKnownProvider, isProviderConfigured, type PaymentProvider } from "../../../lib/wallet/webhook";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const body = await readJsonBody(request);

    const validation = validateTopupAmount(Number(body.amount));
    if (!validation.ok) {
      return jsonError(400, validation.errors.join(" "), { errors: validation.errors });
    }

    const provider: PaymentProvider = isKnownProvider(body.provider) ? body.provider : "paystack";
    const supabase = createServiceClient();

    const intent = await createTopupIntent(supabase, {
      userId: user.id,
      amount: validation.amount,
      provider,
      currency: WALLET_CURRENCY,
    });

    return jsonOk({
      intent,
      /** Le connecteur est-il réellement configuré sur cette installation ? */
      providerConfigured: isProviderConfigured(provider),
      /** Le montant a-t-il été prélevé ? Toujours non tant que le PSP est inactif. */
      charged: false,
      message: isProviderConfigured(provider)
        ? "Intention enregistrée : poursuivez le paiement chez le partenaire."
        : "Intention enregistrée. Le partenaire de paiement n'est pas encore activé : aucun montant n'a été prélevé.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

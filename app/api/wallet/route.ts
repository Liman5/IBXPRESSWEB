/**
 * IBXpress – Mon portefeuille (lecture).
 *
 * GET /api/wallet
 *   → portefeuille client, portefeuille vendeur (si le compte vend), soldes
 *     calculés depuis le registre, compteurs de retraits et intentions de recharge.
 *
 * L'identité vient du JETON, jamais de l'URL : un utilisateur ne peut donc pas
 * demander le portefeuille d'un autre (règle d'autorisation par objet).
 */

import { handleApiError, jsonOk } from "../../lib/http";
import { createServiceClient, requireUser } from "../../lib/supabaseServer";
import { WALLET_CURRENCY } from "../../lib/wallet/constants";
import { listTopupIntents } from "../../lib/wallet/paymentIntentService";
import { loadSandboxSettings } from "../../lib/wallet/settingsService";
import { getWalletCountersForUser, getWalletOverview } from "../../lib/wallet/walletFacade";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    /**
     * TOUT EN PARALLÈLE. Avant, chaque étape attendait la précédente : ouvertures
     * de portefeuille, profils, compteurs, réglages… soit une dizaine d'allers-
     * retours réseau l'un après l'autre — c'est ce qui rendait le portefeuille
     * lent. Rien ici ne dépend du résultat d'une autre requête.
     */
    const [
      customer,
      sellerProfileResult,
      driverProfileResult,
      counters,
      intents,
      sandbox,
    ] = await Promise.all([
      // Le portefeuille client existe pour tout le monde : ouvert dès la première visite.
      getWalletOverview(supabase, user.id, "customer", WALLET_CURRENCY),
      supabase
        .from("seller_profiles")
        .select("id, application_status, is_banned")
        .eq("user_id", user.id)
        .maybeSingle(),
      /**
       * PORTEFEUILLE LIVREUR : propre aux comptes livreurs ACTIFS, et DISTINCT du
       * client (un livreur garde les deux : ses courses d'un côté, ses achats de
       * l'autre). Ses gains y sont crédités par la base (migration 72).
       */
      supabase
        .from("delivery_drivers")
        .select("id, status, suspended_at")
        .eq("user_id", user.id)
        .maybeSingle(),
      getWalletCountersForUser(supabase, user.id),
      listTopupIntents(supabase, user.id, 5),
      /**
       * MODE SIMULATION : état lu depuis la table de réglages pilotée par
       * l'administration (migration 69), avec repli sur la variable serveur.
       */
      loadSandboxSettings(supabase),
    ]);

    const sellerProfile = sellerProfileResult.data;
    const isSeller =
      Boolean(sellerProfile) &&
      sellerProfile?.application_status === "approved" &&
      sellerProfile?.is_banned !== true;

    const driverProfile = driverProfileResult.data;
    const isCourier =
      Boolean(driverProfile) &&
      driverProfile?.status === "approved" &&
      driverProfile?.suspended_at == null;

    // Les portefeuilles secondaires ne sont ouverts QUE si le profil y donne droit :
    // on ne crée pas un portefeuille vendeur pour un simple acheteur.
    const [seller, courier] = await Promise.all([
      isSeller ? getWalletOverview(supabase, user.id, "seller", WALLET_CURRENCY) : null,
      isCourier ? getWalletOverview(supabase, user.id, "courier", WALLET_CURRENCY) : null,
    ]);

    return jsonOk({
      customer,
      seller,
      isSeller,
      courier,
      isCourier,
      counters,
      topupIntents: intents,
      /** Rappel affiché : le partenaire de paiement n'est pas encore activé. */
      topupAvailable: false,
      sandbox,
      currency: WALLET_CURRENCY,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

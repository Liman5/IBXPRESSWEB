/**
 * IBXpress – Tableau de bord du portefeuille.
 *
 * GET /api/wallet/dashboard?wallet=customer|seller
 *   → soldes (calculés), historique, retraits, litiges, compteurs.
 *
 * Le type de portefeuille demandé est VALIDÉ : un acheteur ne peut pas lire le
 * portefeuille vendeur d'une autre personne, et le propriétaire est toujours
 * l'utilisateur du jeton.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { WALLET_TYPES, type WalletType } from "../../../lib/wallet/constants";
import { getWalletDashboard } from "../../../lib/wallet/walletFacade";
import { withdrawalsEnabled } from "../../../lib/wallet/withdrawalService";

export const dynamic = "force-dynamic";

function resolveWalletType(raw: string | null): WalletType {
  const value = (raw ?? "customer").toLowerCase();
  if (value === WALLET_TYPES.SELLER) return WALLET_TYPES.SELLER;
  if (value === WALLET_TYPES.COURIER) return WALLET_TYPES.COURIER;
  if (value === WALLET_TYPES.CUSTOMER) return WALLET_TYPES.CUSTOMER;
  return WALLET_TYPES.CUSTOMER;
}

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const walletType = resolveWalletType(getQueryParam(request, "wallet"));

    // Le portefeuille VENDEUR n'est ouvert qu'à un compte vendeur approuvé : un
    // acheteur ne peut pas s'en servir pour se verser des fonds.
    if (walletType === WALLET_TYPES.SELLER) {
      const { data: profile } = await supabase
        .from("seller_profiles")
        .select("application_status, is_banned")
        .eq("user_id", user.id)
        .maybeSingle();

      const allowed = profile?.application_status === "approved" && profile?.is_banned !== true;

      if (!allowed) {
        return jsonError(403, "Le portefeuille vendeur est réservé aux vendeurs approuvés.");
      }
    }

    // Le portefeuille LIVREUR n'est ouvert qu'à un livreur APPROUVÉ et non
    // suspendu : ses gains de course y sont crédités, il ne doit pas servir à autre
    // chose (migration 72).
    if (walletType === WALLET_TYPES.COURIER) {
      const { data: driver } = await supabase
        .from("delivery_drivers")
        .select("status, suspended_at")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!driver || driver.status !== "approved" || driver.suspended_at != null) {
        return jsonError(403, "Le portefeuille livreur est réservé aux livreurs approuvés.");
      }
    }

    const dashboard = await getWalletDashboard(supabase, user.id, walletType);
    return jsonOk({
      ...dashboard,
      withdrawalsEnabled: walletType !== WALLET_TYPES.CUSTOMER && withdrawalsEnabled(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

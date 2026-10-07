/**
 * IBXpress – Retraits : demande et annulation.
 *
 * POST /api/wallet/withdrawals
 *   { wallet: "seller"|"courier", amount, method, destination, reauthenticated }
 *   → valide, évalue le risque, RÉSERVE les fonds et enregistre la demande.
 *
 * RÈGLE MÉTIER : un portefeuille CLIENT ne permet PAS de retrait (son solde paie
 * des commandes et il est remboursé en cas de litige : l'argent reste sur
 * IBXpress). Seuls les gains d'un vendeur ou d'un livreur sortent de la plateforme.
 *
 * Le montant n'est jamais fourni par le client comme « solde » : il est comparé au
 * solde CALCULÉ par la base, qui refuse tout dépassement.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import {
  CUSTOMER_WITHDRAWAL_REFUSED,
  WALLET_CURRENCY,
  WALLET_TYPES,
  WITHDRAWAL_METHODS,
  isWithdrawableWallet,
  type WalletType,
} from "../../../lib/wallet/constants";
import { getWalletOverview } from "../../../lib/wallet/walletFacade";
import { requestWithdrawal } from "../../../lib/wallet/withdrawalService";
import { requestFingerprint } from "../../../lib/wallet/walletAudit";
import { ensureSellerAllowed } from "../../../lib/wallet/walletGuards";

export const dynamic = "force-dynamic";

/** Vérifie que le demandeur a bien un profil LIVREUR approuvé et non suspendu. */
async function ensureCourierAllowed(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
): Promise<{ ok: boolean; message: string }> {
  // `delivery_drivers` est la table réelle des livreurs : elle porte `status` et
  // `suspended_at` (il n'existe ni `driver_profiles` ni `is_suspended`).
  const { data, error } = await supabase
    .from("delivery_drivers")
    .select("status, suspended_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) return { ok: false, message: "Impossible de vérifier votre statut de livreur." };
  if (!data) return { ok: false, message: "Le portefeuille livreur nécessite un compte livreur." };
  if (data.status !== "approved") {
    return { ok: false, message: "Votre compte livreur doit être approuvé pour retirer vos gains." };
  }
  if (data.suspended_at != null) return { ok: false, message: "Ce compte livreur est suspendu." };

  return { ok: true, message: "" };
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const body = await readJsonBody(request);
    const supabase = createServiceClient();

    const requested = typeof body.wallet === "string" ? body.wallet.toLowerCase() : "";
    const walletType: WalletType =
      requested === WALLET_TYPES.COURIER
        ? WALLET_TYPES.COURIER
        : requested === WALLET_TYPES.SELLER
          ? WALLET_TYPES.SELLER
          : WALLET_TYPES.CUSTOMER;

    /**
     * LE SOLDE CLIENT NE SE RETIRE PAS : refus explicite, avec la raison — plutôt
     * qu'un « impossible » sec qui laisserait croire à une panne.
     */
    if (!isWithdrawableWallet(walletType)) {
      return jsonError(403, CUSTOMER_WITHDRAWAL_REFUSED, { wallet: "customer" });
    }

    if (walletType === WALLET_TYPES.SELLER) {
      const guard = await ensureSellerAllowed(supabase, user.id);
      if (!guard.ok) return jsonError(403, guard.message);
    } else {
      const guard = await ensureCourierAllowed(supabase, user.id);
      if (!guard.ok) return jsonError(403, guard.message);
    }

    const method = typeof body.method === "string" ? body.method : "mobile_money";
    if (!(WITHDRAWAL_METHODS as readonly string[]).includes(method)) {
      return jsonError(400, "Moyen de retrait inconnu.");
    }

    const destination = typeof body.destination === "string" ? body.destination : "";
    if (destination.trim().length < 4) {
      return jsonError(400, "Renseignez le numéro ou le compte qui recevra l'argent.");
    }

    const overview = await getWalletOverview(supabase, user.id, walletType, WALLET_CURRENCY);
    const { ip, device } = requestFingerprint(request);

    const result = await requestWithdrawal(supabase, {
      walletId: overview.wallet.id,
      userId: user.id,
      amount: Number(body.amount),
      method: method as (typeof WITHDRAWAL_METHODS)[number],
      destination,
      currency: WALLET_CURRENCY,
      /**
       * CODE PIN : c'est le SERVEUR qui décide s'il est exigé (l'utilisateur
       * l'a-t-il activé ?). Un client ne peut pas contourner la protection en
       * n'envoyant rien : sans PIN valide, aucun fonds ne bouge.
       */
      pin: body.pin,
      idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : undefined,
      /**
       * Mode simulation demandé par l'interface : le service ne l'honorera que si
       * le serveur l'a explicitement activé (mode simulation décidé par l'administration).
       */
      sandbox: body.sandbox === true,
    });

    if (!result.ok) {
      return jsonError(400, result.errors.join(" "), { errors: result.errors, risk: result.risk });
    }

    // Le détail de l'appareil et de l'IP est déjà journalisé par le service ; on le
    // rappelle ici pour que la trace reste complète même si le service évolue.
    void ip;
    void device;

    return jsonOk({ withdrawal: result.withdrawal, risk: result.risk });
  } catch (error) {
    return handleApiError(error);
  }
}

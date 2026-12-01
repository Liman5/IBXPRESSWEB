/**
 * IBXpress – IBX AI : ACHAT D'UN FORFAIT AVEC LE WALLET IBX (serveur).
 *
 * RÈGLES TENUES ICI
 *   * le client ne transmet qu'un CODE de forfait et une CLÉ de demande ;
 *   * le PRIX, la durée et les crédits sont lus en base (jamais du client) ;
 *   * le débit passe par `ibx_ai_purchase_subscription` → `ledger_post`
 *     (registre double-entrée existant). Aucun second portefeuille ;
 *   * débit + activation + dotation de crédits = UNE transaction ; un échec
 *     annule tout (jamais de débit sans abonnement) ;
 *   * idempotence : rejouer la même clé renvoie le même achat (aucun re-débit).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../../http";
import { getWalletOverview } from "../../wallet/walletService";
import { normalizeEntitlements } from "../subscriptions/entitlements";
import { getPlanByCode } from "../subscriptions/plansService";
import type { IbxAiPlan } from "../subscriptions/types";

export interface PurchaseResult {
  purchaseId: string;
  subscriptionId: string;
  planCode: string;
  amountXof: number;
  durationDays: number;
  creditsGranted: number;
  availableAfter: number;
  replayed: boolean;
}

/** Traduit les erreurs SQL de la fonction en messages utilisateur clairs. */
function mapPurchaseError(message: string): never {
  if (message.includes("IBX_AI_SOLDE_INSUFFISANT")) {
    const [, available, price] = message.split(":");
    throw new HttpError(
      402,
      "Votre solde Wallet IBX est insuffisant pour ce forfait. Rechargez votre portefeuille puis réessayez.",
      { code: "insufficient_wallet", available: Number(available ?? 0), price: Number(price ?? 0) },
    );
  }
  if (message.includes("IBX_AI_PLAN_INACTIF")) {
    throw new HttpError(409, "Ce forfait n'est plus disponible.", { code: "plan_inactive" });
  }
  if (message.includes("IBX_AI_PLAN_GRATUIT")) {
    throw new HttpError(409, "Ce forfait est gratuit : aucun achat nécessaire.", {
      code: "plan_free",
    });
  }
  if (message.includes("IBX_AI_PLAN_INTROUVABLE")) {
    throw new HttpError(404, "Forfait introuvable.", { code: "plan_unknown" });
  }
  if (message.includes("IBX_AI_PORTEFEUILLE_ABSENT")) {
    throw new HttpError(
      409,
      "Aucun portefeuille IBX actif sur ce compte : ouvrez votre portefeuille une première fois puis réessayez.",
      { code: "wallet_missing" },
    );
  }
  if (message.includes("IBX_AI_CLE_ACHAT_MANQUANTE")) {
    throw new HttpError(400, "Demande d'achat invalide (clé manquante).", { code: "missing_key" });
  }
  /*
   * Erreur du registre : la fonction d'achat envoyait ses écritures avec la
   * mauvaise clé JSON (`accountId` au lieu de `account_id`) — corrigé par la
   * migration 125. On ne relaie JAMAIS le texte SQL à l'utilisateur.
   */
  if (/criture sans compte/i.test(message)) {
    throw new HttpError(
      503,
      "L'achat de forfaits IBX AI n'est pas encore activé sur ce serveur (mise à jour requise). " +
        "Contactez le support IBXpress.",
      { code: "purchase_not_installed" },
    );
  }
  throw new HttpError(500, `Achat du forfait impossible : ${message}`, { code: "purchase_failed" });
}

/**
 * Solde Wallet IBX disponible (compte « available »), lu côté serveur.
 * Sert au récapitulatif AVANT achat : le client n'a jamais à le calculer.
 */
export async function readWalletBalance(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ available: number; currency: string }> {
  try {
    const overview = await getWalletOverview(supabase as never, userId, "customer");
    const summary = overview?.summary;
    return {
      available: Number(summary?.available ?? 0),
      currency: String(summary?.currency ?? "XOF"),
    };
  } catch {
    /* Pas de portefeuille : solde nul (l'achat sera refusé proprement). */
    return { available: 0, currency: "XOF" };
  }
}

/** Récapitulatif d'achat (aucune écriture). */
export async function quotePurchase(
  supabase: SupabaseClient,
  userId: string,
  planCode: string,
): Promise<{ plan: IbxAiPlan; wallet: { available: number; currency: string }; canAfford: boolean }> {
  const plan = await getPlanByCode(supabase, planCode);
  if (!plan) throw new HttpError(404, "Forfait introuvable.", { code: "plan_unknown" });
  if (!plan.isActive) {
    throw new HttpError(409, "Ce forfait n'est plus disponible.", { code: "plan_inactive" });
  }

  const wallet = await readWalletBalance(supabase, userId);
  const price = plan.priceXofMonth ?? 0;

  return { plan, wallet, canAfford: price > 0 && wallet.available >= price };
}

/** Achat réel (atomique côté base). */
export async function purchaseSubscription(
  supabase: SupabaseClient,
  input: { userId: string; planCode: string; requestKey: string; currency?: string },
): Promise<PurchaseResult> {
  const { data, error } = await supabase.rpc("ibx_ai_purchase_subscription", {
    p_user: input.userId,
    p_plan_code: input.planCode,
    p_request_key: input.requestKey,
    p_currency: (input.currency ?? "XOF").toUpperCase(),
  });

  if (error) {
    if (String(error.code ?? "") === "42883") {
      throw new HttpError(
        503,
        "L'achat de forfaits IBX AI n'est pas encore activé sur ce serveur. Contactez le support IBXpress.",
        { code: "purchase_not_installed" },
      );
    }
    mapPurchaseError(String(error.message ?? ""));
  }

  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
  if (!row) throw new HttpError(500, "Achat du forfait impossible.", { code: "purchase_failed" });

  return {
    purchaseId: String(row.purchase_id),
    subscriptionId: String(row.subscription_id),
    planCode: String(row.plan_code),
    amountXof: Number(row.amount ?? 0),
    durationDays: Number(row.duration_days ?? 0),
    creditsGranted: Number(row.credits_granted ?? 0),
    availableAfter: Number(row.available_after ?? 0),
    replayed: row.replayed === true,
  };
}

/** Droits du plan (réutilisé par l'API pour rafraîchir l'UI juste après l'achat). */
export function planEntitlements(plan: IbxAiPlan) {
  return normalizeEntitlements(plan.features);
}

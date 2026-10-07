/**
 * IBXpress – Garde-fous du mode simulation (SERVEUR).
 *
 * Regroupe les trois contrôles faits AVANT toute opération simulée :
 *   1. le mode est-il activé côté serveur (`IBX_WALLET_SANDBOX=1`) ?
 *   2. le montant respecte-t-il les plafonds ?
 *   3. le total déjà simulé aujourd'hui reste-t-il sous la limite quotidienne ?
 *
 * Ces contrôles sont volontairement séparés du service : ils doivent pouvoir être
 * testés sans base de données, et réutilisés par le retrait simulé.
 */

import { assertDbOk } from "../supabaseServer";
import { validateSandboxAmount, type SandboxCheck, type SandboxSettings } from "./sandbox";
import { getWalletOverview, type ServiceClient } from "./walletService";
import { WALLET_CURRENCY } from "./constants";

/**
 * Le mode simulation est-il disponible ?
 *
 * `settings` vient de `settingsService.loadSandboxSettings()` : c'est la décision
 * de l'ADMINISTRATION (table `wallet_settings`, migration 69), avec repli sur la
 * variable d'environnement quand la table n'existe pas encore.
 */
export function assertSandboxEnabled(settings: SandboxSettings): SandboxCheck {
  if (settings.enabled) return { ok: true, message: "" };
  return {
    ok: false,
    message:
      "Le mode simulation du portefeuille n'est pas activé. Un administrateur peut l'activer "
      + "depuis la page d'administration (onglet « Portefeuilles & registre »).",
  };
}

export interface SandboxContext {
  ok: boolean;
  message: string;
  /** Portefeuille client de la personne. */
  walletId: string;
  /** Total déjà simulé aujourd'hui (tous dépôts confondus). */
  todayTotal: number;
}

/**
 * Prépare une opération simulée : ouverture du portefeuille client et calcul du
 * total déjà simulé dans la journée.
 *
 * Le total vient des INTENTIONS de paiement `sandbox` du jour : c'est une donnée
 * réelle en base, jamais une estimation en mémoire.
 */
export async function buildSandboxContext(
  supabase: ServiceClient,
  userId: string,
): Promise<SandboxContext> {
  const overview = await getWalletOverview(supabase, userId, "customer", WALLET_CURRENCY);

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const { data, error } = await supabase
    .from("payment_intents")
    .select("amount")
    .eq("user_id", userId)
    .eq("provider", "sandbox")
    .gte("created_at", startOfDay.toISOString());

  assertDbOk(error, "payment_intents");

  const todayTotal = ((data ?? []) as { amount?: unknown }[]).reduce(
    (sum, row) => sum + (Number(row.amount) || 0),
    0,
  );

  return {
    ok: true,
    message: "",
    walletId: overview.wallet.id,
    todayTotal: Math.round(todayTotal * 100) / 100,
  };
}

/** Contrôle complet d'un montant simulé (bornes de l'admin + total du jour). */
export function checkSandboxAmount(params: {
  amount: number;
  kind: "deposit" | "withdrawal";
  todayTotal: number;
  limits?: { maxDeposit?: number; maxWithdrawal?: number; maxDailyTotal?: number };
}): SandboxCheck {
  return validateSandboxAmount(params);
}

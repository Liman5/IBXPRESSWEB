/**
 * IBXpress – Mode SIMULATION du portefeuille (SERVEUR UNIQUEMENT).
 *
 * À QUOI ÇA SERT
 *   Aucun agrégateur (Paystack, Flutterwave…) n'est encore branché : impossible de
 *   recharger un vrai solde, donc impossible de tester le portefeuille de bout en
 *   bout (recharge → achat → retrait). Ce mode permet ces essais.
 *
 * CE QUE CE MODE NE FAIT PAS
 *   * il n'écrit JAMAIS de solde : il appelle les MÊMES fonctions que le réel
 *     (`wallet_deposit_topup`, `wallet_withdrawal_reserve`, `wallet_withdrawal_settle`),
 *     donc le registre reste équilibré et auditable ;
 *   * il ne s'active que par une variable SERVEUR (`IBX_WALLET_SANDBOX=1`), absente
 *     du bundle du navigateur : personne ne peut l'allumer depuis l'interface ;
 *   * il est plafonné, pour qu'une variable oubliée en production ne devienne pas
 *     une fabrique à argent.
 *
 * COMMENT LE RETIRER
 *   Supprimer la variable d'environnement suffit : la route répond 404 et
 *   l'interface masque les boutons. Les mouvements de test sont identifiables
 *   (`provider = 'sandbox'`, référence `SIM-…`, mémo « SIMULATION ») et s'annulent
 *   par transaction de correction (voir `67_wallet_sandbox.sql`).
 */

/** Préfixe de toutes les références simulées : rend la purge immédiate. */
export const SANDBOX_REFERENCE_PREFIX = "SIM";

/** Libellé inscrit dans le mémo : visible dans l'historique de l'utilisateur. */
export const SANDBOX_MEMO_LABEL = "SIMULATION (aucun argent réel — tests)";

/** Plafonds du mode simulation. Volontairement modestes. */
export const SANDBOX_LIMITS = {
  /** Montant maximum d'un dépôt simulé. */
  MAX_DEPOSIT: 500_000,
  /** Montant maximum d'un retrait simulé. */
  MAX_WITHDRAWAL: 500_000,
  /** Total simulé autorisé par personne et par jour (tous dépôts confondus). */
  MAX_DAILY_TOTAL: 1_000_000,
} as const;

/**
 * Réglages EFFECTIFS du mode simulation.
 *
 * Ils viennent, dans cet ordre de priorité :
 *   1. la table `public.wallet_settings` (migration 69) — c'est l'ADMINISTRATION
 *      qui décide, depuis l'onglet « Portefeuilles & registre » ;
 *   2. à défaut (migration non exécutée), la variable serveur
 *      `IBX_WALLET_SANDBOX` pour l'interrupteur, et les plafonds par défaut.
 */
export interface SandboxSettings {
  enabled: boolean;
  maxDeposit: number;
  maxWithdrawal: number;
  maxDailyTotal: number;
}

/** Réglages de repli : variable d'environnement + plafonds par défaut. */
export function defaultSandboxSettings(): SandboxSettings {
  return {
    enabled: isSandboxEnabled(),
    maxDeposit: SANDBOX_LIMITS.MAX_DEPOSIT,
    maxWithdrawal: SANDBOX_LIMITS.MAX_WITHDRAWAL,
    maxDailyTotal: SANDBOX_LIMITS.MAX_DAILY_TOTAL,
  };
}

/**
 * Convertit une ligne de `wallet_settings` en réglages exploitables.
 *
 * Fonction PURE (testable sans base) :
 *   * `row === null` → repli complet (variable d'environnement + constantes) ;
 *   * l'interrupteur de la base fait foi, y compris pour COUPER la simulation
 *     alors que la variable d'environnement est encore à 1 ;
 *   * un plafond absent, nul ou négatif est IGNORÉ (on garde la borne sûre) : une
 *     valeur aberrante ne doit pas ouvrir une simulation sans limite.
 */
export function normalizeSandboxSettings(
  row: Record<string, unknown> | null | undefined,
  envEnabled: boolean = isSandboxEnabled(),
): SandboxSettings {
  const fallback = {
    enabled: envEnabled,
    maxDeposit: SANDBOX_LIMITS.MAX_DEPOSIT,
    maxWithdrawal: SANDBOX_LIMITS.MAX_WITHDRAWAL,
    maxDailyTotal: SANDBOX_LIMITS.MAX_DAILY_TOTAL,
  };

  if (!row) return fallback;

  const positive = (value: unknown, or: number): number => {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : or;
  };

  return {
    enabled: row.sandbox_enabled === true,
    maxDeposit: positive(row.sandbox_max_deposit, fallback.maxDeposit),
    maxWithdrawal: positive(row.sandbox_max_withdrawal, fallback.maxWithdrawal),
    maxDailyTotal: positive(row.sandbox_max_daily_total, fallback.maxDailyTotal),
  };
}

/**
 * Le mode simulation est-il actif ?
 *
 * Lecture faite à CHAQUE appel (pas de cache) : retirer la variable puis redémarrer
 * le serveur suffit à couper la simulation, sans redéploiement de code.
 */
export function isSandboxEnabled(): boolean {
  return process.env.IBX_WALLET_SANDBOX === "1";
}

export interface SandboxCheck {
  ok: boolean;
  message: string;
}

/**
 * Contrôle d'un montant simulé : bornes + total du jour.
 * `todayTotal` vient de la base (somme des opérations `sandbox` du jour).
 *
 * Les plafonds peuvent être FOURNIS (réglages de l'administration, migration 69) ;
 * à défaut, les constantes du module s'appliquent.
 */
export function validateSandboxAmount(params: {
  amount: number;
  kind: "deposit" | "withdrawal";
  todayTotal: number;
  limits?: { maxDeposit?: number; maxWithdrawal?: number; maxDailyTotal?: number };
}): SandboxCheck {
  const amount = Number(params.amount);
  const maxDeposit = params.limits?.maxDeposit ?? SANDBOX_LIMITS.MAX_DEPOSIT;
  const maxWithdrawal = params.limits?.maxWithdrawal ?? SANDBOX_LIMITS.MAX_WITHDRAWAL;
  const maxDaily = params.limits?.maxDailyTotal ?? SANDBOX_LIMITS.MAX_DAILY_TOTAL;
  const max = params.kind === "deposit" ? maxDeposit : maxWithdrawal;

  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, message: "Indiquez un montant supérieur à 0." };
  }

  if (amount > max) {
    return {
      ok: false,
      message: `En mode simulation, le montant maximum par opération est de ${max.toLocaleString("fr-FR")} FCFA.`,
    };
  }

  if (params.todayTotal + amount > maxDaily) {
    return {
      ok: false,
      message:
        "Plafond quotidien de simulation atteint pour ce compte "
        + `(${maxDaily.toLocaleString("fr-FR")} FCFA par jour). Réessayez demain.`,
    };
  }

  return { ok: true, message: "" };
}

/** Clé d'idempotence d'une opération simulée : `SIM-<profil>-<jour>-<n°>`. */
export function sandboxIdempotencyKey(ownerId: string, sequence: string | number): string {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const owner = String(ownerId).replace(/[^a-zA-Z0-9]/g, "").slice(0, 16);
  const seq = String(sequence).replace(/[^a-zA-Z0-9]/g, "").slice(0, 24) || "1";
  return `${SANDBOX_REFERENCE_PREFIX}-${owner}-${day}-${seq}`;
}

/** Phrase affichée dans l'interface quand la simulation est active. */
export const SANDBOX_BANNER =
  "Mode simulation actif : les recharges et retraits de cet écran ne déplacent aucun argent réel. "
  + "Ils utilisent le même registre que les vrais paiements et seront purgés avant la mise en service.";

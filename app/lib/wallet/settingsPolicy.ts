/**
 * IBXpress – Règles des RÉGLAGES du portefeuille (PUR, sans base de données).
 *
 * Ce module décide ce qu'une administration a le droit d'enregistrer :
 *   * le mode simulation s'active/coupe, mais ses plafonds restent BORNÉS — un
 *     interrupteur oublié ne doit pas devenir une fabrique à argent illimitée ;
 *   * la commission IBXpress reste entre 0 et 50 % (jamais la totalité d'une vente).
 *
 * Aucune écriture ici : la base est touchée par `settingsService.ts`.
 */

/** Bornes dures des plafonds de simulation (FCFA). */
export const SANDBOX_POLICY = {
  MIN_LIMIT: 1_000,
  MAX_LIMIT: 50_000_000,
} as const;

/** Bornes de la commission IBXpress (%). */
export const FEE_POLICY = {
  MIN: 0,
  /** Au-delà, la plateforme prendrait plus que le vendeur : refusé. */
  MAX: 50,
} as const;

export interface WalletSettings {
  sandboxEnabled: boolean;
  maxDeposit: number;
  maxWithdrawal: number;
  maxDailyTotal: number;
  platformFeePercent: number;
}

export interface SettingsValidation {
  ok: boolean;
  errors: string[];
  value: WalletSettings | null;
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Valide une modification en partant des réglages COURANTS (jamais de valeur
 * inventée : un champ absent conserve sa valeur actuelle).
 *
 * Tout est vérifié AVANT écriture : une seule valeur invalide fait échouer la
 * modification ENTIÈRE, pour ne jamais laisser des réglages à moitié appliqués.
 */
export function validateWalletSettings(
  patch: Record<string, unknown>,
  current: WalletSettings,
): SettingsValidation {
  const errors: string[] = [];

  const sandboxEnabled =
    typeof patch.sandboxEnabled === "boolean" ? patch.sandboxEnabled : current.sandboxEnabled;

  const readLimit = (key: keyof WalletSettings, label: string): number => {
    if (!(key in patch)) return current[key] as number;
    const parsed = toNumber(patch[key as string]);
    if (parsed === null) {
      errors.push(`${label} : indiquez un montant.`);
      return current[key] as number;
    }
    if (parsed < SANDBOX_POLICY.MIN_LIMIT || parsed > SANDBOX_POLICY.MAX_LIMIT) {
      errors.push(
        `${label} : attendu entre ${SANDBOX_POLICY.MIN_LIMIT.toLocaleString("fr-FR")} et `
        + `${SANDBOX_POLICY.MAX_LIMIT.toLocaleString("fr-FR")} FCFA.`,
      );
    }
    return parsed;
  };

  const maxDeposit = readLimit("maxDeposit", "Plafond de dépôt simulé");
  const maxWithdrawal = readLimit("maxWithdrawal", "Plafond de retrait simulé");
  const maxDailyTotal = readLimit("maxDailyTotal", "Plafond quotidien de simulation");

  let platformFeePercent = current.platformFeePercent;
  if ("platformFeePercent" in patch) {
    const parsed = toNumber(patch.platformFeePercent);
    if (parsed === null) {
      errors.push("Commission : indiquez un pourcentage.");
    } else if (parsed < FEE_POLICY.MIN || parsed > FEE_POLICY.MAX) {
      errors.push(`Commission : attendu entre ${FEE_POLICY.MIN} et ${FEE_POLICY.MAX} %.`);
    } else {
      platformFeePercent = parsed;
    }
  }

  // Une journée ne peut pas être plus permissive qu'une opération : sinon le
  // plafond quotidien ne protège plus rien.
  if (maxDailyTotal < Math.max(maxDeposit, maxWithdrawal)) {
    errors.push(
      "Le plafond quotidien doit être au moins égal au plus élevé des plafonds par opération.",
    );
  }

  if (errors.length > 0) return { ok: false, errors, value: null };

  return {
    ok: true,
    errors: [],
    value: { sandboxEnabled, maxDeposit, maxWithdrawal, maxDailyTotal, platformFeePercent },
  };
}

/** Valeurs de repli quand la table de réglages n'existe pas encore (migration 69). */
export const DEFAULT_WALLET_SETTINGS: WalletSettings = {
  sandboxEnabled: false,
  maxDeposit: 500_000,
  maxWithdrawal: 500_000,
  maxDailyTotal: 1_000_000,
  platformFeePercent: 0,
};

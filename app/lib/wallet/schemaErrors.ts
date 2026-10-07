/**
 * IBXpress – Messages ACTIONNABLES quand le SCHÉMA de la base est incomplet.
 *
 * POURQUOI CE MODULE
 * Sans lui, un client qui paie avec son solde voit « Erreur base de données
 * (orders). » : il ne peut ni comprendre, ni corriger. Une erreur de schéma
 * (colonne ou table absente) devient ici une instruction précise — le fichier
 * SQL à exécuter — parce que ces colonnes viennent de migrations séparées :
 *
 * orders.payment_status → migration 58
 * orders.wallet_transaction_id, paid_at → migration 67
 * tables du portefeuille → migration 65
 *
 * Aucune autre erreur n'est masquée : ce qui n'est pas un problème de schéma
 * remonte tel quel.
 */

import { HttpError } from "../http";

interface DbErrorLike {
  message?: string;
  code?: string;
  details?: string | null;
}

/**
 * Message renvoyé à l'UTILISATEUR quand une brique du portefeuille n'est pas
 * encore installée côté serveur.
 *
 * Volontairement SANS nom de fichier, sans le mot « migration » et sans « SQL » :
 * un client n'a rien à faire de ces mots, et cela donne l'impression d'une panne
 * grave. La référence technique part dans les LOGS (voir `logSchemaHint`).
 */
export const NOT_YET_INSTALLED =
  "Cette opération n'est pas encore disponible. Réessayez dans quelques minutes ; " +
  "si le message persiste, contactez le support IBXpress.";

/**
 * Référence technique pour l'EXPLOITANT : elle part dans les journaux du serveur,
 * jamais dans la réponse. On garde ainsi un diagnostic précis, sans jargon côté client.
 */
function logSchemaHint(context: string, migration: string): void {
  console.warn(`[wallet] schéma incomplet (${context}) : exécuter ${migration}`);
}

/** Fichiers à exécuter, nommés exactement comme dans `prisma/sql`. */
const MIGRATION_FILES = {
  orders: "prisma/sql/58_delivery_architecture_gaps.sql",
  walletOrders: "prisma/sql/67_wallet_sandbox.sql",
  wallet: "prisma/sql/65_wallet_ledger.sql",
} as const;

/**
 * Traduit une erreur de schéma en message actionnable, ou renvoie `null` quand il
 * ne s'agit pas d'un problème de schéma (l'appelant décide alors quoi faire).
 */
export function describeSchemaError(
  error: DbErrorLike | null | undefined,
  context: string,
): string | null {
  if (!error) return null;

  const code = error.code ?? "";
  const raw = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  const mentionsMissing = /does not exist|doesn't exist|undefined column|schema cache/.test(raw);

  // Table absente : le module du portefeuille n'a pas été installé.
  if (code === "42P01" || (mentionsMissing && /relation|table/.test(raw) && !/column/.test(raw))) {
    logSchemaHint(context, MIGRATION_FILES.wallet);
    return NOT_YET_INSTALLED;
  }

  // Colonne(s) absente(s) : la référence technique va dans les LOGS, le client
  // reçoit une phrase compréhensible — jamais un nom de fichier SQL.
  if (code === "42703" || mentionsMissing) {
    if (/wallet_transaction_id|paid_at/.test(raw)) {
      logSchemaHint(context, MIGRATION_FILES.walletOrders);
      return NOT_YET_INSTALLED;
    }
    if (
      /payment_status|cod_amount|cod_expected_amount|checkout_group_id|delivery_method/.test(raw)
    ) {
      logSchemaHint(context, MIGRATION_FILES.orders);
      return NOT_YET_INSTALLED;
    }
    logSchemaHint(context, `${MIGRATION_FILES.orders} + ${MIGRATION_FILES.walletOrders}`);
    return NOT_YET_INSTALLED;
  }

  return null;
}

/**
 * Traduit l'échec d'un DÉBIT du registre (`wallet_charge_order`) en message utile.
 *
 * POURQUOI : « Le paiement par portefeuille a échoué : aucun montant n'a été
 * prélevé. » est exact mais inexploitable — impossible de savoir si le solde était
 * insuffisant, si le registre manque, ou si la commission est mal réglée. Ici, le
 * cas connu est expliqué, et le message brut de la base est JOIN T à la réponse
 * (préfixé) : mieux vaut un message technique que pas d'explication du tout.
 */
export function describeWalletFailure(rawMessage: string): string {
  const message = String(rawMessage ?? "").trim();
  const lower = message.toLowerCase();

  // Solde insuffisant : la base donne le disponible et le demandé.
  const shortfall =
    /solde insuffisant\s*:\s*disponible\s*([\d.,]+)\s*,\s*demande\s*([\d.,]+)/i.exec(message);
  if (shortfall) {
    const available = Number(String(shortfall[1]).replace(",", "."));
    const needed = Number(String(shortfall[2]).replace(",", "."));
    const missing =
      Number.isFinite(available) && Number.isFinite(needed)
        ? Math.round(Math.max(0, needed - available) * 100) / 100
        : null;
    return (
      "Solde IBX insuffisant" +
      (missing !== null ? ` : il manque ${missing.toLocaleString("fr-FR")} FCFA` : "") +
      (Number.isFinite(available)
        ? ` (disponible ${available.toLocaleString("fr-FR")} FCFA)`
        : "") +
      (Number.isFinite(needed) ? ` pour ${needed.toLocaleString("fr-FR")} FCFA à régler.` : ".") +
      " Rechargez votre portefeuille puis réessayez."
    );
  }

  // Fonction du registre absente : le portefeuille n'est pas installé.
  if (/could not find the function|function .* does not exist/.test(lower)) {
    logSchemaHint("wallet_charge_order", MIGRATION_FILES.wallet);
    return NOT_YET_INSTALLED;
  }

  // Clé étrangère sur `wallets.owner_id` : le vendeur de la commande n'est pas un
  // compte utilisateur (c'est un `seller_profiles.id`). Le détail technique part
  // dans les logs ; le client reçoit une phrase compréhensible.
  if (/wallets_owner_id_fkey|violates foreign key constraint/i.test(message)) {
    logSchemaHint("wallets.owner_id", "prisma/sql/70_fix_seller_wallet_owner.sql");
    return NOT_YET_INSTALLED;
  }

  // Commission mal configurée : le registre refuse de prendre tout au vendeur.
  if (/commission/.test(lower)) {
    return (
      "La commission IBXpress est mal réglée : elle doit rester inférieure au montant payé. " +
      "Corrigez-la dans Administration > Portefeuilles & registre (elle ne doit pas dépasser 50 %)."
    );
  }

  // Registre incohérent : écritures déséquilibrées ou montant refusé.
  if (/equilib|équilib|montant doit|doit etre strictement positif/.test(lower)) {
    return `Le registre a refusé l'écriture : ${message}`;
  }

  // Aucun cas connu : on transmet le message réel, sans le perdre.
  return `Le paiement par portefeuille a échoué (aucun montant n'a été prélevé) : ${message || "cause inconnue"}`;
}

/**
 * Lève une erreur 503 EXPLICITE si l'erreur est un problème de schéma ; ne fait
 * rien sinon (l'appelant garde son propre traitement).
 */
export function throwIfSchemaError(error: DbErrorLike | null | undefined, context: string): void {
  const message = describeSchemaError(error, context);
  if (message) throw new HttpError(503, message, { missingSchema: true });
}

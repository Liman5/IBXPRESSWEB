/**
 * IBXpress – Transfert entre personnes : RÈGLES (PUR, sans base de données).
 *
 * Ce module décide ce qu'un transfert a le droit d'être, AVANT tout appel à la
 * base : destinataire identifiable, montant borné, solde suffisant, plafond du
 * jour respecté. La base revérifie ensuite (elle seule connaît le solde réel et
 * applique l'idempotence) : ces contrôles servent à expliquer AVANT d'agir, pas à
 * remplacer le registre.
 *
 * Un transfert ne crée pas d'argent : il déplace un solde déjà présent.
 */

import { TRANSFER_LIMITS } from "./constants";
import { roundAmount } from "./rules";

export type RecipientKind = "email" | "phone" | "unknown";

/** Motif volontairement simple : on ne valide pas un e-mail comme un serveur mail. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Reconnaît le destinataire : e-mail (minuscules) ou numéro de téléphone
 * (chiffres seulement, indicatif international conservé).
 */
export function classifyRecipient(identifier: unknown): {
  kind: RecipientKind;
  normalized: string;
} {
  const raw = typeof identifier === "string" ? identifier.trim() : "";
  if (raw.length === 0) return { kind: "unknown", normalized: "" };

  if (raw.includes("@")) {
    const email = raw.toLowerCase();
    return { kind: EMAIL_RE.test(email) ? "email" : "unknown", normalized: email };
  }

  // Téléphone : on garde un éventuel « + » et les chiffres uniquement.
  const plus = raw.startsWith("+") ? "+" : "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 8 && digits.length <= 15) {
    return { kind: "phone", normalized: `${plus}${digits}` };
  }

  return { kind: "unknown", normalized: raw };
}

/**
 * Masque un destinataire pour l'affichage : `awa@exemple.com` → `a***@exemple.com`,
 * `+22890123456` → `+228 90 ** ** 56`. On n'affiche jamais un contact entier.
 */
export function maskRecipient(identifier: string, kind: RecipientKind): string {
  if (kind === "email") {
    const [local, domain] = identifier.split("@");
    if (!local || !domain) return identifier;
    return `${local.slice(0, 1)}***@${domain}`;
  }

  if (kind === "phone") {
    const digits = identifier.replace(/\D/g, "");
    if (digits.length < 6) return identifier;
    const head = digits.slice(0, 4);
    const tail = digits.slice(-2);
    const middle = "*".repeat(Math.max(0, digits.length - 6));
    return `${identifier.startsWith("+") ? "+" : ""}${head} ${middle} ${tail}`;
  }

  return identifier;
}

export interface TransferValidationInput {
  /** Ce que la personne a saisi : e-mail ou numéro. */
  identifier: unknown;
  amount: unknown;
  /** Solde DISPONIBLE de l'émetteur (calculé par la base). */
  available: number;
  /** Total déjà transféré aujourd'hui par cette personne. */
  dailyTotal: number;
  /** Contacts du compte émetteur : pour refuser un envoi à soi-même. */
  selfEmail?: string | null;
  selfPhone?: string | null;
}

export interface TransferValidation {
  ok: boolean;
  errors: string[];
  /** Destinataire normalisé (à transmettre au serveur). */
  recipient: string;
  kind: RecipientKind;
  amount: number;
  /** Ce qu'il manque sur le solde disponible, si c'est le problème. */
  shortfall: number;
}

/** Valide un transfert et EXPLIQUE chaque refus (montant exact manquant inclus). */
export function validateTransferInput(input: TransferValidationInput): TransferValidation {
  const errors: string[] = [];
  const { kind, normalized } = classifyRecipient(input.identifier);

  const amount = roundAmount(Number(input.amount));
  const available = roundAmount(Number(input.available) || 0);
  const dailyTotal = roundAmount(Number(input.dailyTotal) || 0);
  const shortfall = roundAmount(Math.max(0, amount - available));

  const selfEmail = (input.selfEmail ?? "").trim().toLowerCase();
  const selfPhone = (input.selfPhone ?? "").replace(/\D/g, "");

  if (kind === "unknown") {
    errors.push(
      "Destinataire invalide : saisissez un e-mail complet (nom@exemple.com) ou un numéro de téléphone.",
    );
  } else if (
    (kind === "email" && selfEmail.length > 0 && normalized === selfEmail)
    || (kind === "phone" && selfPhone.length > 0 && normalized.replace(/\D/g, "") === selfPhone)
  ) {
    errors.push("Vous ne pouvez pas vous envoyer de l'argent à vous-même.");
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    errors.push("Indiquez un montant supérieur à zéro.");
  } else {
    if (amount < TRANSFER_LIMITS.MIN_AMOUNT) {
      errors.push(
        `Le montant minimum d'un transfert est de ${TRANSFER_LIMITS.MIN_AMOUNT.toLocaleString("fr-FR")} FCFA.`,
      );
    }
    if (amount > TRANSFER_LIMITS.MAX_PER_TRANSFER) {
      errors.push(
        `Le montant maximum par transfert est de ${TRANSFER_LIMITS.MAX_PER_TRANSFER.toLocaleString("fr-FR")} FCFA.`,
      );
    }
    if (amount > available) {
      errors.push(
        `Solde insuffisant : il vous manque ${shortfall.toLocaleString("fr-FR")} FCFA `
        + `(disponible ${available.toLocaleString("fr-FR")} FCFA).`,
      );
    }
    if (dailyTotal + amount > TRANSFER_LIMITS.MAX_DAILY) {
      errors.push(
        `Plafond quotidien de transfert atteint `
        + `(${TRANSFER_LIMITS.MAX_DAILY.toLocaleString("fr-FR")} FCFA par jour). Réessayez demain.`,
      );
    }
  }

  return { ok: errors.length === 0, errors, recipient: normalized, kind, amount, shortfall };
}

/**
 * Points d'information affichés sous le formulaire de transfert.
 *
 * Écrits UNE fois ici : le site et l'application disent ainsi exactement la même
 * chose — un utilisateur ne doit pas découvrir après coup qu'un transfert est
 * définitif.
 */
export const TRANSFER_INFO_POINTS: readonly string[] = [
  "Le destinataire reçoit l'argent immédiatement : il peut payer une commande avec.",
  "IBXpress ne prélève aucun frais sur un transfert.",
  "Un transfert est définitif : vérifiez l'e-mail ou le numéro avant de valider.",
  "En cas d'erreur, ouvrez un litige : un administrateur examinera la demande.",
  "Seul le solde disponible part : les ventes en attente et les montants en litige ne sont pas transférables.",
];

/**
 * IBXpress – Code de vérification par E-MAIL (changement / désactivation du PIN).
 *
 * POURQUOI
 *   Le code PIN seul ne suffit pas à changer un code PIN : quelqu'un qui aurait
 *   une session ouverte et verrait le code par-dessus l'épaule pourrait le
 *   remplacer par le sien. On exige donc une preuve de possession de l'adresse
 *   e-mail du compte : un code à 6 chiffres, envoyé par e-mail, valable 10
 *   minutes, utilisable UNE SEULE FOIS et limité à 5 essais.
 *
 * SÉCURITÉ
 *   Le code est haché (scrypt + sel, comme le PIN) : il n'est jamais stocké en
 *   clair, et le hachage ne sort jamais de la base.
 */

import { randomInt } from "node:crypto";

import { hashPin, verifyPin } from "./pin";

/** Durée de validité d'un code e-mail, en minutes. */
export const EMAIL_CODE_TTL_MINUTES = 10;
/** Nombre d'essais autorisés avant invalidation du code. */
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
export const EMAIL_CODE_LENGTH = 6;

/**
 * Code à 6 chiffres, tiré avec `randomInt` (cryptographiquement sûr) — jamais
 * `Math.random`, qui est prévisible.
 */
export function generateEmailCode(): string {
  let code = "";
  for (let i = 0; i < EMAIL_CODE_LENGTH; i += 1) {
    code += String(randomInt(0, 10));
  }
  return code;
}

export interface EmailCodeFormatResult {
  ok: boolean;
  reason: string;
}

/** Un code e-mail, c'est exactement 6 chiffres. */
export function validateEmailCodeFormat(code: unknown): EmailCodeFormatResult {
  const value = typeof code === "string" ? code.trim() : "";

  if (value.length === 0) {
    return { ok: false, reason: "Saisissez le code reçu par e-mail." };
  }
  if (!/^\d+$/.test(value)) {
    return { ok: false, reason: "Le code reçu par e-mail ne contient que des chiffres." };
  }
  if (value.length !== EMAIL_CODE_LENGTH) {
    return { ok: false, reason: `Le code comporte ${EMAIL_CODE_LENGTH} chiffres.` };
  }

  return { ok: true, reason: "Code au bon format." };
}

/** Hachage du code e-mail (même mécanisme éprouvé que le PIN). */
export function hashEmailCode(code: string): string {
  return hashPin(code);
}

/** Vérifie un code e-mail contre son hachage stocké. */
export function verifyEmailCode(code: string, stored: unknown): boolean {
  return verifyPin(code, stored);
}

/** Date d'expiration d'un code envoyé maintenant. */
export function emailCodeExpiry(from: Date = new Date()): Date {
  return new Date(from.getTime() + EMAIL_CODE_TTL_MINUTES * 60 * 1000);
}

/** Le code est-il encore valable ? (expiration absente = invalide) */
export function isEmailCodeExpired(expiresAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!expiresAt) return true;
  const expiry = Date.parse(expiresAt);
  if (Number.isNaN(expiry)) return true;
  return now.getTime() >= expiry;
}

/**
 * Corps de l'e-mail envoyé. Écrit ici pour que le site et l'application disent
 * exactement la même chose — et pour qu'on sache ce qui part réellement.
 */
export function buildPinEmail(params: {
  code: string;
  fullName?: string | null;
}): { subject: string; body: string } {
  const hello = params.fullName ? `Bonjour ${params.fullName},` : "Bonjour,";

  return {
    subject: "IBXpress – Code de vérification pour votre code PIN",
    body: [
      hello,
      "",
      "Voici le code qui confirme votre demande de changement (ou de désactivation) du code PIN de votre portefeuille IBX :",
      "",
      `    ${params.code}`,
      "",
      `Ce code est valable ${EMAIL_CODE_TTL_MINUTES} minutes et ne peut être utilisé qu'une seule fois.`,
      "Si vous n'êtes pas à l'origine de cette demande, ne communiquez ce code à personne :",
      "changez le mot de passe de votre compte et prévenez le support IBXpress.",
      "",
      "— L'équipe IBXpress",
    ].join("\n"),
  };
}

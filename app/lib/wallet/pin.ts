/**
 * IBXpress – CODE PIN du portefeuille : RÈGLES et HACHAGE (PUR).
 *
 * LE PIN EST VOLONTAIRE : chacun l'active pour SA sécurité, quand il le souhaite.
 * Une fois activé, il est demandé à CHAQUE opération qui fait bouger l'argent
 * (retrait, transfert) — pas seulement au-delà d'un montant.
 *
 * HACHAGE
 *   scrypt (Node crypto) + sel aléatoire de 16 octets, PAR UTILISATEUR.
 *   Format stocké : `scrypt$<sel base64url>$<empreinte base64url>`.
 *   * jamais le PIN en clair ;
 *   * un PIN de 4 chiffres ne vaut que 10 000 combinaisons : le coût mémoire de
 *     scrypt rend l'attaque par dictionnaire coûteuse, et le verrouillage en base
 *     (5 échecs → 15 min) bloque la force brute ;
 *   * comparaison à TEMPS CONSTANT contre les attaques par mesure de temps.
 */

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/** Longueurs acceptées : 4 à 6 chiffres (un PIN, pas un mot de passe). */
export const PIN_LENGTHS = [4, 5, 6] as const;
export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 6;

const SALT_BYTES = 16;
const KEY_BYTES = 32;
const SCRYPT_PREFIX = "scrypt";

export interface PinFormatResult {
  ok: boolean;
  reason: string;
}

/**
 * Un PIN est fait de CHIFFRES, rien d'autre : refuser les lettres évite les
 * claviers de codes qui proposent des caractères qu'on ne pourrait pas saisir
 * ailleurs (téléphone → site).
 */
export function validatePinFormat(pin: unknown): PinFormatResult {
  const value = typeof pin === "string" ? pin.trim() : "";

  if (value.length === 0) return { ok: false, reason: "Saisissez votre code PIN." };
  if (!/^\d+$/.test(value)) {
    return { ok: false, reason: "Le code PIN ne contient que des chiffres (0-9)." };
  }
  if (value.length < PIN_MIN_LENGTH) {
    return { ok: false, reason: `Le code PIN doit comporter au moins ${PIN_MIN_LENGTH} chiffres.` };
  }
  if (value.length > PIN_MAX_LENGTH) {
    return { ok: false, reason: `Le code PIN ne dépasse pas ${PIN_MAX_LENGTH} chiffres.` };
  }
  if (/^(\d)\1+$/.test(value)) {
    return { ok: false, reason: "Évitez un code PIN composé d'un seul chiffre répété (1111)." };
  }
  if (isSequential(value)) {
    return { ok: false, reason: "Évitez une suite simple (1234, 9876)." };
  }

  return { ok: true, reason: "Code PIN accepté." };
}

/** 1234, 2345… ou 9876, 8765… : trop faciles à deviner. */
function isSequential(value: string): boolean {
  let ascending = true;
  let descending = true;

  for (let i = 1; i < value.length; i += 1) {
    const previous = Number(value[i - 1]);
    const current = Number(value[i]);
    if (current !== previous + 1) ascending = false;
    if (current !== previous - 1) descending = false;
  }

  return ascending || descending;
}

/** Empreinte scrypt : c'est CE TEXTE (et rien d'autre) qui est enregistré. */
export function hashPin(pin: string): string {
  const salt = randomBytes(SALT_BYTES);
  const hash = scryptSync(pin, salt, KEY_BYTES);
  return `${SCRYPT_PREFIX}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

/**
 * Vérifie un PIN contre un hachage stocké. Renvoie `false` — jamais une exception
 * — si le hachage est illisible : une entrée corrompue ne doit pas valider.
 */
export function verifyPin(pin: string, stored: unknown): boolean {
  if (typeof stored !== "string") return false;

  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== SCRYPT_PREFIX) return false;

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[1], "base64url");
    expected = Buffer.from(parts[2], "base64url");
  } catch {
    return false;
  }

  if (salt.length === 0 || expected.length === 0) return false;

  const candidate = scryptSync(pin, salt, expected.length);
  if (candidate.length !== expected.length) return false;

  // Comparaison à temps constant : la durée ne doit pas révéler le bon préfixe.
  return timingSafeEqual(candidate, expected);
}

/**
 * Le PIN est-il exigé pour cette opération ?
 * La règle est volontairement SIMPLE : dès qu'un PIN est activé, il est demandé.
 * Aucun palier de montant — l'utilisateur a choisi cette protection pour tout.
 */
export function pinRequiredFor(operation: "withdrawal" | "transfer", pinEnabled: boolean): boolean {
  void operation;
  return pinEnabled;
}

/** Traduit l'état renvoyé par la base en message lisible. */
export function describePinState(state: {
  enabled: boolean;
  lockedUntil?: string | null;
}): string {
  if (!state.enabled) {
    return "Aucun code PIN : activez-en un pour protéger vos retraits et vos transferts.";
  }
  if (state.lockedUntil && Date.parse(state.lockedUntil) > Date.now()) {
    return `Code PIN verrouillé après plusieurs essais. Réessayez après ${new Date(
      state.lockedUntil,
    ).toLocaleTimeString("fr-FR")}.`;
  }
  return "Code PIN actif : il est demandé à chaque retrait et à chaque transfert.";
}

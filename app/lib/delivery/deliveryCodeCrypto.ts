/**
 * IBXpress – Livraison : génération et protection des codes (§13, §18).
 *
 * SERVEUR UNIQUEMENT (module `node:crypto`). Ne jamais importer ce module
 * depuis un composant client : les codes ne doivent jamais atteindre le
 * navigateur du livreur.
 *
 * Deux représentations du même code sont stockées :
 *   - `hash`  : HMAC-SHA256, pour vérifier une saisie sans jamais comparer de
 *               texte en clair (comparaison à temps constant) ;
 *   - `cipher`: AES-256-GCM, pour que le VENDEUR puisse afficher/dicter le code
 *               de collecte (§13 : « le vendeur communique le code »).
 *
 * La clé provient de `DELIVERY_CODE_SECRET`. En son absence, le service refuse
 * de fonctionner (aucune valeur de repli faible n'est utilisée).
 */

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

import { HttpError } from "../http";
import { DELIVERY_CONFIG } from "./config";

/** Sel de dérivation : fixe, il ne remplace pas le secret. */
const KEY_SALT = "ibxpress-delivery-codes-v1";
const CIPHER_VERSION = "v1";

let cachedKey: Buffer | null = null;

export function getCodeSecret(): string | null {
  const secret =
    typeof process !== "undefined" ? process.env?.DELIVERY_CODE_SECRET : undefined;
  return typeof secret === "string" && secret.trim().length >= 16 ? secret.trim() : null;
}

/** Le service de codes est-il configuré ? (sinon : 503 explicite côté API) */
export function isCodeServiceConfigured(): boolean {
  return getCodeSecret() !== null;
}

function getKey(): Buffer {
  const secret = getCodeSecret();
  if (!secret) {
    throw new HttpError(
      503,
      "Les codes de livraison ne sont pas configurés sur ce serveur (DELIVERY_CODE_SECRET manquant).",
    );
  }
  if (!cachedKey) {
    cachedKey = scryptSync(secret, KEY_SALT, 32);
  }
  return cachedKey;
}

/** Code numérique cryptographiquement aléatoire (par défaut 6 chiffres). */
export function generateDeliveryCode(
  length: number = DELIVERY_CONFIG.codes.length,
): string {
  const alphabet = DELIVERY_CONFIG.codes.alphabet;
  let code = "";
  for (let index = 0; index < length; index += 1) {
    code += alphabet[randomInt(0, alphabet.length)];
  }
  return code;
}

/** Empreinte du code (vérification). */
export function hashDeliveryCode(code: string): string {
  return createHmac("sha256", getKey()).update(code.trim()).digest("hex");
}

/** Chiffrement du code (affichage vendeur). Format : v1:iv:tag:data (base64url). */
export function encryptDeliveryCode(code: string): string {
  const iv = Buffer.from(scryptSync(String(Date.now()), KEY_SALT, 12));
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(code.trim(), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    CIPHER_VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

/** Déchiffrement : renvoie null si la charge utile est invalide ou altérée. */
export function decryptDeliveryCode(payload: string | null): string | null {
  if (!payload) return null;
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== CIPHER_VERSION) return null;

  try {
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const data = Buffer.from(parts[3], "base64url");

    const decipher = createDecipheriv("aes-256-gcm", getKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

/** Comparaison à temps constant de deux empreintes. */
export function hashesMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

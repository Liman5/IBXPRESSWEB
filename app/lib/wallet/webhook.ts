/**
 * IBXpress – Webhooks des partenaires de paiement (SERVEUR UNIQUEMENT).
 *
 * RÈGLE (§10) : un webhook n'est JAMAIS cru sur parole. Avant de créditer quoi
 * que ce soit, il faut :
 *   1. vérifier la SIGNATURE (HMAC) — sinon n'importe qui pourrait annoncer un
 *      paiement qui n'existe pas ;
 *   2. vérifier la référence fournisseur (déjà traitée ?) ;
 *   3. vérifier le montant et la devise ;
 *   4. conserver l'événement AVANT de l'appliquer (un rejet est une information).
 *
 * Aucune clé n'est stockée en base : elle vit dans les variables d'environnement
 * (`PAYSTACK_SECRET_KEY`, `FLUTTERWAVE_SECRET_HASH`…), jamais dans le code.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

/** Partenaires connus. Un partenaire inconnu est refusé, pas « ignoré ». */
export const PAYMENT_PROVIDERS = ["paystack", "flutterwave", "manual"] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export function isKnownProvider(value: unknown): value is PaymentProvider {
  return typeof value === "string" && (PAYMENT_PROVIDERS as readonly string[]).includes(value);
}

/**
 * Clé secrète du partenaire, lue dans l'environnement.
 * `manual` n'a pas de clé : c'est un encaissement constaté par un administrateur,
 * toujours tracé, et jamais signé par un tiers.
 */
export function providerSecret(provider: PaymentProvider): string | null {
  const name =
    provider === "paystack"
      ? "PAYSTACK_SECRET_KEY"
      : provider === "flutterwave"
        ? "FLUTTERWAVE_SECRET_HASH"
        : null;
  if (!name) return null;
  const value = process.env[name];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

/** Le connecteur est-il configuré ? (Sinon : mode « encaissement non exécuté ».) */
export function isProviderConfigured(provider: PaymentProvider): boolean {
  if (provider === "manual") return true;
  return providerSecret(provider) !== null;
}

/** Comparaison à temps constant : évite de laisser fuiter la signature attendue. */
export function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(String(a), "utf8");
  const right = Buffer.from(String(b), "utf8");
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}

/**
 * Signature HMAC-SHA256 du corps brut de la requête.
 * ⚠️ On signe le corps BRUT (jamais un objet re-sérialisé : l'ordre des clés
 * changerait la signature).
 */
export function computeHmacSignature(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

/**
 * Vérifie une signature SHA-256 en hexadécimal (Paystack) ou en base64
 * (Flutterwave). Renvoie `false` — jamais une exception — pour que l'appelant
 * décide : un webhook non signé est CONSERVÉ puis rejeté.
 */
export function verifyHexSignature(params: {
  rawBody: string;
  secret: string;
  signature: string | null;
}): boolean {
  if (!params.signature) return false;
  return constantTimeEquals(computeHmacSignature(params.rawBody, params.secret), params.signature);
}

export function verifyBase64Signature(params: {
  rawBody: string;
  secret: string;
  signature: string | null;
}): boolean {
  if (!params.signature) return false;
  const expected = createHmac("sha256", params.secret).update(params.rawBody, "utf8").digest("base64");
  return constantTimeEquals(expected, params.signature);
}

/**
 * Normalise un événement entrant : ne garde que ce dont le moteur a besoin.
 * Tout le reste est conservé brut dans `payment_webhooks.payload`, pour l'audit.
 */
export interface NormalizedWebhookEvent {
  eventId: string | null;
  eventType: string | null;
  providerReference: string | null;
  amount: number | null;
  currency: string | null;
  status: "succeeded" | "failed" | "pending" | "unknown";
}

export function normalizeWebhookEvent(
  provider: PaymentProvider,
  payload: Record<string, unknown>,
): NormalizedWebhookEvent {
  const data = (payload?.data ?? {}) as Record<string, unknown>;
  const source = provider === "paystack" ? data : payload;

  const rawAmount = Number(source?.amount ?? data?.amount);
  /**
   * Paystack exprime le montant en sous-unités (kobo/pesewa). Un montant en FCFA
   * est donc divisé par 100 : c'est la cause d'erreur la plus fréquente d'un
   * mauvais crédit.
   */
  const divisor = provider === "paystack" ? 100 : 1;

  const statusRaw = String(source?.status ?? data?.status ?? "").toLowerCase();
  const status =
    ["success", "successful", "succeeded", "completed"].includes(statusRaw)
      ? "succeeded"
      : ["failed", "cancelled", "reversed"].includes(statusRaw)
        ? "failed"
        : ["pending", "processing"].includes(statusRaw)
          ? "pending"
          : "unknown";

  return {
    eventId: String(payload?.id ?? payload?.event_id ?? source?.id ?? "") || null,
    eventType: String(payload?.event ?? payload?.event_type ?? "") || null,
    providerReference: String(
      source?.reference ?? source?.tx_ref ?? data?.reference ?? data?.tx_ref ?? "",
    ) || null,
    amount: Number.isFinite(rawAmount) ? Math.round((rawAmount / divisor) * 100) / 100 : null,
    currency: String(source?.currency ?? data?.currency ?? "").toUpperCase() || null,
    status,
  };
}

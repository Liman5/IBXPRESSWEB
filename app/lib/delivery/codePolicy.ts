/**
 * IBXpress – Livraison : règles d'usage des codes à usage unique (§13, §18, §33).
 *
 * Module PUR : il décrit quand un code peut être utilisé et ce qu'il faut
 * présenter comme preuve. Il est utilisé par l'API (message précis) et par
 * l'interface (pré-contrôle), et couvert par tests/delivery/codePolicy.test.ts.
 *
 * La décision finale reste prise EN BASE par `delivery_verify_code()` : deux
 * livreurs ne peuvent pas consommer le même code, et chaque tentative échouée
 * est persistée.
 */

import { DELIVERY_CONFIG } from "./config";

/* ───────────────────────────── Usages du code ───────────────────────────── */

export const CODE_PURPOSES = {
  PICKUP: "pickup",
  DELIVERY: "delivery",
} as const;

export type CodePurpose = (typeof CODE_PURPOSES)[keyof typeof CODE_PURPOSES];

export const CODE_PURPOSE_LABELS: Record<CodePurpose, string> = {
  pickup: "Code de collecte",
  delivery: "Code de livraison",
};

/** Durée de validité selon l'usage (§13 et §18). */
export function codeTtlMinutes(purpose: CodePurpose): number {
  const map = DELIVERY_CONFIG.codes.ttlMinutesByPurpose;
  return purpose === CODE_PURPOSES.PICKUP ? map.pickup : map.delivery;
}

/* ─────────────────────────── Motifs de refus ────────────────────────────── */

export const CODE_FAILURE_REASONS = {
  MISSION_NOT_FOUND: "mission_not_found",
  STATUS_MISMATCH: "status_mismatch",
  NOT_ISSUED: "code_not_issued",
  ALREADY_USED: "code_already_used",
  EXPIRED: "code_expired",
  TOO_MANY_ATTEMPTS: "too_many_attempts",
  INVALID: "invalid_code",
} as const;

export type CodeFailureReason =
  (typeof CODE_FAILURE_REASONS)[keyof typeof CODE_FAILURE_REASONS];

/** Messages destinés au livreur / au vendeur (jamais de détail technique). */
export const CODE_FAILURE_MESSAGES: Record<CodeFailureReason, string> = {
  mission_not_found: "Mission introuvable.",
  status_mismatch: "La mission a changé d'état. Rechargez la page et réessayez.",
  code_not_issued: "Aucun code n'a encore été généré pour cette mission.",
  code_already_used: "Ce code a déjà été utilisé : il n'est plus valable.",
  code_expired: "Ce code a expiré. Demandez un nouveau code au vendeur.",
  too_many_attempts:
    "Trop de tentatives incorrectes. Le code est verrouillé : demandez-en un nouveau.",
  invalid_code: "Code incorrect.",
};

export interface CodeState {
  consumedAt: string | null;
  expiresAt: string;
  attempts: number;
  maxAttempts: number;
}

export interface CodeAvailability {
  available: boolean;
  reason?: CodeFailureReason;
}

/**
 * Un code peut-il être tenté ? (expiration, consommation, verrouillage)
 * Le résultat sert au message affiché ; la vérification de la valeur reste
 * atomique en base.
 */
export function evaluateCodeAvailability(
  state: CodeState,
  now: Date = new Date(),
): CodeAvailability {
  if (state.consumedAt !== null) {
    return { available: false, reason: CODE_FAILURE_REASONS.ALREADY_USED };
  }

  const expiresAt = new Date(state.expiresAt);
  if (!Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() < now.getTime()) {
    return { available: false, reason: CODE_FAILURE_REASONS.EXPIRED };
  }

  if (state.attempts >= state.maxAttempts) {
    return { available: false, reason: CODE_FAILURE_REASONS.TOO_MANY_ATTEMPTS };
  }

  return { available: true };
}

/** Tentatives restantes avant verrouillage. */
export function attemptsRemaining(state: CodeState): number {
  return Math.max(0, state.maxAttempts - state.attempts);
}

/** Date d'expiration d'un code nouvellement émis. */
export function computeCodeExpiry(
  purpose: CodePurpose,
  from: Date = new Date(),
): string {
  return new Date(from.getTime() + codeTtlMinutes(purpose) * 60_000).toISOString();
}

/* ─────────────────────── Preuves de collecte (§14) ─────────────────────── */

export const PROOF_KINDS = {
  PICKUP_PHOTO: "pickup_photo",
  PACKAGING_PHOTO: "packaging_photo",
  DELIVERY_PHOTO: "delivery_photo",
  SIGNATURE: "signature",
  WEIGHT: "weight",
  PACKAGE_NUMBER: "package_number",
  OTHER: "other",
} as const;

export type ProofKind = (typeof PROOF_KINDS)[keyof typeof PROOF_KINDS];

export const PROOF_KIND_LABELS: Record<ProofKind, string> = {
  pickup_photo: "Photo du colis",
  packaging_photo: "Photo de l'emballage",
  delivery_photo: "Photo de la livraison",
  signature: "Signature numérique",
  weight: "Poids relevé",
  package_number: "Numéro de colis",
  other: "Autre",
};

export interface PickupProofRequirements {
  /** Une photo est-elle exigée ? (jamais obligatoire par défaut, §14) */
  photoRequired: boolean;
  reason?: string;
  allowWeight: boolean;
  allowPackageNumber: boolean;
  allowSignature: boolean;
}

/** Exigences de preuve pour la collecte, selon la politique IBXpress. */
export function pickupProofRequirements(parcelValue: number): PickupProofRequirements {
  const config = DELIVERY_CONFIG.proof.pickup;
  const threshold = config.photoRequiredAboveValue;
  const photoRequired = threshold !== null && parcelValue > threshold;

  return {
    photoRequired,
    reason: photoRequired
      ? `Une photo du colis est demandée pour les colis déclarés au-delà de ${threshold?.toLocaleString(
          "fr-FR",
        )} (valeur protégée).`
      : undefined,
    allowWeight: config.allowWeight,
    allowPackageNumber: config.allowPackageNumber,
    allowSignature: config.allowSignature,
  };
}

/** Les preuves fournies satisfont-elles la politique ? */
export function hasRequiredPickupProof(
  proofs: readonly { kind: string }[],
  requirements: PickupProofRequirements,
): boolean {
  if (!requirements.photoRequired) return true;
  const photoKinds: string[] = [PROOF_KINDS.PICKUP_PHOTO, PROOF_KINDS.PACKAGING_PHOTO];
  return proofs.some((proof) => photoKinds.includes(proof.kind));
}

/* ────────────────── Preuve de livraison (§19) ───────────────────────────── */

/** Types de preuve acceptés à la livraison. */
export const DELIVERY_PROOF_KINDS: readonly string[] = [
  PROOF_KINDS.DELIVERY_PHOTO,
  PROOF_KINDS.SIGNATURE,
  PROOF_KINDS.PACKAGE_NUMBER,
  PROOF_KINDS.OTHER,
];

export function isDeliveryProofKind(kind: unknown): boolean {
  return typeof kind === "string" && DELIVERY_PROOF_KINDS.includes(kind);
}

export interface DeliveryProofRequirements {
  photoRequired: boolean;
  reason?: string;
  allowSignature: boolean;
  allowPackageNumber: boolean;
}

/**
 * Exigences de preuve pour la livraison.
 * Par défaut AUCUNE photo n'est exigée (§19 : « permettre éventuellement ») :
 * le code de livraison reste la preuve principale.
 */
export function deliveryProofRequirements(): DeliveryProofRequirements {
  const config = DELIVERY_CONFIG.proof.delivery;
  return {
    photoRequired: config.photoRequired,
    reason: config.photoRequired
      ? "Une photo du colis livré est demandée par la politique de livraison IBXpress."
      : undefined,
    allowSignature: config.allowSignature,
    allowPackageNumber: config.allowPackageNumber,
  };
}

/** Statuts pendant lesquels une preuve de livraison peut être déposée. */
export const DELIVERY_PROOF_STATUSES: readonly string[] = [
  "picked_up",
  "in_transit",
  "driver_arrived_delivery",
  "delivery_verification",
  "delivered",
];

export interface ProofWindowInput {
  kind: string;
  status: string;
  deliveredAt: string | null;
  now?: Date;
}

/**
 * Une preuve peut-elle être ajoutée maintenant ?
 * - preuve de collecte : uniquement pendant la phase de collecte ;
 * - preuve de livraison : de la prise en charge jusqu'à
 *   `afterDeliveryWindowMinutes` après la livraison (§19 : dossier de preuve).
 */
export function isProofWindowOpen(input: ProofWindowInput): boolean {
  const { kind, status, deliveredAt } = input;
  const now = input.now ?? new Date();

  if (isDeliveryProofKind(kind)) {
    if (!DELIVERY_PROOF_STATUSES.includes(status)) return false;
    if (status !== "delivered") return true;

    const windowMinutes = DELIVERY_CONFIG.proof.delivery.afterDeliveryWindowMinutes;
    if (!deliveredAt) return true;
    const deliveredTime = Date.parse(deliveredAt);
    if (Number.isNaN(deliveredTime)) return false;
    return now.getTime() - deliveredTime <= windowMinutes * 60 * 1000;
  }

  const pickupKinds: string[] = [PROOF_KINDS.PICKUP_PHOTO, PROOF_KINDS.PACKAGING_PHOTO, PROOF_KINDS.WEIGHT];
  if (pickupKinds.includes(kind)) {
    return [
      "driver_accepted",
      "driver_en_route_to_pickup",
      "driver_arrived_pickup",
      "pickup_verification",
      "picked_up",
    ].includes(status);
  }

  return isDeliveryProofKind(kind);
}

/* ───────────────── Validation des fichiers de preuve (§14) ─────────────── */

const PROOF_MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function proofExtensionForMimeType(mimeType: string): string | null {
  return PROOF_MIME_EXTENSIONS[mimeType.toLowerCase()] ?? null;
}

/** Type MIME et taille contrôlés AVANT tout stockage. */
export function validateProofUploadMeta(meta: {
  mimeType?: unknown;
  sizeBytes?: unknown;
}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const config = DELIVERY_CONFIG.proof.pickup;
  const mimeType = typeof meta.mimeType === "string" ? meta.mimeType.toLowerCase() : "";
  const allowed = config.allowedMimeTypes as readonly string[];

  if (mimeType.length === 0) {
    errors.push("Type de fichier manquant.");
  } else if (!allowed.includes(mimeType)) {
    errors.push("Format non accepté (JPEG, PNG ou WEBP uniquement).");
  }

  const size = typeof meta.sizeBytes === "number" ? meta.sizeBytes : Number.NaN;
  if (!Number.isFinite(size) || size <= 0) {
    errors.push("Fichier vide ou taille illisible.");
  } else if (size > config.maxFileSizeBytes) {
    const maxMb = Math.round(config.maxFileSizeBytes / (1024 * 1024));
    errors.push(`Fichier trop volumineux (maximum ${maxMb} Mo).`);
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Chemin dans le bucket privé des preuves.
 * Format : deliveries/{deliveryId}/{kind}-{timestamp}.{ext}
 * Le nom d'origine du fichier n'est jamais utilisé (§33).
 */
export function buildProofStoragePath(
  deliveryId: string,
  kind: string,
  mimeType: string,
  timestamp: number = Date.now(),
): string | null {
  const extension = proofExtensionForMimeType(mimeType);
  if (!extension) return null;
  if (!/^[0-9a-fA-F-]{36}$/.test(deliveryId)) return null;
  if (!/^[a-z_]{3,20}$/.test(kind)) return null;
  return `deliveries/${deliveryId}/${kind}-${timestamp}.${extension}`;
}

/**
 * IBXpress – Livraison : politique documentaire des livreurs (§8 étape 4, §33).
 *
 * Le dépôt des documents est centralisé ici : types acceptés, taille maximale,
 * bucket privé, nommage des fichiers. Aucun nom de fichier fourni par le client
 * n'est utilisé (§33).
 *
 * Module PUR, couvert par tests/delivery/driverDocuments.test.ts.
 */

import { DELIVERY_CONFIG } from "./config";

/* ─────────────────────────── Types de documents ─────────────────────────── */

export const DRIVER_DOCUMENT_TYPES = {
  ID_CARD: "id_card",
  DRIVER_LICENSE: "driver_license",
  VEHICLE_REGISTRATION: "vehicle_registration",
  VEHICLE_PHOTO: "vehicle_photo",
  INSURANCE: "insurance",
  CRIMINAL_RECORD: "criminal_record",
  ADDRESS_PROOF: "address_proof",
  SELFIE:"selfie",AUTHORIZATION:"authorization",COMMERCIAL:"commercial",OWNER_CONSENT:"owner_consent",
  OTHER: "other",
} as const;

export type DriverDocumentType =
  (typeof DRIVER_DOCUMENT_TYPES)[keyof typeof DRIVER_DOCUMENT_TYPES];

export const DRIVER_DOCUMENT_LABELS: Record<DriverDocumentType, string> = {
  id_card: "Pièce d'identité",
  driver_license: "Permis de conduire",
  vehicle_registration: "Carte grise du véhicule",
  vehicle_photo: "Photo du véhicule",
  insurance: "Attestation d'assurance",
  criminal_record: "Casier judiciaire",
  address_proof: "Justificatif de domicile",
  selfie:"Vérification photo",authorization:"Autorisation professionnelle",commercial:"Documents commerciaux",owner_consent:"Autorisation du propriétaire",
  other: "Autre document",
};

export const ALL_DRIVER_DOCUMENT_TYPES: readonly DriverDocumentType[] = Object.values(
  DRIVER_DOCUMENT_TYPES,
);

export function isDriverDocumentType(value: unknown): value is DriverDocumentType {
  return (
    typeof value === "string" && (ALL_DRIVER_DOCUMENT_TYPES as readonly string[]).includes(value)
  );
}

/** Documents exigés par la politique IBXpress (source : DELIVERY_CONFIG). */
export const REQUIRED_DRIVER_DOCUMENTS: readonly DriverDocumentType[] =
  DELIVERY_CONFIG.driverOnboarding.requiredDocuments.filter(isDriverDocumentType);

/** Documents facultatifs (assurance, casier judiciaire, etc.). */
export const OPTIONAL_DRIVER_DOCUMENTS: readonly DriverDocumentType[] =
  DELIVERY_CONFIG.driverOnboarding.optionalDocuments.filter(isDriverDocumentType);

/* ───────────────────────── Statut d'un document ─────────────────────────── */

export const DRIVER_DOCUMENT_STATUS = {
  PENDING: "pending",
  APPROVED: "approved",
  REJECTED: "rejected",
  EXPIRED: "expired",
} as const;

export type DriverDocumentStatus =
  (typeof DRIVER_DOCUMENT_STATUS)[keyof typeof DRIVER_DOCUMENT_STATUS];

export const DRIVER_DOCUMENT_STATUS_LABELS: Record<DriverDocumentStatus, string> = {
  pending: "En attente de vérification",
  approved: "Validé",
  rejected: "Refusé",
  expired: "Expiré",
};

/* ─────────────────── Règles de dépôt (type, taille, chemin) ─────────────── */

const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export function extensionForMimeType(mimeType: string): string | null {
  return MIME_EXTENSIONS[mimeType.toLowerCase()] ?? null;
}

export interface DocumentUploadMeta {
  mimeType?: unknown;
  sizeBytes?: unknown;
}

export interface DocumentUploadValidation {
  ok: boolean;
  errors: string[];
}

/** Contrôle le type MIME et la taille AVANT tout stockage. */
export function validateDocumentUploadMeta(meta: DocumentUploadMeta): DocumentUploadValidation {
  const errors: string[] = [];
  const mimeType = typeof meta.mimeType === "string" ? meta.mimeType.toLowerCase() : "";
  const allowed = DELIVERY_CONFIG.driverOnboarding.allowedDocumentMimeTypes as readonly string[];

  if (mimeType.length === 0) {
    errors.push("Type de fichier manquant.");
  } else if (!allowed.includes(mimeType)) {
    errors.push("Format non accepté (JPEG, PNG, WEBP ou PDF uniquement).");
  }

  const size = typeof meta.sizeBytes === "number" ? meta.sizeBytes : Number.NaN;
  if (!Number.isFinite(size) || size <= 0) {
    errors.push("Fichier vide ou taille illisible.");
  } else if (size > DELIVERY_CONFIG.driverOnboarding.maxDocumentSizeBytes) {
    const maxMb = Math.round(
      DELIVERY_CONFIG.driverOnboarding.maxDocumentSizeBytes / (1024 * 1024),
    );
    errors.push(`Fichier trop volumineux (maximum ${maxMb} Mo).`);
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Chemin de stockage dans le bucket privé.
 * Format : drivers/{driverId}/{docType}-{timestamp}.{ext}
 */
export function buildDriverDocumentPath(
  driverId: string,
  docType: DriverDocumentType,
  mimeType: string,
  timestamp: number = Date.now(),
): string | null {
  const extension = extensionForMimeType(mimeType);
  if (!extension) return null;
  if (!/^[0-9a-fA-F-]{36}$/.test(driverId)) return null;
  return `drivers/${driverId}/${docType}-${timestamp}.${extension}`;
}

/* ───────────────────────────── Complétude ──────────────────────────────── */

export interface DocumentRef {
  docType: string;
  status: string;
  expiresAt?: string | Date | null;
}

/** Documents exigés qui ne sont pas (encore) validés. */
export function missingRequiredDocuments(documents: readonly DocumentRef[]): DriverDocumentType[] {
  const valid = new Set(
    documents
      .filter((document) => documentIsValid(document))
      .map((document) => document.docType),
  );
  return REQUIRED_DRIVER_DOCUMENTS.filter((docType) => !valid.has(docType));
}

/** Documents exigés déjà déposés (ni refusés, ni absents). */
export function submittedRequiredDocuments(
  documents: readonly DocumentRef[],
): DriverDocumentType[] {
  const submitted = new Set(
    documents
      .filter((document) => document.status === DRIVER_DOCUMENT_STATUS.PENDING
        ? document.expiresAt == null || new Date(document.expiresAt).getTime() > Date.now()
        : documentIsValid(document))
      .map((document) => document.docType),
  );
  return REQUIRED_DRIVER_DOCUMENTS.filter((docType) => submitted.has(docType));
}

/** Un document est-il valide (validé et non expiré) ? */
export function documentIsValid(
  document: { status: string; expiresAt?: string | Date | null },
  now: Date = new Date(),
): boolean {
  if (document.status !== DRIVER_DOCUMENT_STATUS.APPROVED) return false;
  if (document.expiresAt != null && !Number.isFinite(new Date(document.expiresAt).getTime())) return false;
  return !isDocumentExpired(document.expiresAt ?? null, now);
}

export function isDocumentExpired(
  expiresAt: string | Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!expiresAt) return false;
  const date = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return false;
  return date.getTime() <= now.getTime();
}

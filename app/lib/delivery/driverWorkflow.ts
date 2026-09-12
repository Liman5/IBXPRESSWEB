/**
 * IBXpress – Livraison : workflow d'inscription et de vérification des livreurs
 * (§8 et §9).
 *
 * Deux règles majeures y sont centralisées :
 *  1. Le statut d'un livreur est une MACHINE D'ÉTAT : seules les transitions de
 *     DRIVER_STATUS_TRANSITIONS sont autorisées, et elles sont réservées à
 *     l'administration (les API le vérifient, le trigger SQL le garantit).
 *  2. Ce qu'un livreur peut modifier dépend de son statut (DRIVER_EDITABLE_FIELDS).
 *
 * Module PUR, couvert par tests/delivery/driverWorkflow.test.ts.
 */

import { DELIVERY_CONFIG } from "./config";
import { DRIVER_STATUS, type DriverStatus } from "./constants";
import { missingRequiredDocuments, type DriverDocumentType } from "./driverDocuments";

const S = DRIVER_STATUS;

/* ──────────────── Machine d'état du statut livreur (§8 étape 7) ─────────── */

export const DRIVER_STATUS_TRANSITIONS: Record<DriverStatus, readonly DriverStatus[]> = {
  /**
   * Soumise par le livreur. Un dossier DOIT passer par `under_review` avant
   * d'être approuvé : `pending → approved` est volontairement interdit.
   */
  pending: [S.UNDER_REVIEW, S.REJECTED, S.SUSPENDED],
  /** Examen : approbation, refus, renvoi pour correction, ou suspension. */
  under_review: [S.APPROVED, S.REJECTED, S.PENDING, S.SUSPENDED],
  /**
   * Approuvé : suspension, expiration des documents, nouvelle vérification,
   * réouverture pour correction, ou révocation de l'approbation.
   */
  approved: [S.SUSPENDED, S.EXPIRED, S.UNDER_REVIEW, S.PENDING, S.REJECTED],
  /** Refusé : correction du dossier puis nouvel examen. */
  rejected: [S.UNDER_REVIEW, S.PENDING, S.SUSPENDED],
  /** Suspendu : réactivation après vérification, nouvel examen, refus, correction. */
  suspended: [S.UNDER_REVIEW, S.APPROVED, S.REJECTED, S.PENDING],
  /** Documents expirés : renouvellement puis vérification. */
  expired: [S.UNDER_REVIEW, S.APPROVED, S.REJECTED, S.SUSPENDED, S.PENDING],
};

export class DriverStatusTransitionError extends Error {
  readonly from: DriverStatus;
  readonly to: DriverStatus;

  constructor(from: DriverStatus, to: DriverStatus, message?: string) {
    super(message ?? `Transition de statut livreur interdite : ${from} → ${to}`);
    this.name = "DriverStatusTransitionError";
    this.from = from;
    this.to = to;
  }
}

export function isDriverStatus(value: unknown): value is DriverStatus {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(DRIVER_STATUS_TRANSITIONS, value);
}

export function canDriverStatusTransition(from: DriverStatus, to: DriverStatus): boolean {
  const allowed = DRIVER_STATUS_TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

export function assertDriverStatusTransition(from: DriverStatus, to: DriverStatus): void {
  if (!canDriverStatusTransition(from, to)) throw new DriverStatusTransitionError(from, to);
}

/** Seul un livreur approuvé peut recevoir des missions (§8). */
export function isDriverActiveForMissions(status: DriverStatus): boolean {
  return status === S.APPROVED;
}

/* ─────────────── Ce que le livreur peut modifier selon son statut ───────── */

export type DriverProfileField = "full_name" | "phone" | "city" | "country_code" | "vehicle";

export const DRIVER_EDITABLE_FIELDS: Record<DriverStatus, readonly DriverProfileField[]> = {
  pending: ["full_name", "phone", "city", "country_code", "vehicle"],
  under_review: ["phone", "city", "vehicle"],
  approved: ["phone", "city"],
  rejected: ["full_name", "phone", "city", "country_code", "vehicle"],
  suspended: ["phone", "city"],
  expired: ["phone", "city", "vehicle"],
};

export function canDriverEditField(status: DriverStatus, field: DriverProfileField): boolean {
  return (DRIVER_EDITABLE_FIELDS[status] ?? []).includes(field);
}

/**
 * Dépôt de documents. Pendant une suspension, seul le support intervient
 * (politique centralisée dans DELIVERY_CONFIG.driverOnboarding).
 */
export function canDriverUploadDocuments(status: DriverStatus): boolean {
  if (status === S.SUSPENDED) {
    return DELIVERY_CONFIG.driverOnboarding.allowUploadWhileSuspended;
  }
  return true;
}

/**
 * Effet d'un dépôt/modification de document sur le statut.
 * Un livreur approuvé (ou expiré) repasse en vérification : ses documents ne
 * sont plus couverts par la vérification précédente (sécurité d'abord).
 */
export function driverStatusAfterDocumentChange(current: DriverStatus): DriverStatus {
  if (!DELIVERY_CONFIG.driverOnboarding.reverifyOnDocumentChange) return current;
  if (current === S.APPROVED || current === S.EXPIRED) return S.UNDER_REVIEW;
  return current;
}

/** Peut-on (re)soumettre une candidature depuis ce statut ? */
export function canDriverSubmitApplication(current: DriverStatus | null): boolean {
  if (current === null) return true;
  return current === S.PENDING || current === S.REJECTED || current === S.EXPIRED;
}

/* ─────────────── Étapes du parcours d'inscription (§8 étapes 1 à 6) ─────── */

export const DRIVER_ONBOARDING_STEPS = [
  { id: "account", label: "Inscription", required: true },
  { id: "identity", label: "Informations personnelles", required: true },
  { id: "vehicle", label: "Informations du véhicule", required: true },
  { id: "documents", label: "Documents justificatifs", required: true },
  { id: "terms", label: "Acceptation des conditions", required: true },
  { id: "review", label: "Examen par IBXpress", required: true },
] as const;

export type DriverOnboardingStepId = (typeof DRIVER_ONBOARDING_STEPS)[number]["id"];

export const DRIVER_ONBOARDING_FIELD_LABELS: Record<string, string> = {
  full_name: "Nom complet",
  phone: "Téléphone",
  vehicle: "Informations du véhicule",
  terms: "Acceptation des conditions de service",
};

/* ───────────────────── Complétude d'une candidature ─────────────────────── */

export interface DriverApplicationVehicle {
  vehicleType: string;
  plateNumber?: string | null;
  capacityWeightKg?: number | null;
}

export interface DriverApplicationInput {
  fullName: string;
  phone: string;
  city: string | null;
  countryCode: string;
  vehicle: DriverApplicationVehicle | null;
  acceptedTerms: boolean;
  documents: readonly { docType: string; status: string }[];
}

export interface DriverApplicationAssessment {
  /** Toutes les étapes obligatoires sont satisfaites. */
  complete: boolean;
  /** Motifs lisibles (affichés au livreur). */
  missing: string[];
  /** Documents exigés manquants. */
  missingDocuments: DriverDocumentType[];
}

/**
 * Évalue la complétude d'une candidature AVANT soumission.
 * Le livreur peut donc savoir précisément ce qu'il reste à fournir, et le
 * serveur ne soumet jamais un dossier incomplet.
 */
export function assessDriverApplication(
  input: DriverApplicationInput,
): DriverApplicationAssessment {
  const missing: string[] = [];

  if (input.fullName.trim().length < 2) missing.push(DRIVER_ONBOARDING_FIELD_LABELS.full_name);
  if (input.phone.trim().length < 6) missing.push(DRIVER_ONBOARDING_FIELD_LABELS.phone);
  if (!input.vehicle || input.vehicle.vehicleType.trim().length === 0) {
    missing.push(DRIVER_ONBOARDING_FIELD_LABELS.vehicle);
  }
  if (!input.acceptedTerms) missing.push(DRIVER_ONBOARDING_FIELD_LABELS.terms);

  const missingDocuments = missingRequiredDocuments(input.documents);

  return {
    complete: missing.length === 0 && missingDocuments.length === 0,
    missing,
    missingDocuments,
  };
}

/** Le paiement du livreur n'intervient qu'après approbation (§21). */
export function driverNeedsApprovalBeforeMissions(status: DriverStatus): boolean {
  return !isDriverActiveForMissions(status);
}


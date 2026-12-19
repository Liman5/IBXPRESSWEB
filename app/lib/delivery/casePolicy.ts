/**
 * IBXpress – Livraison : retours, incidents et litiges (§23 à §26).
 *
 * Module PUR : workflows, motifs, catégories et garde-fous.
 * Deux règles non négociables y sont encodées :
 *  1. aucun responsable n'est désigné automatiquement (§23, §24) ;
 *  2. un retour ne saute jamais une étape du workflow (§25).
 */

import { DELIVERY_CONFIG } from "./config";

/* ─────────────────────────── Incidents (§23, §24) ─────────────────────────── */

export const INCIDENT_TYPES: Record<string, string> = {
  location_unavailable: "Suivi de position indisponible",
  package_damaged: "Colis endommagé",
  package_lost: "Colis perdu",
  theft: "Colis volé",
  accident: "Accident",
  assault: "Agression",
  breakdown: "Panne",
  packaging: "Emballage inadapté",
  declared_value: "Valeur mal déclarée",
  prohibited: "Colis interdit",
  refused: "Refus de réception",
  delivery_failed: "Livraison impossible",
  address_issue: "Problème d'adresse",
  buyer_absent: "Client absent",
  seller_unavailable: "Vendeur indisponible",
  payment_issue: "Problème de paiement",
  other: "Autre",
};

export function isIncidentType(value: unknown): boolean {
  return typeof value === "string" && Object.keys(INCIDENT_TYPES).includes(value);
}

export const INCIDENT_SEVERITIES = ["low", "medium", "high"] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];

export const RESPONSIBLE_PARTIES = ["buyer", "seller", "driver", "platform", "unknown"] as const;
export type ResponsibleParty = (typeof RESPONSIBLE_PARTIES)[number];

export const RESPONSIBLE_PARTY_LABELS: Record<ResponsibleParty, string> = {
  buyer: "Acheteur",
  seller: "Vendeur",
  driver: "Livreur",
  platform: "IBXpress",
  unknown: "À déterminer",
};

/**
 * §23 / §24 : la responsabilité n'est jamais déduite par le système.
 * Seule une valeur explicite (donc une décision humaine tracée) est acceptée.
 */
export function resolveResponsibility(requested: unknown): ResponsibleParty {
  if (
    typeof requested === "string" &&
    (RESPONSIBLE_PARTIES as readonly string[]).includes(requested)
  ) {
    return requested as ResponsibleParty;
  }
  return "unknown";
}

export interface IncidentDecision {
  allowed: boolean;
  reason?: string;
}

/** La responsabilité ne peut être fixée que sur un dossier documenté. */
export function canAssignResponsibility(params: {
  hasEvidence: boolean;
  hasResolutionNote: boolean;
  party: ResponsibleParty;
}): IncidentDecision {
  if (params.party === "unknown") return { allowed: true };
  if (!params.hasEvidence) {
    return { allowed: false, reason: "Aucune responsabilité sans élément vérifiable (preuves)." };
  }
  if (!params.hasResolutionNote) {
    return {
      allowed: false,
      reason: "Toute attribution de responsabilité exige une décision écrite.",
    };
  }
  return { allowed: true };
}

/* ───────────────────────────── Retours (§25) ─────────────────────────────── */

export const RETURN_REASONS: Record<string, string> = {
  buyer_absent: "Client absent",
  buyer_refused: "Client refuse le colis",
  wrong_address: "Mauvaise adresse",
  not_as_described: "Produit non conforme",
  damaged: "Produit endommagé",
  seller_unavailable: "Vendeur indisponible",
  payment_issue: "Problème de paiement",
  transport_incident: "Incident de transport",
  other: "Autre",
};

export const RETURN_STATUS = {
  REQUIRED: "return_required",
  ASSIGNED: "return_assigned",
  PICKUP: "return_pickup",
  IN_TRANSIT: "return_in_transit",
  RETURNED: "returned_to_seller",
  CANCELLED: "cancelled",
} as const;

export type ReturnStatus = (typeof RETURN_STATUS)[keyof typeof RETURN_STATUS];

export const RETURN_STATUS_LABELS: Record<ReturnStatus, string> = {
  return_required: "Retour demandé",
  return_assigned: "Retour assigné",
  return_pickup: "Colis repris",
  return_in_transit: "Retour en transit",
  returned_to_seller: "Retourné au vendeur",
  cancelled: "Retour annulé",
};

/** Progression STRICTE du retour (§25) : aucun saut d'étape. */
export const RETURN_FLOW: Record<ReturnStatus, readonly ReturnStatus[]> = {
  return_required: [RETURN_STATUS.ASSIGNED, RETURN_STATUS.CANCELLED],
  return_assigned: [RETURN_STATUS.PICKUP, RETURN_STATUS.CANCELLED],
  return_pickup: [RETURN_STATUS.IN_TRANSIT],
  return_in_transit: [RETURN_STATUS.RETURNED],
  returned_to_seller: [],
  cancelled: [],
};

export function canAdvanceReturn(from: ReturnStatus, to: ReturnStatus): boolean {
  return RETURN_FLOW[from]?.includes(to) ?? false;
}

export function isTerminalReturn(status: ReturnStatus): boolean {
  return status === RETURN_STATUS.RETURNED || status === RETURN_STATUS.CANCELLED;
}

/** Un retour peut-il être facturé ? (politique IBXpress/vendeur, §25) */
export function returnIsChargeable(): boolean {
  return DELIVERY_CONFIG.returns.chargeable;
}

export function validateReturnInput(raw: { reason?: unknown; notes?: unknown }): {
  ok: boolean;
  errors: string[];
  reason?: string;
  notes?: string;
} {
  const errors: string[] = [];

  const reason = typeof raw.reason === "string" ? raw.reason : "";
  if (!(reason in RETURN_REASONS)) errors.push("Motif de retour invalide.");

  const notes = typeof raw.notes === "string" ? raw.notes.trim() : "";
  if (notes.length > 1000) errors.push("Les notes sont trop longues (1000 caractères maximum).");

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, errors: [], reason, notes: notes.length > 0 ? notes : undefined };
}

/* ───────────────────────────── Litiges (§26) ─────────────────────────────── */

export const DISPUTE_CATEGORIES: Record<string, string> = {
  not_delivered: "Colis non reçu",
  not_as_described: "Produit non conforme",
  damaged: "Produit endommagé",
  late: "Livraison en retard",
  wrong_amount: "Montant contesté",
  driver_conduct: "Comportement du livreur",
  other: "Autre",
};

export const DISPUTE_STATUS = {
  OPEN: "open",
  INVESTIGATING: "investigating",
  AWAITING_INFO: "awaiting_info",
  RESOLVED: "resolved",
  REJECTED: "rejected",
  CLOSED: "closed",
} as const;

export type DisputeStatus = (typeof DISPUTE_STATUS)[keyof typeof DISPUTE_STATUS];

export const DISPUTE_STATUS_LABELS: Record<DisputeStatus, string> = {
  open: "Ouvert",
  investigating: "En cours d'examen",
  awaiting_info: "Informations demandées",
  resolved: "Résolu",
  rejected: "Rejeté",
  closed: "Clôturé",
};

export const DISPUTE_FLOW: Record<DisputeStatus, readonly DisputeStatus[]> = {
  open: [DISPUTE_STATUS.INVESTIGATING, DISPUTE_STATUS.AWAITING_INFO, DISPUTE_STATUS.REJECTED],
  investigating: [DISPUTE_STATUS.AWAITING_INFO, DISPUTE_STATUS.RESOLVED, DISPUTE_STATUS.REJECTED],
  awaiting_info: [DISPUTE_STATUS.INVESTIGATING, DISPUTE_STATUS.RESOLVED, DISPUTE_STATUS.REJECTED],
  resolved: [DISPUTE_STATUS.CLOSED],
  rejected: [DISPUTE_STATUS.CLOSED],
  closed: [],
};

export function canTransitionDispute(from: DisputeStatus, to: DisputeStatus): boolean {
  return DISPUTE_FLOW[from]?.includes(to) ?? false;
}

export function isDisputeStatus(value: unknown): value is DisputeStatus {
  return typeof value === "string" && value in DISPUTE_FLOW;
}

/**
 * Une résolution n'est enregistrée qu'avec une décision écrite. La fonction est
 * volontairement stricte : le support ne peut pas « résoudre » en silence.
 */
export function validateResolution(raw: {
  status?: unknown;
  resolution?: unknown;
}): { ok: boolean; errors: string[]; status?: DisputeStatus; resolution?: string } {
  const errors: string[] = [];

  const status = raw.status;
  if (!isDisputeStatus(status)) {
    errors.push("Statut de litige inconnu.");
    return { ok: false, errors };
  }

  const resolution = typeof raw.resolution === "string" ? raw.resolution.trim() : "";

  const needsReason =
    status === DISPUTE_STATUS.RESOLVED || status === DISPUTE_STATUS.REJECTED;
  if (needsReason && resolution.length < 10) {
    errors.push("Une décision écrite est obligatoire (10 caractères minimum).");
  }
  if (resolution.length > 2000) {
    errors.push("La décision est trop longue (2000 caractères maximum).");
  }

  return { ok: true, errors, status, resolution };
}

export interface DisputeValidation {
  ok: boolean;
  errors: string[];
  subject?: string;
  category?: string;
  body?: string;
}

/** Ouverture d'un litige : contenu minimal et borné (§34). */
export function validateDisputeInput(raw: {
  subject?: unknown;
  category?: unknown;
  body?: unknown;
}): DisputeValidation {
  const errors: string[] = [];

  const subject = typeof raw.subject === "string" ? raw.subject.trim() : "";
  if (subject.length < 5) errors.push("Décrivez le litige en quelques mots (5 caractères minimum).");
  if (subject.length > 200) errors.push("Le sujet est trop long (200 caractères maximum).");

  const category =
    typeof raw.category === "string" && raw.category.length > 0 ? raw.category : "other";
  if (!(category in DISPUTE_CATEGORIES)) errors.push("Catégorie de litige inconnue.");

  const body = typeof raw.body === "string" ? raw.body.trim() : "";
  if (body.length > 2000) errors.push("Le message est trop long (2000 caractères maximum).");

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, errors: [], subject, category, body };
}

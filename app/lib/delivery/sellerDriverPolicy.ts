/**
 * IBXpress – Livraison : règles des livreurs propres au vendeur (§22).
 *
 * Module PUR. Rappel du cadre :
 *  - un livreur de vendeur n'est PAS un livreur IBXpress : il n'a ni compte,
 *    ni niveau, ni score IBXpress, et ne peut recevoir aucune mission IBXpress ;
 *  - il ne peut être rattaché qu'à une mission du même vendeur et en mode
 *    `seller_driver` (vérifié aussi en base par un trigger) ;
 *  - le vendeur reste responsable de sa rémunération.
 */

export const SELLER_DRIVER_STATUS = {
  ACTIVE: "active",
  SUSPENDED: "suspended",
  REMOVED: "removed",
} as const;

export type SellerDriverStatus =
  (typeof SELLER_DRIVER_STATUS)[keyof typeof SELLER_DRIVER_STATUS];

export const SELLER_DRIVER_STATUS_LABELS: Record<SellerDriverStatus, string> = {
  active: "Actif",
  suspended: "Suspendu",
  removed: "Retiré",
};

export function isSellerDriverStatus(value: unknown): value is SellerDriverStatus {
  return (
    typeof value === "string" &&
    (Object.values(SELLER_DRIVER_STATUS) as readonly string[]).includes(value)
  );
}

export interface SellerDriverInput {
  fullName: string;
  phone: string;
  internalRef: string | null;
  notes: string | null;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  value?: SellerDriverInput;
}

/** Téléphone plausible (Togo et voisins : chiffres, +, espaces, tirets). */
export function normalizePhone(raw: string): string {
  return raw.replace(/[^\d+]/g, "").trim();
}

export function isPlausiblePhone(raw: string): boolean {
  const normalized = normalizePhone(raw);
  const digits = normalized.replace(/\+/g, "");
  return digits.length >= 8 && digits.length <= 15;
}

/**
 * Validation d'un livreur d'équipe saisi par le vendeur.
 * Aucune donnée superflue n'est exigée (§34 : minimisation).
 */
export function validateSellerDriverInput(raw: {
  fullName?: unknown;
  phone?: unknown;
  internalRef?: unknown;
  notes?: unknown;
}): ValidationResult {
  const errors: string[] = [];

  const fullName = typeof raw.fullName === "string" ? raw.fullName.trim() : "";
  if (fullName.length < 2) errors.push("Le nom du livreur est obligatoire.");
  if (fullName.length > 120) errors.push("Le nom est trop long (120 caractères maximum).");

  const phoneRaw = typeof raw.phone === "string" ? raw.phone.trim() : "";
  if (!isPlausiblePhone(phoneRaw)) {
    errors.push("Numéro de téléphone invalide (8 à 15 chiffres).");
  }

  const internalRefRaw = typeof raw.internalRef === "string" ? raw.internalRef.trim() : "";
  if (internalRefRaw.length > 40) errors.push("L'identifiant interne est trop long (40 max).");

  const notesRaw = typeof raw.notes === "string" ? raw.notes.trim() : "";
  if (notesRaw.length > 500) errors.push("Les notes sont trop longues (500 max).");

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    errors: [],
    value: {
      fullName,
      phone: normalizePhone(phoneRaw),
      internalRef: internalRefRaw.length > 0 ? internalRefRaw : null,
      notes: notesRaw.length > 0 ? notesRaw : null,
    },
  };
}

export interface AssignmentDecision {
  allowed: boolean;
  reason?: string;
}

/**
 * Un livreur d'équipe peut-il se voir confier cette mission ?
 * Le vendeur est toujours l'auteur de l'assignation (jamais le livreur).
 */
export function canAssignSellerDriver(params: {
  missionMode: string;
  missionStatus: string;
  missionSellerId: string;
  sellerId: string;
  driverStatus: SellerDriverStatus;
  /** Une expédition déjà remise n'est jamais réassignée. */
  alreadyDelivered: boolean;
}): AssignmentDecision {
  if (params.missionSellerId !== params.sellerId) {
    return { allowed: false, reason: "Cette expédition appartient à un autre vendeur." };
  }
  if (params.missionMode !== "seller_driver") {
    return {
      allowed: false,
      reason: "Cette expédition n'utilise pas le mode « livraison par mon équipe ».",
    };
  }
  if (params.alreadyDelivered) {
    return { allowed: false, reason: "Cette expédition est déjà livrée." };
  }
  if (params.driverStatus !== SELLER_DRIVER_STATUS.ACTIVE) {
    return { allowed: false, reason: "Ce livreur n'est pas actif dans votre équipe." };
  }
  if (!["created", "waiting_for_driver", "driver_assigned"].includes(params.missionStatus)) {
    return {
      allowed: false,
      reason: "Le livreur ne peut plus être changé à ce stade de la livraison.",
    };
  }
  return { allowed: true };
}

/**
 * Étapes de livraison que le VENDEUR peut exécuter pour le compte de son
 * équipe (§22 : IBXpress ne peut pas agir à la place du vendeur).
 */
export const SELLER_OPERATOR_ACTIONS: Record<string, { to: string; from: string[] }> = {
  accept: { to: "driver_accepted", from: ["driver_assigned"] },
  en_route: { to: "driver_en_route_to_pickup", from: ["driver_accepted"] },
  arrived_pickup: {
    to: "driver_arrived_pickup",
    from: ["driver_en_route_to_pickup", "driver_accepted"],
  },
  in_transit: { to: "in_transit", from: ["picked_up"] },
  arrived_delivery: {
    to: "driver_arrived_delivery",
    from: ["in_transit", "picked_up"],
  },
};

export function describeOperatorAction(action: string): string {
  const entry = SELLER_OPERATOR_ACTIONS[action];
  if (!entry) return action;
  switch (action) {
    case "accept":
      return "Mission acceptée par mon équipe";
    case "en_route":
      return "Mon livreur est en route";
    case "arrived_pickup":
      return "Mon livreur est arrivé au point de collecte";
    case "in_transit":
      return "Colis en transit";
    case "arrived_delivery":
      return "Mon livreur est arrivé chez le client";
    default:
      return action;
  }
}

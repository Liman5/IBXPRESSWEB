/**
 * IBXpress – Livraison : règles des points relais (§32).
 *
 * Module PUR : validation des points, disponibilité, rattachement.
 * Le retrait s'appuie sur le CODE DE LIVRAISON de l'acheteur (§18) : aucun
 * second système de code n'est créé.
 */

export const PICKUP_POINT_STATUS = {
  ACTIVE: "active",
  SUSPENDED: "suspended",
  CLOSED: "closed",
} as const;

export type PickupPointStatus =
  (typeof PICKUP_POINT_STATUS)[keyof typeof PICKUP_POINT_STATUS];

export const PICKUP_POINT_STATUS_LABELS: Record<PickupPointStatus, string> = {
  active: "Ouvert",
  suspended: "Suspendu",
  closed: "Fermé",
};

export function isPickupPointStatus(value: unknown): value is PickupPointStatus {
  return (
    typeof value === "string" &&
    (Object.values(PICKUP_POINT_STATUS) as readonly string[]).includes(value)
  );
}

export interface PickupPointInput {
  code: string;
  name: string;
  address: string;
  city: string | null;
  countryCode: string;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  capacity: number | null;
  notes: string | null;
}

export interface PickupPointValidation {
  ok: boolean;
  errors: string[];
  value?: PickupPointInput;
}

/** Code technique du point relais : lisible, sans espace ni accent. */
export function normalizePickupPointCode(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

function optionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function validatePickupPointInput(raw: {
  code?: unknown;
  name?: unknown;
  address?: unknown;
  city?: unknown;
  countryCode?: unknown;
  lat?: unknown;
  lng?: unknown;
  phone?: unknown;
  capacity?: unknown;
  notes?: unknown;
}): PickupPointValidation {
  const errors: string[] = [];

  const code = normalizePickupPointCode(typeof raw.code === "string" ? raw.code : "");
  if (code.length < 3) errors.push("Code de point relais invalide (3 caractères minimum).");

  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (name.length < 3) errors.push("Le nom du point relais est obligatoire.");

  const address = typeof raw.address === "string" ? raw.address.trim() : "";
  if (address.length < 5) errors.push("L'adresse du point relais est obligatoire.");

  const lat = optionalNumber(raw.lat);
  const lng = optionalNumber(raw.lng);
  if (lat !== null && (lat < -90 || lat > 90)) errors.push("Latitude hors bornes.");
  if (lng !== null && (lng < -180 || lng > 180)) errors.push("Longitude hors bornes.");

  const capacity = optionalNumber(raw.capacity);
  if (capacity !== null && capacity < 0) errors.push("La capacité ne peut pas être négative.");

  const countryCode =
    typeof raw.countryCode === "string" && raw.countryCode.trim().length === 2
      ? raw.countryCode.trim().toUpperCase()
      : "TG";

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    errors: [],
    value: {
      code,
      name,
      address,
      city: typeof raw.city === "string" && raw.city.trim().length > 0 ? raw.city.trim() : null,
      countryCode,
      lat,
      lng,
      phone:
        typeof raw.phone === "string" && raw.phone.trim().length > 0 ? raw.phone.trim() : null,
      capacity,
      notes:
        typeof raw.notes === "string" && raw.notes.trim().length > 0
          ? raw.notes.trim().slice(0, 500)
          : null,
    },
  };
}

export interface RelayAssignmentDecision {
  allowed: boolean;
  reason?: string;
}

/** Un point relais ne peut être rattaché qu'à une expédition en mode relais. */
export function canAssignRelayPoint(params: {
  missionMode: string;
  missionStatus: string;
  pointStatus: PickupPointStatus;
  alreadyDelivered: boolean;
}): RelayAssignmentDecision {
  if (params.missionMode !== "pickup_point") {
    return {
      allowed: false,
      reason: "Cette expédition n'est pas en mode « point relais ».",
    };
  }
  if (params.alreadyDelivered) {
    return { allowed: false, reason: "Cette expédition est déjà livrée." };
  }
  if (params.pointStatus !== PICKUP_POINT_STATUS.ACTIVE) {
    return { allowed: false, reason: "Ce point relais n'est pas ouvert." };
  }
  if (!["created", "waiting_for_driver", "driver_assigned"].includes(params.missionStatus)) {
    return {
      allowed: false,
      reason: "Le point relais ne peut plus être modifié à ce stade de la livraison.",
    };
  }
  return { allowed: true };
}

/** Message destiné à l'acheteur : où et comment récupérer son colis. */
export function describeRelayCollection(params: {
  pointName: string;
  address: string;
  city: string | null;
  openingHours: Record<string, unknown>;
}): string {
  const hours = Object.entries(params.openingHours ?? {})
    .map(([day, value]) => `${day} : ${String(value)}`)
    .join(" · ");

  return (
    `Retrait au point relais « ${params.pointName} » — ${params.address}` +
    (params.city ? `, ${params.city}` : "") +
    ". Présentez votre code de retrait (le code de livraison de votre commande)." +
    (hours.length > 0 ? ` Horaires : ${hours}.` : "")
  );
}

/**
 * IBXpress – Livraison : visibilité des missions pour le livreur (§12).
 *
 * REGLE (§12, §34) : avant d'accepter une mission, le livreur voit ce qui est
 * nécessaire pour décider (zone, distance estimée, poids, valeur déclarée,
 * niveau de risque, rémunération) mais PAS les informations personnelles des
 * parties (téléphone, instructions d'accès, coordonnées exactes).
 * Ces données ne sont révélées qu'après acceptation.
 *
 * Module PUR, couvert par tests/delivery/missionVisibility.test.ts.
 */

import type { DriverLevelDefinition, DeliveryOrder, DeliveryPlace } from "./types";

export const MISSION_RISK_LEVELS = {
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
} as const;

export type MissionRiskLevel = (typeof MISSION_RISK_LEVELS)[keyof typeof MISSION_RISK_LEVELS];

export const MISSION_RISK_LABELS: Record<MissionRiskLevel, string> = {
  low: "Risque faible",
  medium: "Risque modéré",
  high: "Risque élevé",
};

export interface MissionRiskAssessment {
  level: MissionRiskLevel;
  reasons: string[];
}

/**
 * Niveau de risque d'une mission (§12).
 * Évaluation volontairement simple, fondée sur la valeur déclarée, le poids,
 * la fragilité et le nombre d'articles — aucun modèle prédictif n'est simulé.
 */
export function assessMissionRisk(
  mission: Pick<DeliveryOrder, "parcel" | "pricing">,
  level: DriverLevelDefinition | null,
): MissionRiskAssessment {
  const reasons: string[] = [];
  let score = 0;

  const maxValue = level?.maxParcelValue ?? 0;
  if (maxValue > 0) {
    const ratio = mission.parcel.value / maxValue;
    if (ratio > 0.8) {
      reasons.push("Valeur déclarée proche de votre plafond");
      score += 2;
    } else if (ratio > 0.5) {
      reasons.push("Valeur déclarée élevée");
      score += 1;
    }
  } else if (mission.parcel.value > 0) {
    score += 1;
  }

  const maxWeight = level?.maxWeightKg ?? null;
  if (maxWeight !== null && mission.parcel.weightKg !== null) {
    const ratio = mission.parcel.weightKg / maxWeight;
    if (ratio > 0.8) {
      reasons.push("Poids proche de votre limite");
      score += 2;
    } else if (ratio > 0.5) {
      score += 1;
    }
  }

  if (mission.parcel.isFragile) {
    reasons.push("Colis fragile");
    score += 1;
  }

  if (score >= 3) return { level: MISSION_RISK_LEVELS.HIGH, reasons };
  if (score >= 1) return { level: MISSION_RISK_LEVELS.MEDIUM, reasons };
  return { level: MISSION_RISK_LEVELS.LOW, reasons };
}

/** Coordonnées GPS arrondies : jamais de position exacte sans nécessité (§34). */
function coarseCoordinate(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100; // ~1,1 km
}

/**
 * Zone approximative : on conserve la VILLE et une position arrondie (~1,1 km),
 * jamais l'adresse exacte, ni un contact, ni une instruction d'accès.
 *
 * L'adresse exacte n'est révélée qu'APRÈS l'acceptation, au livreur attribué :
 * c'est ce qui permet de décider (zone + distance estimée) sans exposer le
 * domicile du client dans le pool, visible de tous les livreurs éligibles.
 */
function maskPlace(place: DeliveryPlace): DeliveryPlace {
  return {
    address: "",
    city: place.city,
    countryCode: place.countryCode,
    lat: coarseCoordinate(place.lat),
    lng: coarseCoordinate(place.lng),
    contactName: null,
    contactPhone: null,
    instructions: null,
  };
}

/**
 * Vue d'une mission pour un livreur.
 * `accepted: false` = mission proposée (données sensibles masquées).
 * `accepted: true`  = mission acceptée (le livreur a besoin des détails).
 */
export function maskMissionForDriver(
  mission: DeliveryOrder,
  options: { accepted: boolean },
): DeliveryOrder {
  if (options.accepted) return mission;

  return {
    ...mission,
    pickup: maskPlace(mission.pickup),
    dropoff: maskPlace(mission.dropoff),
    parcel: {
      ...mission.parcel,
      description: null,
    },
  };
}

/** Une mission est-elle encore ouverte à l'acceptation ? */
export function isMissionOpenForAcceptance(mission: DeliveryOrder): boolean {
  return mission.status === "waiting_for_driver" && mission.driverId === null;
}

/** Une mission est-elle en cours pour ce livreur ? */
export function isMissionActiveForDriver(mission: DeliveryOrder, driverId: string): boolean {
  if (mission.driverId !== driverId) return false;
  return ![
    "delivered",
    "cancelled",
    "returned_to_seller",
    "failed",
  ].includes(mission.status);
}

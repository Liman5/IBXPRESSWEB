/**
 * IBXpress – Livraison : éligibilité et classement des livreurs (§11).
 *
 * Ce module est PUR : il ne lit ni la base ni le réseau. Il est utilisé par
 * l'attribution des missions (Phase 4) et couvert par
 * tests/delivery/eligibility.test.ts.
 *
 * Aucune donnée n'est acceptée telle quelle depuis le frontend : l'appelant
 * (API serveur) construit systématiquement le DriverSnapshot depuis la base.
 */

import { COVERAGE_LEVELS, DRIVER_STATUS } from "./constants";
import { MIN_LEVEL_FOR_FRAGILE } from "./driverLevels";
import type {
  DriverLevelDefinition,
  DriverSnapshot,
  MissionSnapshot,
} from "./types";

/** Motifs de refus, journalisés dans delivery_events (auditables). */
export const ELIGIBILITY_REASONS = {
  LEVEL_UNKNOWN: "driver_level_unknown",
  NOT_APPROVED: "driver_not_approved",
  SUSPENDED: "driver_suspended",
  UNAVAILABLE: "driver_unavailable",
  MAX_ACTIVE_REACHED: "max_active_deliveries_reached",
  PARCEL_VALUE_EXCEEDS_LEVEL: "parcel_value_exceeds_level",
  PARCEL_WEIGHT_EXCEEDS_LEVEL: "parcel_weight_exceeds_level",
  ZONE_NOT_ALLOWED: "zone_not_allowed",
  FRAGILE_NOT_ALLOWED: "fragile_not_allowed",
  VERIFICATION_INSUFFICIENT: "verification_insufficient",
  COUNTRY_NOT_SUPPORTED: "country_not_supported",
} as const;

export type EligibilityReason =
  (typeof ELIGIBILITY_REASONS)[keyof typeof ELIGIBILITY_REASONS];

/**
 * Libellés lisibles des motifs (§11) : source unique partagée par les
 * interfaces (web et mobile). Un motif affiché ne doit jamais être inventé
 * ailleurs dans l'application.
 */
export const ELIGIBILITY_REASON_LABELS: Record<EligibilityReason, string> = {
  driver_level_unknown: "Niveau de livreur inconnu",
  driver_not_approved: "Dossier livreur non approuvé",
  driver_suspended: "Compte livreur suspendu",
  driver_unavailable: "Vous êtes indisponible",
  max_active_deliveries_reached: "Nombre maximum de missions simultanées atteint",
  parcel_value_exceeds_level: "Valeur du colis supérieure à votre niveau",
  parcel_weight_exceeds_level: "Poids du colis supérieur à votre niveau",
  zone_not_allowed: "Zone de livraison non couverte par votre niveau",
  fragile_not_allowed: "Colis fragile non couvert par votre niveau",
  verification_insufficient: "Niveau de vérification insuffisant pour votre niveau",
  country_not_supported: "Pays de livraison différent du vôtre",
};

/** Résultat typé d'un contrôle d'éligibilité. */
export interface DriverEligibilityResult {
  eligible: boolean;
  /** Motifs de refus (traçables en base dans delivery_events). */
  reasons: EligibilityReason[];
}

/**
 * Vérifie qu'un livreur peut prendre une mission.
 * Tous les motifs de refus sont renvoyés (pas d'arrêt au premier échec) afin
 * d'être tracés intégralement dans le journal d'événements.
 */
export function checkDriverEligibility(
  driver: DriverSnapshot,
  level: DriverLevelDefinition | null,
  mission: MissionSnapshot,
): DriverEligibilityResult {
  const reasons: EligibilityReason[] = [];

  if (!level) {
    return { eligible: false, reasons: [ELIGIBILITY_REASONS.LEVEL_UNKNOWN] };
  }

  // 1. Vérification / approbation (§8 et §38 : non approuvé → aucune mission).
  if (driver.status === DRIVER_STATUS.SUSPENDED) {
    reasons.push(ELIGIBILITY_REASONS.SUSPENDED);
  } else if (driver.status !== DRIVER_STATUS.APPROVED) {
    reasons.push(ELIGIBILITY_REASONS.NOT_APPROVED);
  }

  if (driver.verificationLevel < level.requiredVerificationLevel) {
    reasons.push(ELIGIBILITY_REASONS.VERIFICATION_INSUFFICIENT);
  }

  // 2. Disponibilité et capacité (§9 : maxActiveDeliveries).
  if (!driver.isAvailable) reasons.push(ELIGIBILITY_REASONS.UNAVAILABLE);
  if (driver.activeDeliveries >= level.maxActiveDeliveries) {
    reasons.push(ELIGIBILITY_REASONS.MAX_ACTIVE_REACHED);
  }

  // 3. Capacité de valeur déclarée (§9 : maxParcelValue).
  if (mission.parcelValue > level.maxParcelValue) {
    reasons.push(ELIGIBILITY_REASONS.PARCEL_VALUE_EXCEEDS_LEVEL);
  }

  // 4. Capacité de poids (§9) — contrôlée uniquement si connue.
  if (
    level.maxWeightKg !== null &&
    mission.weightKg != null &&
    mission.weightKg > level.maxWeightKg
  ) {
    reasons.push(ELIGIBILITY_REASONS.PARCEL_WEIGHT_EXCEEDS_LEVEL);
  }

  // 5. Zone autorisée (§11 : "autorisés pour la zone").
  const allowedZones = driver.zones ?? level.allowedZones;
  if (allowedZones !== null && allowedZones.length > 0) {
    const zoneCode = mission.zoneCode ?? null;
    if (zoneCode === null) {
      // Zone inconnue : on refuse plutôt que de supposer (sécurité).
      if (mission.coverageLevel !== COVERAGE_LEVELS.INTERNATIONAL) {
        reasons.push(ELIGIBILITY_REASONS.ZONE_NOT_ALLOWED);
      }
    } else if (!allowedZones.includes(zoneCode)) {
      reasons.push(ELIGIBILITY_REASONS.ZONE_NOT_ALLOWED);
    }
  }

  // 6. Type de produit : colis fragile réservé aux niveaux habilités (§9).
  if (mission.requiresFragileHandling) {
    if (!level.canHandleFragile || driver.level < MIN_LEVEL_FOR_FRAGILE) {
      reasons.push(ELIGIBILITY_REASONS.FRAGILE_NOT_ALLOWED);
    }
  }

  // 7. Pays : une mission n'est proposée que dans le pays du livreur.
  if (
    mission.countryCode.length > 0 &&
    driver.countryCode.length > 0 &&
    mission.countryCode !== driver.countryCode
  ) {
    reasons.push(ELIGIBILITY_REASONS.COUNTRY_NOT_SUPPORTED);
  }

  return { eligible: reasons.length === 0, reasons };
}

/* ───────────────────────────── Classement (§11) ──────────────────────────── */

export interface DriverCandidate {
  driver: DriverSnapshot;
  level: DriverLevelDefinition | null;
  /** Distance jusqu'au point de collecte (Phase 8) ; null si inconnue. */
  distanceKm?: number | null;
  /** Score de performance (driver_scores.score, §10). */
  performanceScore?: number | null;
  /**
   * Proximité approximative quand la distance réelle n'est pas encore connue
   * (Phase 8) : 0 = même ville, 1 = même zone, 2 = autre, null = indéterminé.
   */
  proximityRank?: number | null;
}

/**
 * Proximité approximative d'un livreur par rapport au point de collecte.
 * En attendant le MapsProvider (Phase 8), c'est le seul indicateur de
 * « suffisamment proche » (§11) disponible sans géolocalisation.
 */
export function computeProximityRank(input: {
  driverCity?: string | null;
  driverZone?: string | null;
  pickupCity?: string | null;
  missionZone?: string | null;
}): number | null {
  const normalize = (value?: string | null): string =>
    typeof value === "string" ? value.trim().toLowerCase() : "";

  const driverCity = normalize(input.driverCity);
  const pickupCity = normalize(input.pickupCity);
  const driverZone = normalize(input.driverZone);
  const missionZone = normalize(input.missionZone);

  if (driverCity.length > 0 && pickupCity.length > 0 && driverCity === pickupCity) return 0;
  if (driverZone.length > 0 && missionZone.length > 0 && driverZone === missionZone) return 1;
  if (driverCity.length > 0 || driverZone.length > 0) return 2;
  return null;
}

export interface RankedDriverCandidate {
  driverId: string;
  eligible: boolean;
  reasons: EligibilityReason[];
  distanceKm: number | null;
  performanceScore: number | null;
  remainingCapacity: number;
  /** Proximité approximative utilisée quand la distance est inconnue. */
  proximityRank: number | null;
}

/**
 * Classe les candidats dans l'ordre exigé par §11 :
 *  1. éligibilité
 *  2. distance
 *  3. capacité restante
 *  4. performance
 *  5. disponibilité
 * Un tri stable par identifiant évite les résultats non déterministes.
 */
export function rankDriverCandidates(
  candidates: DriverCandidate[],
  mission: MissionSnapshot,
): RankedDriverCandidate[] {
  const ranked: RankedDriverCandidate[] = candidates.map((candidate) => {
    const remainingCapacity = candidate.level
      ? Math.max(0, candidate.level.maxActiveDeliveries - candidate.driver.activeDeliveries)
      : 0;

    // L'éligibilité dépend de la mission réelle (zone, valeur, poids, fragile).
    const eligibility = checkDriverEligibility(candidate.driver, candidate.level, mission);

    return {
      driverId: candidate.driver.id,
      eligible: eligibility.eligible,
      reasons: eligibility.reasons,
      distanceKm: candidate.distanceKm ?? null,
      performanceScore: candidate.performanceScore ?? null,
      remainingCapacity,
      proximityRank: candidate.proximityRank ?? null,
    };
  });

  return ranked.sort(compareRankedCandidates);
}

function compareRankedCandidates(a: RankedDriverCandidate, b: RankedDriverCandidate): number {
  if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;

  // 1. Distance réelle si elle est connue (Phase 8).
  const distanceA = a.distanceKm ?? Number.POSITIVE_INFINITY;
  const distanceB = b.distanceKm ?? Number.POSITIVE_INFINITY;
  if (distanceA !== distanceB) return distanceA - distanceB;

  // 2. Sinon, proximité approximative (ville, puis zone).
  const proximityA = a.proximityRank ?? Number.POSITIVE_INFINITY;
  const proximityB = b.proximityRank ?? Number.POSITIVE_INFINITY;
  if (proximityA !== proximityB) return proximityA - proximityB;

  // 3. Capacité restante, puis performance, puis ordre stable.
  if (a.remainingCapacity !== b.remainingCapacity) return b.remainingCapacity - a.remainingCapacity;

  const performanceA = a.performanceScore ?? 0;
  const performanceB = b.performanceScore ?? 0;
  if (performanceA !== performanceB) return performanceB - performanceA;

  return a.driverId.localeCompare(b.driverId);
}

/**
 * Filtre une liste de candidats pour une mission donnée.
 * Utilisé par l'attribution (Phase 4) : le serveur ne propose JAMAIS une
 * mission à un livreur non éligible (§38).
 */
export function selectEligibleDrivers(
  candidates: DriverCandidate[],
  mission: MissionSnapshot,
): Array<{ driverId: string; reasons: EligibilityReason[] }> {
  return candidates
    .map((candidate) => ({
      driverId: candidate.driver.id,
      result: checkDriverEligibility(candidate.driver, candidate.level, mission),
    }))
    .filter((entry) => entry.result.eligible)
    .map((entry) => ({ driverId: entry.driverId, reasons: entry.result.reasons }));
}

/**
 * §38 – Éligibilité des livreurs : un livreur non approuvé, suspendu ou
 * incapable de transporter le colis ne reçoit jamais la mission.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  ELIGIBILITY_REASON_LABELS,
  ELIGIBILITY_REASONS,
  checkDriverEligibility,
  rankDriverCandidates,
  selectEligibleDrivers,
} from "../../app/lib/delivery/eligibility";
import { getDriverLevelDefinition } from "../../app/lib/delivery/driverLevels";
import type { DriverSnapshot, MissionSnapshot } from "../../app/lib/delivery/types";

function driver(overrides: Partial<DriverSnapshot> = {}): DriverSnapshot {
  return {
    id: "driver-1",
    userId: "user-1",
    status: "approved",
    level: 1,
    verificationLevel: 0,
    isAvailable: true,
    activeDeliveries: 0,
    countryCode: "TG",
    zones: null,
    ...overrides,
  };
}

function mission(overrides: Partial<MissionSnapshot> = {}): MissionSnapshot {
  return {
    id: "mission-1",
    countryCode: "TG",
    zoneCode: "TG-MARITIME",
    coverageLevel: "local",
    parcelValue: 10_000,
    weightKg: 5,
    ...overrides,
  };
}

const LEVEL_1 = getDriverLevelDefinition(1);
const LEVEL_2 = getDriverLevelDefinition(2);
const LEVEL_3 = getDriverLevelDefinition(3);
const LEVEL_4 = getDriverLevelDefinition(4);

test("un livreur approuvé, disponible et dans la bonne zone est éligible", () => {
  const result = checkDriverEligibility(driver(), LEVEL_1, mission());
  assert.deepEqual(result.reasons, []);
  assert.equal(result.eligible, true);
});

test("un livreur non approuvé ne peut pas accepter une mission", () => {
  const result = checkDriverEligibility(driver({ status: "pending" }), LEVEL_1, mission());
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes(ELIGIBILITY_REASONS.NOT_APPROVED));
});

test("un livreur suspendu ne peut pas accepter une mission", () => {
  const result = checkDriverEligibility(driver({ status: "suspended" }), LEVEL_1, mission());
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes(ELIGIBILITY_REASONS.SUSPENDED));
});

test("un livreur incapable de transporter un colis trop cher ne reçoit pas la mission", () => {
  const expensive = mission({ parcelValue: 300_000 }); // niveau 1 : 50 000 max
  const result = checkDriverEligibility(driver(), LEVEL_1, expensive);
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes(ELIGIBILITY_REASONS.PARCEL_VALUE_EXCEEDS_LEVEL));
  assert.equal(selectEligibleDrivers([{ driver: driver(), level: LEVEL_1 }], expensive).length, 0);
});

test("un colis trop lourd est refusé", () => {
  const result = checkDriverEligibility(driver(), LEVEL_1, mission({ weightKg: 25 }));
  assert.ok(result.reasons.includes(ELIGIBILITY_REASONS.PARCEL_WEIGHT_EXCEEDS_LEVEL));
});

test("un livreur indisponible ou déjà au maximum de missions est refusé", () => {
  const unavailable = checkDriverEligibility(driver({ isAvailable: false }), LEVEL_1, mission());
  assert.ok(unavailable.reasons.includes(ELIGIBILITY_REASONS.UNAVAILABLE));

  const busy = checkDriverEligibility(driver({ activeDeliveries: 1 }), LEVEL_1, mission());
  assert.ok(busy.reasons.includes(ELIGIBILITY_REASONS.MAX_ACTIVE_REACHED));
});

test("un livreur n'est pas proposé hors de sa zone", () => {
  const result = checkDriverEligibility(driver(), LEVEL_1, mission({ zoneCode: "TG-KARA" }));
  assert.ok(result.reasons.includes(ELIGIBILITY_REASONS.ZONE_NOT_ALLOWED));
});

test("une zone indéterminée est refusée par prudence", () => {
  const result = checkDriverEligibility(driver(), LEVEL_2, mission({ zoneCode: null }));
  assert.ok(result.reasons.includes(ELIGIBILITY_REASONS.ZONE_NOT_ALLOWED));
});

test("un niveau élevé travaille sur toutes les zones", () => {
  const result = checkDriverEligibility(
    driver({ level: 4, verificationLevel: 3 }),
    LEVEL_4,
    mission({ zoneCode: "TG-SAVANES" }),
  );
  assert.equal(result.eligible, true);
});

test("le transport de produits fragiles est réservé aux niveaux habilités", () => {
  const refuse = checkDriverEligibility(
    driver(),
    LEVEL_1,
    mission({ requiresFragileHandling: true }),
  );
  assert.ok(refuse.reasons.includes(ELIGIBILITY_REASONS.FRAGILE_NOT_ALLOWED));

  const accepte = checkDriverEligibility(
    driver({ level: 3, verificationLevel: 2 }),
    LEVEL_3,
    mission({ requiresFragileHandling: true }),
  );
  assert.equal(accepte.eligible, true);
});

test("un livreur insuffisamment vérifié est refusé", () => {
  const result = checkDriverEligibility(
    driver({ level: 2, verificationLevel: 0 }),
    LEVEL_2,
    mission(),
  );
  assert.ok(result.reasons.includes(ELIGIBILITY_REASONS.VERIFICATION_INSUFFICIENT));
});

test("un livreur d'un autre pays est refusé", () => {
  const result = checkDriverEligibility(driver({ countryCode: "BJ" }), LEVEL_1, mission());
  assert.ok(result.reasons.includes(ELIGIBILITY_REASONS.COUNTRY_NOT_SUPPORTED));
});

test("un niveau inconnu bloque la mission", () => {
  const result = checkDriverEligibility(driver(), null, mission());
  assert.equal(result.eligible, false);
  assert.deepEqual(result.reasons, [ELIGIBILITY_REASONS.LEVEL_UNKNOWN]);
});

test("le classement applique l'ordre §11 (éligibilité, distance, capacité, performance)", () => {
  const ineligible = {
    driver: driver({ id: "z-ineligible", status: "pending" }),
    level: LEVEL_1,
    distanceKm: 1,
  };
  const far = {
    driver: driver({ id: "far", level: 4, verificationLevel: 3 }),
    level: LEVEL_4,
    distanceKm: 9,
  };
  const near = {
    driver: driver({ id: "near", level: 4, verificationLevel: 3 }),
    level: LEVEL_4,
    distanceKm: 2,
  };
  const busy = {
    driver: driver({ id: "busy", level: 4, verificationLevel: 3, activeDeliveries: 3 }),
    level: LEVEL_4,
    distanceKm: 2,
  };

  const ranked = rankDriverCandidates([ineligible, far, busy, near], mission());
  assert.equal(ranked[ranked.length - 1].driverId, "z-ineligible");
  // Distance égale : la capacité restante la plus grande passe devant.
  assert.equal(ranked[0].driverId, "near");
  assert.equal(ranked[1].driverId, "busy");
  assert.equal(ranked[2].driverId, "far");
});

test("la performance départage les candidats équivalents", () => {
  const slow = {
    driver: driver({ id: "aaa", level: 4, verificationLevel: 3 }),
    level: LEVEL_4,
    distanceKm: 3,
    performanceScore: 40,
  };
  const good = {
    driver: driver({ id: "bbb", level: 4, verificationLevel: 3 }),
    level: LEVEL_4,
    distanceKm: 3,
    performanceScore: 92,
  };
  const ranked = rankDriverCandidates([slow, good], mission());
  assert.equal(ranked[0].driverId, "bbb");
});

/**
 * L'espace livreur affiche les motifs d'exclusion tels quels : chaque motif
 * produit par le moteur d'éligibilité doit donc avoir un libellé, sinon
 * l'interface montrerait un code technique au livreur.
 */
test("chaque motif d'éligibilité possède un libellé affichable", () => {
  const reasons = Object.values(ELIGIBILITY_REASONS);
  assert.ok(reasons.length > 0);
  for (const reason of reasons) {
    const label = ELIGIBILITY_REASON_LABELS[reason];
    assert.equal(typeof label, "string");
    assert.ok(label.length > 0, `libellé manquant pour ${reason}`);
    assert.notEqual(label, reason);
  }
});


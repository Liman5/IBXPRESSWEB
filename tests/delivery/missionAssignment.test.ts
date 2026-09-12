/**
 * §11 – Classement des candidats : la proximité approximative sert de critère
 * quand la distance réelle n'est pas encore connue (MapsProvider en Phase 8).
 */

import test from "node:test";
import assert from "node:assert/strict";

import { getDriverLevelDefinition } from "../../app/lib/delivery/driverLevels";
import {
  computeProximityRank,
  rankDriverCandidates,
} from "../../app/lib/delivery/eligibility";
import type { DriverSnapshot, MissionSnapshot } from "../../app/lib/delivery/types";

function driver(overrides: Partial<DriverSnapshot> = {}): DriverSnapshot {
  return {
    id: "driver-1",
    userId: "user-1",
    status: "approved",
    level: 4,
    verificationLevel: 3,
    isAvailable: true,
    activeDeliveries: 0,
    countryCode: "TG",
    zones: null,
    ...overrides,
  };
}

const MISSION: MissionSnapshot = {
  id: "mission-1",
  countryCode: "TG",
  zoneCode: "TG-MARITIME",
  coverageLevel: "local",
  parcelValue: 10_000,
  weightKg: 2,
};

const LEVEL_4 = getDriverLevelDefinition(4);

test("la proximité est classée par ville puis par zone", () => {
  assert.equal(
    computeProximityRank({
      driverCity: "Lomé",
      pickupCity: "  lomé ",
      driverZone: null,
      missionZone: null,
    }),
    0,
  );
  assert.equal(
    computeProximityRank({
      driverCity: "Kara",
      pickupCity: "Lomé",
      driverZone: "TG-MARITIME",
      missionZone: "TG-MARITIME",
    }),
    1,
  );
  assert.equal(
    computeProximityRank({
      driverCity: "Kara",
      pickupCity: "Lomé",
      driverZone: null,
      missionZone: "TG-MARITIME",
    }),
    2,
  );
  assert.equal(
    computeProximityRank({ driverCity: null, pickupCity: "Lomé", driverZone: null, missionZone: null }),
    null,
  );
});

test("à défaut de distance, le livreur le plus proche passe devant", () => {
  const near = { driver: driver({ id: "near" }), level: LEVEL_4, proximityRank: 0 };
  const far = { driver: driver({ id: "far" }), level: LEVEL_4, proximityRank: 2 };

  const ranked = rankDriverCandidates([far, near], MISSION);
  assert.equal(ranked[0].driverId, "near");
  assert.equal(ranked[1].driverId, "far");
});

test("la distance réelle reste prioritaire sur la proximité approximative", () => {
  const nearByCity = { driver: driver({ id: "near-city" }), level: LEVEL_4, proximityRank: 0 };
  const furtherButMeasured = {
    driver: driver({ id: "measured", activeDeliveries: 0 }),
    level: LEVEL_4,
    distanceKm: 3,
  };

  const ranked = rankDriverCandidates([nearByCity, furtherButMeasured], MISSION);
  assert.equal(ranked[0].driverId, "measured");
});

test("la proximité ne fait pas passer un livreur inéligible devant", () => {
  const ineligible = {
    driver: driver({ id: "suspended", status: "suspended" }),
    level: LEVEL_4,
    proximityRank: 0,
  };
  const eligible = { driver: driver({ id: "eligible" }), level: LEVEL_4, proximityRank: 2 };

  const ranked = rankDriverCandidates([ineligible, eligible], MISSION);
  assert.equal(ranked[0].driverId, "eligible");
  assert.equal(ranked[0].eligible, true);
  assert.equal(ranked[1].eligible, false);
});

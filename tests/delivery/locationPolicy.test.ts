/**
 * IBXpress – Livraison : tests de la politique de suivi de position (§15, §16, §34).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DELIVERY_CONFIG } from "../../app/lib/delivery/config";
import {
  MISSION_LOCATION_STATUS,
  coarsenCoordinate,
  describeTracking,
  isDriverLocationBlocked,
  isLocationFresh,
  isPastRetention,
  isTrackingLost,
  resolveMissionLocationStatus,
  retentionCutoff,
  secondsSince,
  toSharedLocation,
  validateLocationPoint,
} from "../../app/lib/delivery/locationPolicy";

const NOW = new Date("2026-03-01T12:00:00.000Z");

function ago(seconds: number): string {
  return new Date(NOW.getTime() - seconds * 1000).toISOString();
}

describe("validation d'un point de position", () => {
  it("accepte un point plausible", () => {
    const result = validateLocationPoint({ lat: 6.1319, lng: 1.2228, accuracy: 12.5 });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.point.lat, 6.1319);
    assert.equal(result.point.accuracyM, 12.5);
    assert.equal(result.point.speedMps, null);
  });

  it("accepte des coordonnées négatives (hémisphères sud/ouest)", () => {
    assert.equal(validateLocationPoint({ lat: -33.8688, lng: -70.6693 }).ok, true);
  });

  it("refuse des coordonnées hors bornes", () => {
    assert.equal(validateLocationPoint({ lat: 91, lng: 0 }).ok, false);
    assert.equal(validateLocationPoint({ lat: 0, lng: 181 }).ok, false);
  });

  it("refuse une latitude manquante ou non numérique", () => {
    assert.equal(validateLocationPoint({ lng: 1.2 }).ok, false);
    assert.equal(validateLocationPoint({ lat: "abc", lng: 1.2 }).ok, false);
  });

  it("refuse une précision GPS inutilisable", () => {
    const result = validateLocationPoint({
      lat: 6.1,
      lng: 1.2,
      accuracy: DELIVERY_CONFIG.location.maxAccuracyMeters + 1,
    });
    assert.equal(result.ok, false);
  });

  it("refuse une vitesse incohérente (anti-spoof basique)", () => {
    const result = validateLocationPoint({
      lat: 6.1,
      lng: 1.2,
      speed: DELIVERY_CONFIG.location.maxSpeedMps + 10,
    });
    assert.equal(result.ok, false);
  });

  it("refuse un cap hors bornes", () => {

describe("fraîcheur et statut du suivi", () => {
  it("considère une position récente comme fraîche", () => {
    assert.equal(isLocationFresh(ago(30), NOW, DELIVERY_CONFIG.location.stalenessSeconds), true);
  });

  it("considère une position ancienne comme périmée", () => {
    assert.equal(isLocationFresh(ago(DELIVERY_CONFIG.location.stalenessSeconds + 5), NOW), false);
  });

  it("sans aucun point, le statut est « unknown »", () => {
    assert.equal(
      resolveMissionLocationStatus({ lastAt: null, now: NOW }),
      MISSION_LOCATION_STATUS.UNKNOWN,
    );
  });

  it("un point récent donne « active »", () => {
    assert.equal(
      resolveMissionLocationStatus({ lastAt: ago(10), now: NOW }),
      MISSION_LOCATION_STATUS.ACTIVE,
    );
  });

  it("un point ancien donne « stale »", () => {
    assert.equal(
      resolveMissionLocationStatus({
        lastAt: ago(DELIVERY_CONFIG.location.stalenessSeconds + 60),
        now: NOW,
      }),
      MISSION_LOCATION_STATUS.STALE,
    );
  });

  it("une indisponibilité déclarée prime sur la fraîcheur", () => {
    assert.equal(
      resolveMissionLocationStatus({ lastAt: ago(5), unavailableAt: ago(1), now: NOW }),
      MISSION_LOCATION_STATUS.UNAVAILABLE,
    );
  });

  it("aucun point depuis le délai configuré = suivi perdu (§16)", () => {
    assert.equal(isTrackingLost({ lastAt: ago(60), now: NOW }), false);
    assert.equal(
      isTrackingLost({
        lastAt: ago(DELIVERY_CONFIG.location.unavailableAfterSeconds + 1),
        now: NOW,
      }),
      true,
    );
    assert.equal(isTrackingLost({ lastAt: null, now: NOW }), true);
  });

  it("secondsSince gère les horodatages absents ou invalides", () => {
    assert.equal(secondsSince(null, NOW), null);
    assert.equal(secondsSince("pas-une-date", NOW), null);
    assert.equal(secondsSince(ago(90), NOW), 90);
  });
});

describe("blocage du livreur (§16)", () => {
  it("un livreur bloqué ne peut pas accepter de nouvelle mission", () => {
    assert.equal(isDriverLocationBlocked({ locationUnavailableAt: ago(10) }), true);
  });

  it("un livreur débloqué ou inconnu n'est pas bloqué", () => {
    assert.equal(isDriverLocationBlocked({ locationUnavailableAt: null }), false);
    assert.equal(isDriverLocationBlocked(null), false);
    assert.equal(isDriverLocationBlocked(undefined), false);
  });
});

describe("partage de position (§5, §34)", () => {
  it("arrondit les coordonnées avant partage", () => {
    const shared = toSharedLocation({ lat: 6.1349876, lng: 1.2265432 });
    assert.equal(shared.coarsened, true);
    assert.notEqual(shared.lat, 6.1349876);
    assert.ok(Math.abs(shared.lat - 6.1349876) <= DELIVERY_CONFIG.location.sharedPrecisionDegrees);
    assert.ok(Math.abs(shared.lng - 1.2265432) <= DELIVERY_CONFIG.location.sharedPrecisionDegrees);
  });

  it("conserve le signe et évite les artefacts binaires", () => {
    assert.equal(coarsenCoordinate(-6.1349876, 0.005), -6.135);
    assert.equal(coarsenCoordinate(1.2265, 0.005), 1.225);
    assert.equal(coarsenCoordinate(0, 0.005), 0);
  });

  it("ne partage jamais la vitesse ni le cap", () => {
    const shared = toSharedLocation({ lat: 6.1, lng: 1.2, accuracyM: 15 });
    assert.equal("speedMps" in shared, false);
    assert.equal("headingDeg" in shared, false);
    assert.equal(shared.accuracyM, 15);
  });
});

describe("conservation limitée (§34)", () => {
  it("la date limite correspond à la durée configurée", () => {
    assert.equal(retentionCutoff(NOW, 30).toISOString(), "2026-01-30T12:00:00.000Z");
  });

  it("le minimum est d'un jour, même si la configuration est absurde", () => {
    assert.equal(retentionCutoff(NOW, 0).toISOString(), "2026-02-28T12:00:00.000Z");
  });

  it("détecte un point au-delà de la conservation", () => {
    assert.equal(isPastRetention(ago(60), NOW, 90), false);
    assert.equal(
      isPastRetention(new Date(NOW.getTime() - 91 * 86400000).toISOString(), NOW, 90),
      true,
    );
    assert.equal(isPastRetention(null, NOW), false);
  });
});

describe("message destiné à l'acheteur / au vendeur", () => {
  it("reste compréhensible sans révéler de coordonnées", () => {
    const label = describeTracking({
      status: MISSION_LOCATION_STATUS.ACTIVE,
      secondsSinceLast: 120,
    });
    assert.match(label, /min/);
    assert.equal(
      describeTracking({ status: MISSION_LOCATION_STATUS.UNAVAILABLE, secondsSinceLast: null }),
      "Suivi de position momentanément indisponible.",
    );
    assert.equal(
      describeTracking({ status: MISSION_LOCATION_STATUS.UNKNOWN, secondsSinceLast: null }),
      "Suivi de position non démarré.",
    );
  });
});

    assert.equal(validateLocationPoint({ lat: 6.1, lng: 1.2, heading: 400 }).ok, false);
  });
});

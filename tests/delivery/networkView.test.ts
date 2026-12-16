import test from "node:test";
import assert from "node:assert/strict";
import {
  countdown,
  distance,
  groupOf,
  metrics,
  stage,
  shouldReroute,
} from "../../app/lib/delivery/networkView";
import { DELIVERY_CONFIG } from "../../app/lib/delivery/config";

test("collecte : horloge serveur, expiration et verrouillage", () => {
  const t = {
    serverTime: "2026-01-01T09:00:00Z",
    expiresAt: "2026-01-01T09:30:00Z",
    issueCount: 1,
    attemptsRemaining: 5,
  };
  assert.equal(DELIVERY_CONFIG.codes.ttlMinutesByPurpose.pickup, 30);
  assert.equal(countdown(t, 0), "30:00");
  assert.equal(countdown(t, 90000), "28:30");
  assert.equal(countdown(t, 1800000), "Expiré ou verrouillé");
  assert.equal(countdown({ ...t, attemptsRemaining: 0 }, 0), "Expiré ou verrouillé");
});
test("données absentes et distance arrondie à zéro", () => {
  for (const km of [0, 0.02, NaN, null, undefined])
    assert.equal(distance(km, 1), "Distance indisponible");
  assert.equal(distance(3.4, 12), "3,4 km · 12 min");
  assert.ok(metrics(null).every(([, n]) => n == null));
});
test("tri des missions et parcours métier", () => {
  assert.equal(groupOf("waiting_for_driver", true), 1);
  assert.equal(groupOf("waiting_for_driver", false), 0);
  assert.equal(groupOf("picked_up"), 2);
  assert.equal(groupOf("cancelled"), 4);
  assert.equal(groupOf("delivered"), 3);
  assert.equal(groupOf("failed"), 5);
  assert.equal(stage("pickup_verification"), 2);
  assert.equal(stage("delivery_verification"), 5);
});
test("itinéraire conservé sur le tracé et recalculé après déviation", () => {
  const from = { lat: 6, lng: 1 },
    path = [from, { lat: 6.1, lng: 1 }];
  assert.equal(shouldReroute({ lat: 6.003, lng: 1 }, from, path, 60000), false);
  assert.equal(shouldReroute({ lat: 6.003, lng: 1.002 }, from, path, 60000), true);
  assert.equal(shouldReroute({ lat: 6.003, lng: 1.002 }, from, path, 10000), false);
});

/**
 * IBXpress – Livraison : tracé de repli « à vol d'oiseau ».
 *
 * Ces tests garantissent qu'un livreur voit TOUJOURS un tracé exploitable quand
 * l'itinéraire routier est indisponible — et que ce tracé est clairement
 * identifié comme une estimation, jamais comme un itinéraire réel.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildStraightLineRoute } from "../../app/lib/delivery/maps/fallbackRoute";

const LOME = { lat: 6.1725, lng: 1.2314 };
const CLIENT = { lat: 6.1319, lng: 1.2228 };

test("route · le repli relie le départ à l'arrivée", () => {
  const route = buildStraightLineRoute(LOME, CLIENT, "dropoff");
  assert.ok(route);
  assert.equal(route.leg, "dropoff");
  /* Départ + 7 points intermédiaires + arrivée = 9 points alignés. */
  assert.equal(route.points.length, 9);
  assert.deepEqual(route.points[0], LOME);
  assert.deepEqual(route.points[route.points.length - 1], CLIENT);
});

test("route · le repli est TOUJOURS marqué comme une estimation", () => {
  const route = buildStraightLineRoute(LOME, CLIENT, "pickup");
  assert.ok(route);
  assert.equal(route.approximate, true);
  assert.equal(route.provider, "estimate");
  /* Aucune durée inventée pour un vol d'oiseau. */
  assert.equal(route.durationMinutes, null);
});

test("route · la distance est celle du vol d'oiseau (positive et réaliste)", () => {
  const route = buildStraightLineRoute(LOME, CLIENT, "dropoff");
  assert.ok(route);
  assert.ok(route.distanceKm > 4 && route.distanceKm < 6, String(route.distanceKm));
});

test("route · les points intermédiaires restent alignés (aucune courbure inventée)", () => {
  const route = buildStraightLineRoute(LOME, CLIENT, "dropoff");
  assert.ok(route);

  const expectedRatio =
    (route.points[4].lat - LOME.lat) / (CLIENT.lat - LOME.lat);
  const actualRatio =
    (route.points[4].lng - LOME.lng) / (CLIENT.lng - LOME.lng);
  assert.ok(Math.abs(expectedRatio - actualRatio) < 1e-9);
});

test("route · aucune ligne dessinée si les coordonnées sont inutilisables", () => {
  assert.equal(buildStraightLineRoute(null, CLIENT, "dropoff"), null);
  assert.equal(buildStraightLineRoute(LOME, null, "dropoff"), null);
  /* Point (0, 0) = « pas de coordonnée » conventionnel. */
  assert.equal(buildStraightLineRoute({ lat: 0, lng: 0 }, CLIENT, "dropoff"), null);
  /* Départ = arrivée : une ligne n'aurait aucun sens. */
  assert.equal(buildStraightLineRoute(LOME, { ...LOME }, "dropoff"), null);
});

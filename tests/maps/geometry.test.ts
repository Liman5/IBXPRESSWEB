import test from "node:test";
import assert from "node:assert/strict";

import {
  decideRecompute,
  deviationFromPolylineMeters,
  geocodeCacheKey,
  haversineMeters,
  normalizeAddress,
  routeCacheKey,
  roundCoordinate,
} from "../../app/lib/maps/geometry";
import { validateQuery, validateRouteInput } from "../../app/lib/maps/validation";

/* ─────────────────────────── Clés de cache ─────────────────────────── */

test("arrondi : deux points très proches (même cellule) partagent la clé d'itinéraire", () => {
  const a = { lat: 6.131231, lng: 1.222562 };
  const b = { lat: 6.131234, lng: 1.222564 };
  const dest = { lat: 6.2, lng: 1.3 };

  const keyA = routeCacheKey(a, dest, "driving-car", 5);
  const keyB = routeCacheKey(b, dest, "driving-car", 5);

  assert.equal(keyA, keyB);
  assert.equal(roundCoordinate(6.131234, 5), 6.13123);
});

test("arrondi : deux points à cheval sur une frontière de cellule ont 2 clés", () => {
  /* Comportement assumé : l'arrondi ne fusionne pas deux cellules voisines.
     Conséquence = au pire un calcul d'itinéraire supplémentaire, jamais un
     tracé faux. Documenté ici pour éviter une fausse attente. */
  const a = { lat: 6.131234, lng: 1.2 }; // → 6.13123
  const b = { lat: 6.131237, lng: 1.2 }; // → 6.13124
  const dest = { lat: 6.2, lng: 1.3 };

  assert.notEqual(routeCacheKey(a, dest, "driving-car", 5), routeCacheKey(b, dest, "driving-car", 5));
});

test("clé d'itinéraire : un profil différent donne une clé différente", () => {
  const origin = { lat: 6.1, lng: 1.2 };
  const dest = { lat: 6.2, lng: 1.3 };
  assert.notEqual(routeCacheKey(origin, dest, "driving-car", 5), routeCacheKey(origin, dest, "cycling-regular", 5));
});

test("normalisation d'adresse : casse, espaces et ponctuation finale ignorés", () => {
  const a = geocodeCacheKey("  Boulevard   du 13 Janvier, Lomé  ");
  const b = geocodeCacheKey("boulevard du 13 janvier, lomé.");
  assert.equal(a, b);
  assert.equal(normalizeAddress("A\nB"), "a b");
});

test("normalisation d'adresse : recherche et autocomplétion ne partagent pas la clé", () => {
  assert.notEqual(geocodeCacheKey("lomé", "search"), geocodeCacheKey("lomé", "autocomplete"));
});

/* ─────────────────────── Écart au tracé / recalcul ─────────────────────── */

test("écart au tracé : un point sur la ligne vaut ~0 m", () => {
  const line = [
    { lat: 6.1, lng: 1.2 },
    { lat: 6.1, lng: 1.3 },
  ];
  const onLine = { lat: 6.1, lng: 1.25 };
  assert.ok(deviationFromPolylineMeters(onLine, line) < 5);
});

test("écart au tracé : un point éloigné dépasse le seuil de 150 m", () => {
  const line = [
    { lat: 6.1, lng: 1.2 },
    { lat: 6.1, lng: 1.3 },
  ];
  const off = { lat: 6.103, lng: 1.25 }; // ~330 m au nord
  assert.ok(deviationFromPolylineMeters(off, line) > 150);
});

test("haversine : ordre de grandeur correct à Lomé", () => {
  const d = haversineMeters({ lat: 6.1319, lng: 1.2228 }, { lat: 6.1725, lng: 1.2314 });
  assert.ok(d > 4000 && d < 5000, `distance inattendue : ${d}`);
});

test("recalcul : pas de tracé connu → on calcule", () => {
  const decision = decideRecompute({
    deviationMeters: 0,
    lastComputedAt: null,
    now: Date.now(),
    thresholdMeters: 150,
    minIntervalMs: 60_000,
  });
  assert.deepEqual(decision, { recompute: true, reason: "no_route" });
});

test("recalcul : écart important MAIS délai non écoulé → on ne recalcule pas", () => {
  const now = 1_700_000_000_000;
  const decision = decideRecompute({
    deviationMeters: 900,
    lastComputedAt: now - 10_000,
    now,
    thresholdMeters: 150,
    minIntervalMs: 60_000,
  });
  assert.deepEqual(decision, { recompute: false, reason: "too_soon" });
});

test("recalcul : délai écoulé et écart supérieur au seuil → recalcul", () => {
  const now = 1_700_000_000_000;
  const decision = decideRecompute({
    deviationMeters: 300,
    lastComputedAt: now - 120_000,
    now,
    thresholdMeters: 150,
    minIntervalMs: 60_000,
  });
  assert.deepEqual(decision, { recompute: true, reason: "deviation" });
});

test("recalcul : livreur sur son tracé → AUCUN appel (protection du quota)", () => {
  const now = 1_700_000_000_000;
  const decision = decideRecompute({
    deviationMeters: 40,
    lastComputedAt: now - 600_000,
    now,
    thresholdMeters: 150,
    minIntervalMs: 60_000,
  });
  assert.deepEqual(decision, { recompute: false, reason: "on_track" });
});

/* ─────────────────────────── Validation ─────────────────────────── */

test("validation d'itinéraire : point (0,0) et coordonnées hors bornes refusés", () => {
  assert.equal(validateRouteInput({ origin: { lat: 0, lng: 0 }, destination: { lat: 6.1, lng: 1.2 } }).ok, false);
  assert.equal(validateRouteInput({ origin: { lat: 95, lng: 1.2 }, destination: { lat: 6.1, lng: 1.2 } }).ok, false);
});

test("validation d'itinéraire : profil inconnu refusé, profil par défaut appliqué", () => {
  const bad = validateRouteInput({ origin: { lat: 6.1, lng: 1.2 }, destination: { lat: 6.2, lng: 1.3 }, profile: "rocket" });
  assert.equal(bad.ok, false);

  const ok = validateRouteInput({ origin: { lat: 6.1, lng: 1.2 }, destination: { lat: 6.2, lng: 1.3 } });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value.profile, "driving-car");
});

test("validation de requête : moins de 3 caractères refusé, texte long borné", () => {
  assert.equal(validateQuery("lo").ok, false);
  assert.equal(validateQuery("   ").ok, false);
  assert.equal(validateQuery("lomé").ok, true);
  assert.equal(validateQuery("a".repeat(200)).ok, false);
});

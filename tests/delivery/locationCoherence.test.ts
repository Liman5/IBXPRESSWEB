/**
 * Espace livreur – cohérence ville annoncée / position GPS.
 *
 * Cas réel en base : adresse à « Aného » avec des coordonnées de Lomé (40 km).
 * Le livreur doit être averti AVANT de partir, sans qu'aucune donnée ne soit
 * corrigée automatiquement.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { describeLocationIncoherence } from "../../app/lib/delivery/locationCoherence";

const LOME = { lat: 6.3238, lng: 1.2267 };
const ANEHO = { lat: 6.2289, lng: 1.5989 };

test("villes différentes mais points confondus → alerte", () => {
  const warning = describeLocationIncoherence({
    pickup: { city: "Lomé", lat: LOME.lat, lng: LOME.lng },
    dropoff: { city: "Aného", lat: LOME.lat + 0.00005, lng: LOME.lng },
  });

  assert.ok(warning);
  assert.match(warning, /Aného/);
  assert.match(warning, /vérifiez la destination/);
});

test("villes différentes et points réellement distants → aucune alerte", () => {
  const warning = describeLocationIncoherence({
    pickup: { city: "Lomé", ...LOME },
    dropoff: { city: "Aného", ...ANEHO },
  });

  assert.equal(warning, null);
});

test("même ville et points proches → aucune alerte", () => {
  const warning = describeLocationIncoherence({
    pickup: { city: "Lomé", ...LOME },
    dropoff: { city: "Lomé", lat: 6.35, lng: 1.25 },
  });

  assert.equal(warning, null);
});

test("même ville mais points très éloignés → alerte", () => {
  const warning = describeLocationIncoherence({
    pickup: { city: "Lomé", ...LOME },
    dropoff: { city: "Lomé", ...ANEHO },
  });

  assert.ok(warning);
  assert.match(warning, /km/);
});

test("accents, majuscules et ponctuation ne créent pas de fausse alerte", () => {
  const warning = describeLocationIncoherence({
    pickup: { city: "LOMÉ", ...LOME },
    dropoff: { city: "lome", lat: 6.35, lng: 1.25 },
  });

  assert.equal(warning, null);
});

test("coordonnées manquantes → aucune alerte (rien d'inventé)", () => {
  const warning = describeLocationIncoherence({
    pickup: { city: "Lomé", lat: null, lng: null },
    dropoff: { city: "Aného", ...ANEHO },
  });

  assert.equal(warning, null);
});

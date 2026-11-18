/**
 * Espace livreur – aperçu d'une mission NON acceptée.
 *
 * Vérifie la règle demandée : le trajet et les DISTANCES sont réels, mais les
 * coordonnées renvoyées sont arrondies et aucun contact/nom n'est transmis.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  buildDriverMissionPreview,
  coarsenPoint,
  formatDistance,
  haversineKm,
  PREVIEW_PRECISION_DEGREES,
} from "../../app/lib/delivery/driverPreview";

const PICKUP = {
  address: "Rue 12, Bè, Lomé",
  city: "Lomé",
  countryCode: "TG",
  lat: 6.1319,
  lng: 1.2228,
};

const DROPOFF = {
  address: "Avenue de la Paix, Aného",
  city: "Aného",
  countryCode: "TG",
  lat: 6.2289,
  lng: 1.5989,
};

test("distance à vol d'oiseau : 1° de latitude ≈ 111 km", () => {
  const km = haversineKm({ lat: 6, lng: 1 }, { lat: 7, lng: 1 });
  assert.ok(Math.abs(km - 111.19) < 0.2, `distance calculée : ${km}`);
});

test("arrondi : une coordonnée exacte ne sort jamais telle quelle", () => {
  const coarse = coarsenPoint({ lat: 6.1319, lng: 1.2228 }, PREVIEW_PRECISION_DEGREES);
  assert.notEqual(coarse.lat, 6.1319);
  assert.notEqual(coarse.lng, 1.2228);
  // l'écart reste faible (moins d'un kilomètre)
  assert.ok(Math.abs(coarse.lat - 6.1319) <= 0.0055);
  assert.ok(Math.abs(coarse.lng - 1.2228) <= 0.0055);
});

test("aperçu : trajet et distances réels, adresses et contacts absents", () => {
  const preview = buildDriverMissionPreview({
    pickup: PICKUP,
    dropoff: DROPOFF,
    driver: { lat: 6.13, lng: 1.21 },
    precisionDegrees: PREVIEW_PRECISION_DEGREES,
  });

  assert.ok(preview);
  assert.equal(preview.preview, true);
  assert.equal(preview.pickup.address, "");
  assert.equal(preview.dropoff.address, "");
  assert.equal(preview.pickup.approximate, true);
  assert.equal(preview.pickup.label, "Zone de Lomé");
  assert.equal(preview.dropoff.label, "Zone de Aného");

  // Distances calculées sur les positions EXACTES.
  const toPickup = preview.distances.driverToPickupKm;
  const toDropoff = preview.distances.driverToDropoffKm;
  const between = preview.distances.pickupToDropoffKm;

  assert.ok(toPickup !== null && toDropoff !== null && between !== null);
  assert.ok(toPickup < 3);
  assert.ok(between > 40);
  assert.ok(toDropoff > toPickup);

  // Aucun nom, aucun téléphone, aucun contenu commercial.
  const serialized = JSON.stringify(preview);
  assert.equal(serialized.includes("Rue 12"), false);
  assert.equal(serialized.includes("Avenue de la Paix"), false);
  assert.equal(serialized.includes("contact"), false);
});

test("aperçu : le lien Google Maps utilise les coordonnées ARRONDIES", () => {
  const preview = buildDriverMissionPreview({
    pickup: PICKUP,
    dropoff: DROPOFF,
    driver: { lat: 6.13, lng: 1.21 },
  });

  assert.ok(preview?.mapsUrl);
  assert.ok(preview.mapsUrl.startsWith("https://www.google.com/maps/dir/?api=1"));
  assert.equal(preview.mapsUrl.includes("6.131900"), false);
  assert.equal(preview.mapsUrl.includes("1.222800"), false);
});

test("aperçu : sans coordonnées de vendeur, aucun trajet n'est inventé", () => {
  const preview = buildDriverMissionPreview({
    pickup: { ...PICKUP, lat: null, lng: null },
    dropoff: DROPOFF,
    driver: null,
  });

  assert.equal(preview, null);
});

test("aperçu : sans position du livreur, seule la distance vendeur → client reste connue", () => {
  const preview = buildDriverMissionPreview({
    pickup: PICKUP,
    dropoff: DROPOFF,
    driver: null,
  });

  assert.ok(preview);
  assert.equal(preview.driver, null);
  assert.equal(preview.distances.driverToPickupKm, null);
  assert.equal(preview.distances.driverToDropoffKm, null);
  assert.ok(preview.distances.pickupToDropoffKm !== null);
});

test("affichage des distances : mètres puis kilomètres", () => {
  assert.equal(formatDistance(0.85), "850 m");
  assert.equal(formatDistance(3.24), "3,2 km");
  assert.equal(formatDistance(null), "distance inconnue");
});

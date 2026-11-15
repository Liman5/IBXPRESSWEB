import test from "node:test";
import assert from "node:assert/strict";

import {
  buildGoogleMapsDirectionsLink,
  buildGoogleMapsSearchLink,
  isValidPoint,
  mapLinkLabel,
  resolveMapLink,
} from "../../app/lib/maps/deepLink";
import { describeMapsConfig, getMapsConfig, resolveProviderId } from "../../app/lib/maps/config";

/* ─────────────────── Liens Google externes (aucune API) ─────────────────── */

test("lien itinéraire : destination seule → Google part de la position actuelle", () => {
  const url = buildGoogleMapsDirectionsLink({ lat: 6.1319, lng: 1.2228 });
  assert.ok(url);
  assert.ok(url!.startsWith("https://www.google.com/maps/dir/?api=1&"));
  assert.ok(url!.includes("destination=6.131900%2C1.222800"));
  assert.ok(url!.includes("travelmode=driving"));
  assert.ok(!url!.includes("origin="));
});

test("lien itinéraire : origine fournie → les deux points sont présents", () => {
  const url = buildGoogleMapsDirectionsLink({ lat: 6.2, lng: 1.3 }, { lat: 6.1, lng: 1.2 });
  assert.ok(url!.includes("origin=6.100000%2C1.200000"));
  assert.ok(url!.includes("destination=6.200000%2C1.300000"));
});

test("lien itinéraire : coordonnées invalides → aucun lien (jamais de lien faux)", () => {
  assert.equal(buildGoogleMapsDirectionsLink(null), null);
  assert.equal(buildGoogleMapsDirectionsLink({ lat: Number.NaN, lng: 1.2 }), null);
  assert.equal(buildGoogleMapsDirectionsLink({ lat: 0, lng: 0 }), null);
  assert.equal(buildGoogleMapsDirectionsLink({ lat: 200, lng: 1.2 }), null);
});

test("lien de situation : format « search » et nature statique annoncée", () => {
  const url = buildGoogleMapsSearchLink({ lat: 6.1319, lng: 1.2228 });
  assert.ok(url!.startsWith("https://www.google.com/maps/search/?api=1&query="));
  assert.ok(isValidPoint({ lat: 6.1319, lng: 1.2228 }));
});

test("règles métier : livreur en collecte → boutique, en livraison → client", () => {
  const shop = { lat: 6.1, lng: 1.2 };
  const customer = { lat: 6.2, lng: 1.3 };

  const pickup = resolveMapLink({ audience: "driver_pickup", shop, customer });
  assert.ok(pickup.url!.includes("destination=6.100000%2C1.200000"));
  assert.equal(pickup.kind, "directions");

  const delivery = resolveMapLink({ audience: "driver_delivery", shop, customer });
  assert.ok(delivery.url!.includes("destination=6.200000%2C1.300000"));
});

test("règles métier : le client qui situe son livreur reçoit un lien STATIQUE commenté", () => {
  const result = resolveMapLink({ audience: "customer_tracking", driver: { lat: 6.15, lng: 1.25 } });
  assert.equal(result.kind, "search");
  assert.equal(result.stale, true);
  assert.ok(result.disclaimer!.toLowerCase().includes("suivi en direct"));
});

test("règles métier : position du livreur inconnue → pas de lien, message clair", () => {
  const result = resolveMapLink({ audience: "customer_tracking", driver: null });
  assert.equal(result.url, null);
  assert.ok(result.disclaimer);
  assert.equal(mapLinkLabel("customer_tracking"), "Situer le livreur sur Google Maps");
  assert.equal(mapLinkLabel("customer_to_shop"), "Ouvrir dans Google Maps");
});

/* ───────────────────── Bascule fournisseur (MAP_PROVIDER) ───────────────────── */

test("bascule : OSM est le défaut quand aucune variable n'est définie", () => {
  const saved = { ...process.env };
  delete process.env.MAP_PROVIDER;
  delete process.env.DELIVERY_MAPS_PROVIDER;
  delete process.env.GOOGLE_MAPS_API_KEY;

  assert.equal(resolveProviderId(), "osm");
  const config = getMapsConfig();
  assert.equal(config.provider, "osm");

  const status = describeMapsConfig(config);
  assert.notEqual(status.routeEngine, "google");
  assert.notEqual(status.geocoder, "google");

  process.env = saved;
});

test("bascule : MAP_PROVIDER=google active la branche Google (code conservé)", () => {
  const saved = { ...process.env };
  process.env.MAP_PROVIDER = "google";

  assert.equal(resolveProviderId(), "google");
  assert.equal(describeMapsConfig().routeEngine, "google");

  process.env = saved;
});

test("bascule : MAP_PROVIDER=none ne choisit aucun moteur", () => {
  const saved = { ...process.env };
  process.env.MAP_PROVIDER = "none";

  assert.equal(resolveProviderId(), "none");
  const status = describeMapsConfig();
  assert.equal(status.routeEngine, "none");
  assert.equal(status.geocoder, "none");

  process.env = saved;
});

test("configuration : la clé ORS n'apparaît JAMAIS dans le statut public", () => {
  const saved = { ...process.env };
  process.env.MAP_PROVIDER = "osm";
  process.env.ORS_API_KEY = "cle-secrete-de-test-1234567890";

  const config = getMapsConfig();
  assert.equal(config.ors.configured, true);
  assert.equal(config.ors.apiKey, "cle-secrete-de-test-1234567890");

  const serialized = JSON.stringify(describeMapsConfig(config));
  assert.ok(!serialized.includes("cle-secrete-de-test"), "la clé ne doit pas fuiter dans le statut");

  process.env = saved;
});

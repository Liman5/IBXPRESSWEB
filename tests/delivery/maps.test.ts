/**
 * IBXpress – Livraison : géométrie et fournisseur cartographique (§4, §7).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DELIVERY_CONFIG } from "../../app/lib/delivery/config";
import {
  describeEstimate,
  haversineKm,
  isValidPoint,
  roundKm,
  straightLineEstimate,
} from "../../app/lib/delivery/maps/geo";
import {
  describeMapsStatus,
  getMapsProvider,
  resetMapsProviderCache,
} from "../../app/lib/delivery/maps";

const LOME = { lat: 6.131944, lng: 1.222778 };
const KARA = { lat: 9.5511, lng: 1.1861 };

describe("géométrie de distance (§7)", () => {
  it("valide les points et refuse les coordonnées hors bornes", () => {
    assert.equal(isValidPoint(LOME), true);
    assert.equal(isValidPoint({ lat: 91, lng: 0 }), false);
    assert.equal(isValidPoint({ lat: 0, lng: 181 }), false);
    assert.equal(isValidPoint({ lat: "a", lng: 0 }), false);
    assert.equal(isValidPoint(null), false);
  });

  it("calcule une distance orthodromique plausible Lomé → Kara", () => {
    const km = haversineKm(LOME, KARA);
    // Environ 380 km à vol d'oiseau.
    assert.ok(km > 350 && km < 400, `distance inattendue : ${km}`);
  });

  it("arrondit à 0,1 km et neutralise les valeurs non finies", () => {
    assert.equal(roundKm(12.34), 12.3);
    assert.equal(roundKm(Number.NaN), 0);
  });

  it("l'estimation de repli est TOUJOURS étiquetée straight_line", () => {
    const estimate = straightLineEstimate(LOME, KARA);
    assert.ok(estimate);
    if (!estimate) return;
    assert.equal(estimate.kind, "straight_line");
    assert.equal(estimate.provider, "none");
    assert.ok(estimate.durationMinutes >= 1);
    // Le facteur de détour majore la distance géométrique.
    assert.ok(estimate.distanceKm > haversineKm(LOME, KARA));
  });

  it("le libellé ne présente jamais une estimation comme un itinéraire réel", () => {
    const estimate = straightLineEstimate(LOME, KARA);
    assert.ok(estimate);
    if (!estimate) return;
    const label = describeEstimate(estimate);
    assert.match(label, /vol d'oiseau/);
  });

  it("refuse d'estimer avec des coordonnées invalides", () => {
    assert.equal(straightLineEstimate({ lat: 200, lng: 0 }, KARA), null);
  });
});

describe("fournisseur cartographique (§4)", () => {
  it("sans clé serveur, aucun fournisseur n'est déclaré configuré", () => {
    const previous = process.env.DELIVERY_MAPS_PROVIDER;
    const previousKey = process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.DELIVERY_MAPS_PROVIDER;
    delete process.env.GOOGLE_MAPS_API_KEY;
    resetMapsProviderCache();

    try {
      const provider = getMapsProvider();
      assert.equal(provider.configured, false);
      assert.equal(provider.name, "none");

      const status = describeMapsStatus();
      assert.equal(status.configured, false);
      assert.match(status.message, /estimation|vol d'oiseau|ne peuvent pas/i);
    } finally {
      if (previous !== undefined) process.env.DELIVERY_MAPS_PROVIDER = previous;
      if (previousKey !== undefined) process.env.GOOGLE_MAPS_API_KEY = previousKey;
      resetMapsProviderCache();
    }
  });

  it("un fournisseur demandé sans clé retombe sur l'estimation, jamais sur un faux itinéraire", () => {
    const previous = process.env.DELIVERY_MAPS_PROVIDER;
    const previousKey = process.env.GOOGLE_MAPS_API_KEY;
    process.env.DELIVERY_MAPS_PROVIDER = "google";
    delete process.env.GOOGLE_MAPS_API_KEY;
    resetMapsProviderCache();

    try {
      const provider = getMapsProvider();
      assert.equal(provider.configured, false);
      assert.equal(provider.name, "none");
    } finally {
      if (previous === undefined) delete process.env.DELIVERY_MAPS_PROVIDER;
      else process.env.DELIVERY_MAPS_PROVIDER = previous;
      if (previousKey !== undefined) process.env.GOOGLE_MAPS_API_KEY = previousKey;
      resetMapsProviderCache();
    }
  });

  it("le repli géométrique est piloté par la configuration", () => {
    assert.equal(typeof DELIVERY_CONFIG.maps.allowStraightLineEstimate, "boolean");
    assert.ok(DELIVERY_CONFIG.maps.averageSpeedKmh > 0);
    assert.ok(DELIVERY_CONFIG.maps.straightLineDetourFactor >= 1);
  });
});

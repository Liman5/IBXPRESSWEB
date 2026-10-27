/**
 * IBXpress – tests du nettoyage des fichiers R2 orphelins.
 *
 * Les décisions destructives sont isolées dans des fonctions pures : on peut
 * donc prouver ici qu'un fichier récent, référencé, hors périmètre ou sans date
 * n'est JAMAIS proposé à la suppression.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_ORPHAN_MIN_AGE_HOURS,
  DEFAULT_RATE_LIMIT_RETENTION_HOURS,
  clampOrphanMinAgeHours,
  clampRateLimitRetentionHours,
  isOrphanCandidate,
  isProductStorageKey,
  parseCleanupMode,
  publicUrlToObjectKey,
  rateLimitCutoffIso,
} from "../../app/lib/storage/orphanPolicy";

const UUID = "123e4567-e89b-42d3-a456-426614174000";
const BASE = "https://cdn.ibxpress.test";
const NOW = Date.UTC(2026, 9, 23, 12, 0, 0);
const HOUR = 60 * 60 * 1000;

describe("nettoyage R2 – mode", () => {
  it("est en SIMULATION par défaut", () => {
    assert.equal(parseCleanupMode(undefined), "dry-run");
    assert.equal(parseCleanupMode(""), "dry-run");
    assert.equal(parseCleanupMode("true"), "dry-run");
    assert.equal(parseCleanupMode("apply"), "apply");
    assert.equal(parseCleanupMode(" APPLY "), "apply");
  });

  it("borne la durée minimale entre 1 h et 30 jours", () => {
    assert.equal(clampOrphanMinAgeHours(undefined), DEFAULT_ORPHAN_MIN_AGE_HOURS);
    assert.equal(clampOrphanMinAgeHours(0), 1);
    assert.equal(clampOrphanMinAgeHours(-12), 1);
    assert.equal(clampOrphanMinAgeHours(24), 24);
    assert.equal(clampOrphanMinAgeHours(99999), 30 * 24);
  });

  it("borne la rétention des compteurs et calcule la date limite", () => {
    assert.equal(
      clampRateLimitRetentionHours(undefined),
      DEFAULT_RATE_LIMIT_RETENTION_HOURS,
    );
    assert.equal(clampRateLimitRetentionHours(0), 1);
    assert.equal(clampRateLimitRetentionHours(99999), 30 * 24);
    assert.equal(rateLimitCutoffIso(NOW, 24), new Date(NOW - 24 * HOUR).toISOString());
    // Une valeur aberrante ne peut pas produire une date dans le futur.
    const cutoff = rateLimitCutoffIso(NOW, -50);
    assert.equal(cutoff, new Date(NOW - HOUR).toISOString());
  });
});

describe("nettoyage R2 – périmètre", () => {
  it("accepte uniquement le dossier produit (images/vidéos)", () => {
    assert.equal(isProductStorageKey(`products/${UUID}/images/abc-full.webp`), true);
    assert.equal(isProductStorageKey(`products/${UUID}/videos/abc.mp4`), true);
    assert.equal(isProductStorageKey(`shops/${UUID}/banners/x.webp`), false);
    assert.equal(isProductStorageKey("products/../secret.webp"), false);
    assert.equal(isProductStorageKey(null), false);
  });

  it("convertit une URL publique en clé, sans domaine étranger", () => {
    const key = `products/${UUID}/images/abc-full.webp`;
    assert.equal(publicUrlToObjectKey(`${BASE}/${key}?v=2`, BASE), key);
    assert.equal(publicUrlToObjectKey(`https://autre.test/${key}`, BASE), null);
    assert.equal(publicUrlToObjectKey(key, BASE), null);
    assert.equal(publicUrlToObjectKey(`${BASE}/${key}`, ""), null);
  });
});

describe("nettoyage R2 – décision de suppression", () => {
  const key = `products/${UUID}/images/abc-full.webp`;
  const old = new Date(NOW - 25 * HOUR);
  const recent = new Date(NOW - 23 * HOUR);
  const referenced = new Set([key]);

  it("propose un fichier ancien et non référencé", () => {
    assert.equal(
      isOrphanCandidate({
        key,
        lastModified: old,
        nowMs: NOW,
        minAgeMs: 24 * HOUR,
        referenced: new Set(),
      }),
      true,
    );
  });

  it("ne propose JAMAIS un fichier référencé", () => {
    assert.equal(
      isOrphanCandidate({ key, lastModified: old, nowMs: NOW, minAgeMs: 24 * HOUR, referenced }),
      false,
    );
  });

  it("ne propose JAMAIS un fichier trop récent", () => {
    assert.equal(
      isOrphanCandidate({
        key,
        lastModified: recent,
        nowMs: NOW,
        minAgeMs: 24 * HOUR,
        referenced: new Set(),
      }),
      false,
    );
  });

  it("ne propose JAMAIS un fichier sans date ou hors périmètre", () => {
    assert.equal(
      isOrphanCandidate({
        key,
        lastModified: null,
        nowMs: NOW,
        minAgeMs: 24 * HOUR,
        referenced: new Set(),
      }),
      false,
    );
    assert.equal(
      isOrphanCandidate({
        key: "shops/x.webp",
        lastModified: old,
        nowMs: NOW,
        minAgeMs: 24 * HOUR,
        referenced: new Set(),
      }),
      false,
    );
  });
});

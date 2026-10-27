/**
 * IBXpress – tests des règles d'images produits (compression + envoi R2).
 *
 * Ces règles sont appliquées par le NAVIGATEUR (dimensions, cibles de poids) et
 * par le SERVEUR (type WebP, plafonds, empreinte, nom d'objet). Les tester ici
 * garantit que les deux côtés restent alignés.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  PRODUCT_IMAGE_CACHE_CONTROL,
  PRODUCT_IMAGE_MAX_BYTES,
  PRODUCT_IMAGE_MAX_DIMENSION,
  PRODUCT_IMAGE_MIME,
  PRODUCT_THUMB_MAX_BYTES,
  PRODUCT_THUMB_MAX_DIMENSION,
  buildProductImageKey,
  computeTargetDimensions,
  isCompressibleImageType,
  isValidImageHash,
  isValidProductId,
  limitsForVariant,
  validateProductImageTicket,
} from "../../app/lib/storage/productImageRules";

const PRODUCT_ID = "123e4567-e89b-42d3-a456-426614174000";
const HASH = "a".repeat(64);

describe("images produits – dimensions", () => {
  it("réduit une grande photo en conservant le rapport", () => {
    assert.deepEqual(computeTargetDimensions(4000, 3000, 1600), { width: 1600, height: 1200 });
    assert.deepEqual(computeTargetDimensions(3000, 4000, 1600), { width: 1200, height: 1600 });
  });

  it("n'agrandit JAMAIS une petite image", () => {
    assert.deepEqual(computeTargetDimensions(640, 480, 1600), { width: 640, height: 480 });
  });

  it("borne la miniature à 400 px", () => {
    assert.deepEqual(computeTargetDimensions(1200, 900, PRODUCT_THUMB_MAX_DIMENSION), {
      width: 400,
      height: 300,
    });
  });

  it("reste robuste avec des valeurs invalides", () => {
    assert.deepEqual(computeTargetDimensions(0, -10, 1600), { width: 1, height: 1 });
  });
});

describe("images produits – format accepté", () => {
  it("accepte les formats compressibles usuels", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp", "image/avif"]) {
      assert.equal(isCompressibleImageType(type), true);
    }
  });

  it("refuse les fichiers non image", () => {
    assert.equal(isCompressibleImageType("application/pdf"), false);
    assert.equal(isCompressibleImageType("image/gif"), false);
    assert.equal(isCompressibleImageType(undefined), false);
  });
});

describe("images produits – autorisation serveur", () => {
  it("accepte une image principale WebP sous le plafond", () => {
    const result = validateProductImageTicket({
      variant: "full",
      mimeType: PRODUCT_IMAGE_MIME,
      sizeBytes: 250 * 1024,
      hash: HASH,
    });
    assert.equal(result.ok, true);
    assert.equal(result.value?.variant, "full");
  });

  it("accepte une miniature sous son propre plafond", () => {
    const result = validateProductImageTicket({
      variant: "thumb",
      mimeType: PRODUCT_IMAGE_MIME,
      sizeBytes: 50 * 1024,
      hash: HASH,
    });
    assert.equal(result.ok, true);
  });

  it("refuse un JPEG (la conversion WebP est obligatoire)", () => {
    const result = validateProductImageTicket({
      variant: "full",
      mimeType: "image/jpeg",
      sizeBytes: 200 * 1024,
      hash: HASH,
    });
    assert.equal(result.ok, false);
    assert.match(result.errors.join(" "), /WebP/i);
  });

  it("refuse une image trop lourde APRES compression", () => {
    const result = validateProductImageTicket({
      variant: "full",
      mimeType: PRODUCT_IMAGE_MIME,
      sizeBytes: PRODUCT_IMAGE_MAX_BYTES + 1,
      hash: HASH,
    });
    assert.equal(result.ok, false);
  });

  it("refuse une miniature au-dessus de son plafond", () => {
    const result = validateProductImageTicket({
      variant: "thumb",
      mimeType: PRODUCT_IMAGE_MIME,
      sizeBytes: PRODUCT_THUMB_MAX_BYTES + 1,
      hash: HASH,
    });
    assert.equal(result.ok, false);
  });

  it("refuse une empreinte ou un type de variante invalide", () => {
    assert.equal(
      validateProductImageTicket({
        variant: "full",
        mimeType: PRODUCT_IMAGE_MIME,
        sizeBytes: 1024,
        hash: "pas-un-hash",
      }).ok,
      false,
    );
    assert.equal(
      validateProductImageTicket({
        variant: "other",
        mimeType: PRODUCT_IMAGE_MIME,
        sizeBytes: 1024,
        hash: HASH,
      }).ok,
      false,
    );
  });

  it("expose des plafonds cohérents avec la cible", () => {
    assert.equal(limitsForVariant("full").maxDimension, PRODUCT_IMAGE_MAX_DIMENSION);
    assert.ok(limitsForVariant("full").maxBytes >= limitsForVariant("full").targetBytes);
    assert.ok(limitsForVariant("thumb").maxBytes < limitsForVariant("full").maxBytes);
  });
});

describe("images produits – nom d'objet et cache", () => {
  it("construit une clé unique dans le dossier du produit", () => {
    const key = buildProductImageKey({
      productId: PRODUCT_ID,
      hash: HASH,
      variant: "full",
      nonce: "1a2b3c4d",
    });

    assert.equal(key, `products/${PRODUCT_ID}/images/${HASH}-1a2b3c4d-full.webp`);
    assert.match(key, /^products\/[0-9a-f-]{36}\/images\/[a-f0-9]{64}-[a-f0-9]{8}-full\.webp$/);
  });

  it("refuse une clé forgée (produit, hash ou nonce invalide)", () => {
    assert.throws(() =>
      buildProductImageKey({ productId: "produit", hash: HASH, variant: "full", nonce: "1a2b3c4d" }),
    );
    assert.throws(() =>
      buildProductImageKey({ productId: PRODUCT_ID, hash: "abc", variant: "full", nonce: "1a2b3c4d" }),
    );
    assert.throws(() =>
      buildProductImageKey({ productId: PRODUCT_ID, hash: HASH, variant: "full", nonce: "zz" }),
    );
  });

  it("valide les identifiants et empreintes", () => {
    assert.equal(isValidProductId(PRODUCT_ID), true);
    assert.equal(isValidProductId("abc"), false);
    assert.equal(isValidImageHash(HASH), true);
    assert.equal(isValidImageHash(HASH.toUpperCase()), false);
  });

  it("impose un cache long et immuable", () => {
    assert.match(PRODUCT_IMAGE_CACHE_CONTROL, /immutable/);
    assert.match(PRODUCT_IMAGE_CACHE_CONTROL, /max-age=31536000/);
  });
});

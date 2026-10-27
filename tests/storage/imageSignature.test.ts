/**
 * IBXpress – tests de la vérification du CONTENU des images.
 *
 * Le type MIME déclaré ne prouve rien : une URL présignée peut recevoir
 * n'importe quels octets. On vérifie donc la signature binaire réelle.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  detectImageSignature,
  expectedSignatureForMime,
  matchesDeclaredImageType,
} from "../../app/lib/storage/imageSignature";

function bytes(values: number[]): Uint8Array {
  const result = new Uint8Array(Math.max(16, values.length));
  result.set(values);
  return result;
}

function ascii(text: string): number[] {
  return [...text].map((character) => character.charCodeAt(0));
}

const WEBP = bytes([...ascii("RIFF"), 0x20, 0x00, 0x00, 0x00, ...ascii("WEBP")]);
const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const AVIF = bytes([0x00, 0x00, 0x00, 0x20, ...ascii("ftyp"), ...ascii("avif")]);

describe("images – signature binaire", () => {
  it("reconnaît les formats autorisés", () => {
    assert.equal(detectImageSignature(WEBP), "webp");
    assert.equal(detectImageSignature(JPEG), "jpeg");
    assert.equal(detectImageSignature(PNG), "png");
    assert.equal(detectImageSignature(AVIF), "avif");
  });

  it("refuse un contenu qui n'est pas une image connue", () => {
    assert.equal(detectImageSignature(bytes(ascii("%PDF-1.7"))), null);
    assert.equal(detectImageSignature(bytes(ascii("bonjour tout le monde"))), null);
    assert.equal(detectImageSignature(bytes([0x52, 0x49])), null);
    assert.equal(detectImageSignature(null), null);
  });

  it("fait correspondre MIME et signature", () => {
    assert.equal(expectedSignatureForMime("image/webp"), "webp");
    assert.equal(expectedSignatureForMime("image/jpg"), "jpeg");
    assert.equal(expectedSignatureForMime("image/png"), "png");
    assert.equal(expectedSignatureForMime("application/pdf"), null);
    assert.equal(expectedSignatureForMime(undefined), null);
  });

  it("détecte un faux WebP (octets PDF avec type WebP)", () => {
    assert.equal(matchesDeclaredImageType(WEBP, "image/webp"), true);
    assert.equal(matchesDeclaredImageType(bytes(ascii("%PDF-1.7")), "image/webp"), false);
    assert.equal(matchesDeclaredImageType(JPEG, "image/webp"), false);
    assert.equal(matchesDeclaredImageType(WEBP, "image/jpeg"), false);
  });
});

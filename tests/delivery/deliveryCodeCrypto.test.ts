/**
 * §13, §33 – Protection des codes : jamais stockés en clair, comparaison à
 * temps constant, chiffrement réversible réservé au vendeur.
 */

import test from "node:test";
import assert from "node:assert/strict";

// Secret de test : le module lit `process.env` à l'appel (jamais à l'import).
process.env.DELIVERY_CODE_SECRET = "secret-de-test-32-caracteres-minimum";

const {
  decryptDeliveryCode,
  encryptDeliveryCode,
  generateDeliveryCode,
  hashesMatch,
  hashDeliveryCode,
  isCodeServiceConfigured,
} = await import("../../app/lib/delivery/deliveryCodeCrypto");

import { DELIVERY_CONFIG } from "../../app/lib/delivery/config";

test("le service est considéré comme configuré", () => {
  assert.equal(isCodeServiceConfigured(), true);
});

test("le code généré respecte la longueur et l'alphabet attendus", () => {
  const code = generateDeliveryCode();
  assert.equal(code.length, DELIVERY_CONFIG.codes.length);
  assert.match(code, /^[0-9]+$/);

  const codes = new Set<string>();
  for (let index = 0; index < 200; index += 1) codes.add(generateDeliveryCode());
  assert.ok(codes.size > 190, "les codes ne doivent pas être prévisibles");
});

test("l'empreinte est déterministe et dépend du code", () => {
  const first = hashDeliveryCode("123456");
  const second = hashDeliveryCode("123456");
  assert.equal(first, second);
  assert.notEqual(first, hashDeliveryCode("123457"));
  assert.notEqual(first, "123456");
  assert.equal(first.length, 64);
});

test("la comparaison d'empreintes est stricte", () => {
  const a = hashDeliveryCode("123456");
  assert.equal(hashesMatch(a, hashDeliveryCode("123456")), true);
  assert.equal(hashesMatch(a, hashDeliveryCode("654321")), false);
  assert.equal(hashesMatch(a, a.slice(0, 32)), false);
});

test("le code peut être restitué au vendeur (chiffrement réversible)", () => {
  const code = generateDeliveryCode();
  const cipher = encryptDeliveryCode(code);
  assert.match(cipher, /^v1:/);

  assert.equal(decryptDeliveryCode(cipher), code);
  assert.notEqual(cipher, code);

  const other = encryptDeliveryCode(code);
  assert.notEqual(cipher, other, "un IV aléatoire par chiffrement");
  assert.equal(decryptDeliveryCode(other), code);
});

test("une charge chiffrée altérée n'est pas déchiffrable", () => {
  const cipher = encryptDeliveryCode("123456");
  const parts = cipher.split(":");
  const tampered = [parts[0], parts[1], parts[2], "AAAA"].join(":");

  assert.equal(decryptDeliveryCode(tampered), null);
  assert.equal(decryptDeliveryCode("invalide"), null);
  assert.equal(decryptDeliveryCode(null), null);
});

/**
 * IBXpress – Code PIN du portefeuille : tests des RÈGLES et du HACHAGE.
 *
 * Ces contrôles protègent l'argent de l'utilisateur : le PIN ne doit jamais être
 * stocké en clair, un code trop faible doit être refusé, et un hachage illisible
 * ne doit JAMAIS valider.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PIN_MAX_LENGTH,
  PIN_MIN_LENGTH,
  describePinState,
  hashPin,
  pinRequiredFor,
  validatePinFormat,
  verifyPin,
} from "../../app/lib/wallet/pin";

test("un PIN valide est accepté, un PIN faible est refusé", () => {
  assert.equal(validatePinFormat("4821").ok, true);
  assert.equal(validatePinFormat("593014").ok, true);

  // Chiffres uniquement, longueur 4 à 6.
  assert.equal(validatePinFormat("12ab").ok, false);
  assert.equal(validatePinFormat("123").ok, false);
  assert.equal(validatePinFormat("1234567").ok, false);
  assert.equal(validatePinFormat("").ok, false);
  assert.equal(validatePinFormat(null).ok, false);
});

test("les codes évidents sont refusés, avec la raison", () => {
  const repeated = validatePinFormat("1111");
  assert.equal(repeated.ok, false);
  assert.match(repeated.reason, /répété/i);

  const ascending = validatePinFormat("1234");
  assert.equal(ascending.ok, false);
  assert.match(ascending.reason, /suite/i);

  const descending = validatePinFormat("987654");
  assert.equal(descending.ok, false);
  assert.match(descending.reason, /suite/i);
});

test("le PIN n'est jamais enregistré en clair", () => {
  const stored = hashPin("4821");

  assert.match(stored, /^scrypt\$/);
  assert.ok(!stored.includes("4821"), "le code ne doit pas apparaître dans le hachage");
  assert.equal(stored.split("$").length, 3, "format attendu : scrypt$sel$empreinte");
});

test("deux hachages du même PIN diffèrent (sel aléatoire par utilisateur)", () => {
  const first = hashPin("4821");
  const second = hashPin("4821");
  assert.notEqual(first, second);
  assert.equal(verifyPin("4821", first), true);
  assert.equal(verifyPin("4821", second), true);
});

test("un mauvais code ne valide pas, et un hachage illisible non plus", () => {
  const stored = hashPin("4821");
  assert.equal(verifyPin("4822", stored), false);
  assert.equal(verifyPin("4821", "n'importe quoi"), false);
  assert.equal(verifyPin("4821", null), false);
  assert.equal(verifyPin("4821", "bcrypt$sel$hash"), false);
  assert.equal(verifyPin("4821", "scrypt$$"), false);
});

test("le PIN demandé dépend de l'utilisateur, jamais du montant", () => {
  // Activé → exigé pour tout ; désactivé → jamais exigé (choix de l'utilisateur).
  assert.equal(pinRequiredFor("withdrawal", true), true);
  assert.equal(pinRequiredFor("transfer", true), true);
  assert.equal(pinRequiredFor("withdrawal", false), false);
  assert.equal(pinRequiredFor("transfer", false), false);
});

test("l'état du PIN est expliqué sans jargon", () => {
  assert.match(describePinState({ enabled: false }), /activez-en un/i);

  const enabled = describePinState({ enabled: true, lockedUntil: null });
  assert.match(enabled, /chaque retrait/i);

  const future = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  assert.match(describePinState({ enabled: true, lockedUntil: future }), /verrouillé/i);
});

test("les bornes de longueur annoncées correspondent aux règles", () => {
  assert.equal(validatePinFormat("9".repeat(PIN_MIN_LENGTH - 1)).ok, false);
  assert.equal(
    validatePinFormat("5".repeat(PIN_MAX_LENGTH + 1)).ok,
    false,
  );
});

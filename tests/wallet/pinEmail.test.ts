/**
 * IBXpress – Code de vérification par e-mail : tests des RÈGLES.
 *
 * Ce code protège le CHANGEMENT du code PIN : il ne doit jamais être stocké en
 * clair, être imprévisible, expirer, et ne valider qu'une fois.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  EMAIL_CODE_LENGTH,
  EMAIL_CODE_MAX_ATTEMPTS,
  EMAIL_CODE_TTL_MINUTES,
  buildPinEmail,
  emailCodeExpiry,
  generateEmailCode,
  hashEmailCode,
  isEmailCodeExpired,
  validateEmailCodeFormat,
  verifyEmailCode,
} from "../../app/lib/wallet/pinEmail";

test("le code fait exactement 6 chiffres et n'est pas prévisible", () => {
  const codes = new Set<string>();

  for (let i = 0; i < 50; i += 1) {
    const code = generateEmailCode();
    assert.match(code, /^\d{6}$/);
    assert.equal(code.length, EMAIL_CODE_LENGTH);
    codes.add(code);
  }

  // 50 tirages : une suite constante ou cyclique serait un défaut grave.
  assert.ok(codes.size > 40, `trop peu de codes distincts (${codes.size}/50)`);
});

test("seul un code à 6 chiffres est accepté", () => {
  assert.equal(validateEmailCodeFormat("123456").ok, true);
  assert.equal(validateEmailCodeFormat("12345").ok, false);
  assert.equal(validateEmailCodeFormat("1234567").ok, false);
  assert.equal(validateEmailCodeFormat("12a456").ok, false);
  assert.equal(validateEmailCodeFormat("").ok, false);
  assert.equal(validateEmailCodeFormat(null).ok, false);
});

test("le code n'est jamais conservé en clair", () => {
  const code = "483920";
  const stored = hashEmailCode(code);

  assert.ok(!stored.includes(code), "le code ne doit pas apparaître dans le hachage");
  assert.equal(verifyEmailCode(code, stored), true);
  assert.equal(verifyEmailCode("483921", stored), false);
  assert.equal(verifyEmailCode(code, "corrompu"), false);
});

test("le code expire au bout de la durée annoncée", () => {
  const now = new Date("2026-01-01T12:00:00.000Z");
  const expiry = emailCodeExpiry(now);

  assert.equal(
    expiry.getTime() - now.getTime(),
    EMAIL_CODE_TTL_MINUTES * 60 * 1000,
  );

  const justBefore = new Date(expiry.getTime() - 1000);
  const after = new Date(expiry.getTime() + 1000);

  assert.equal(isEmailCodeExpired(expiry.toISOString(), justBefore), false);
  assert.equal(isEmailCodeExpired(expiry.toISOString(), after), true);
  // Expiration absente ou illisible = invalide (jamais « valable par défaut »).
  assert.equal(isEmailCodeExpired(null), true);
  assert.equal(isEmailCodeExpired("pas-une-date"), true);
});

test("l'e-mail annonce la durée, la limite d'essais et prévient en cas d'abus", () => {
  const mail = buildPinEmail({ code: "483920", fullName: "Awa" });

  assert.match(mail.subject, /IBXpress/);
  assert.match(mail.body, /Bonjour Awa/);
  assert.match(mail.body, /483920/);
  assert.match(mail.body, new RegExp(String(EMAIL_CODE_TTL_MINUTES)));
  assert.match(mail.body, /une seule fois/i);
  assert.match(mail.body, /pas à l'origine/i);
  assert.equal(EMAIL_CODE_MAX_ATTEMPTS, 5);
});

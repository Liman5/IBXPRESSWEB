/**
 * IBXpress – Transfert entre personnes : tests des RÈGLES.
 *
 * Ces contrôles protègent l'argent de l'utilisateur : un destinataire mal saisi,
 * un montant hors plafond ou un solde insuffisant doivent être REFUSÉS et
 * EXPLIQUÉS avant tout mouvement.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { TRANSFER_LIMITS } from "../../app/lib/wallet/constants";
import {
  TRANSFER_INFO_POINTS,
  classifyRecipient,
  maskRecipient,
  validateTransferInput,
} from "../../app/lib/wallet/transferPolicy";

test("le destinataire est reconnu comme e-mail ou comme téléphone", () => {
  assert.equal(classifyRecipient("Awa@Exemple.com").kind, "email");
  assert.equal(classifyRecipient("Awa@Exemple.com").normalized, "awa@exemple.com");

  assert.equal(classifyRecipient("+228 90 12 34 56").kind, "phone");
  assert.equal(classifyRecipient("+228 90 12 34 56").normalized, "+22890123456");

  assert.equal(classifyRecipient("pas-un-contact").kind, "unknown");
  assert.equal(classifyRecipient("").kind, "unknown");
  assert.equal(classifyRecipient(null).kind, "unknown");
});

test("un contact n'est jamais affiché en entier", () => {
  assert.equal(maskRecipient("awa@exemple.com", "email"), "a***@exemple.com");
  // 11 chiffres : 4 au début, 2 à la fin, le reste masqué.
  assert.equal(maskRecipient("+22890123456", "phone"), "+2289 ***** 56");
  assert.ok(!maskRecipient("+22890123456", "phone").includes("901234"));
});

test("un transfert valide passe", () => {
  const result = validateTransferInput({
    identifier: "awa@exemple.com",
    amount: 5_000,
    available: 20_000,
    dailyTotal: 0,
  });

  assert.equal(result.ok, true);
  assert.equal(result.amount, 5_000);
  assert.equal(result.recipient, "awa@exemple.com");
});

test("un solde insuffisant dit EXACTEMENT ce qui manque", () => {
  const result = validateTransferInput({
    identifier: "+22890123456",
    amount: 12_000,
    available: 9_000,
    dailyTotal: 0,
  });

  assert.equal(result.ok, false);
  assert.equal(result.shortfall, 3_000);
  assert.match(result.errors.join(" "), /il vous manque 3\s?000/);
});

test("les bornes de montant sont refusées avec leur valeur", () => {
  const tooSmall = validateTransferInput({
    identifier: "awa@exemple.com",
    amount: TRANSFER_LIMITS.MIN_AMOUNT - 1,
    available: 1_000_000,
    dailyTotal: 0,
  });
  assert.equal(tooSmall.ok, false);

  const tooBig = validateTransferInput({
    identifier: "awa@exemple.com",
    amount: TRANSFER_LIMITS.MAX_PER_TRANSFER + 1,
    available: 10_000_000,
    dailyTotal: 0,
  });
  assert.equal(tooBig.ok, false);
});

test("le plafond quotidien est refusé, pas contourné", () => {
  const result = validateTransferInput({
    identifier: "awa@exemple.com",
    amount: 500_000,
    available: 5_000_000,
    dailyTotal: TRANSFER_LIMITS.MAX_DAILY - 100_000,
  });

  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /quotidien/i);
});

test("on ne s'envoie pas d'argent à soi-même", () => {
  const email = validateTransferInput({
    identifier: "moi@exemple.com",
    amount: 5_000,
    available: 20_000,
    dailyTotal: 0,
    selfEmail: "Moi@Exemple.com",
  });
  assert.equal(email.ok, false);

  const phone = validateTransferInput({
    identifier: "+228 90 12 34 56",
    amount: 5_000,
    available: 20_000,
    dailyTotal: 0,
    selfPhone: "22890123456",
  });
  assert.equal(phone.ok, false);
});

test("les points d'information disent que le transfert est définitif et sans frais", () => {
  const text = TRANSFER_INFO_POINTS.join(" | ");
  assert.match(text, /définitif/i);
  assert.match(text, /aucun frais/i);
  assert.match(text, /litige/i);
});

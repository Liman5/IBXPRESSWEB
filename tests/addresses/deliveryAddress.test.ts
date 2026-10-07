/**
 * Adresse de livraison : la règle qui empêche une commande inexpédiable.
 *
 * Une commande sans adresse complète ne part jamais : le vendeur n'a ni le point
 * de livraison, ni le nom, ni le numéro à appeler. Ces tests figent la règle
 * appliquée à l'achat direct comme au paiement d'une facture.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  describeIncompleteAddress,
  formatDeliveryAddress,
  isPlausiblePhone,
  missingDeliveryFields,
  validateDeliveryAddress,
} from "../../app/lib/addresses/deliveryAddress";

const COMPLETE = {
  street: "12 rue des Palmiers, Bè",
  city: "Lomé",
  country: "TG",
  contactName: "Sidra",
  contactPhone: "+228 90 12 34 56",
};

test("une adresse complète est acceptée, champ par champ", () => {
  const result = validateDeliveryAddress(COMPLETE);
  assert.equal(result.ok, true);
  assert.equal(result.value?.country, "TG");
  assert.equal(result.value?.city, "Lomé");
});

test("chaque champ manquant est nommé dans le refus", () => {
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ ...COMPLETE, street: "   " }, /adresse \(rue, quartier\)/i],
    [{ ...COMPLETE, city: "" }, /la ville/i],
    [{ ...COMPLETE, country: "" }, /le pays/i],
    [{ ...COMPLETE, contactName: "" }, /nom du destinataire/i],
    [{ ...COMPLETE, contactPhone: "" }, /numéro de téléphone/i],
  ];

  for (const [payload, pattern] of cases) {
    const result = validateDeliveryAddress(payload);
    assert.equal(result.ok, false);
    assert.ok(
      result.errors.some((message) => pattern.test(message)),
      `message attendu pour ${JSON.stringify(payload)}`,
    );
  }

  // Rien du tout : refus explicite, jamais un enregistrement vide.
  assert.equal(validateDeliveryAddress(null).ok, false);
  assert.equal(validateDeliveryAddress({}).ok, false);
});

test("la longueur du texte n'est pas jugée, mais le numéro doit être plausible", () => {
  // Une adresse courte reste une adresse : l'acheteur écrit comme il veut.
  const short = validateDeliveryAddress({ ...COMPLETE, street: "Bè" });
  assert.equal(short.ok, true);

  assert.equal(validateDeliveryAddress({ ...COMPLETE, contactPhone: "123" }).ok, false);
  assert.equal(isPlausiblePhone("90123456"), true);
  assert.equal(isPlausiblePhone("+228 90 12 34 56"), true);
  assert.equal(isPlausiblePhone("12 34"), false);
});

test("une adresse ENREGISTRÉE incomplète est signalée avant la commande", () => {
  const incomplete = {
    street: "12 rue des Palmiers",
    city: "Lomé",
    country: "TG",
    contact_name: null,
    contact_phone: null,
  };

  const missing = missingDeliveryFields(incomplete);
  assert.ok(missing.some((field) => /nom du destinataire/i.test(field)));
  assert.ok(missing.some((field) => /téléphone/i.test(field)));

  const message = describeIncompleteAddress(incomplete);
  assert.ok(message && /Mes adresses/.test(message));

  // Complète : plus aucun reproche.
  assert.equal(
    describeIncompleteAddress({
      street: "12 rue des Palmiers",
      city: "Lomé",
      country: "TG",
      contact_name: "Sidra",
      contact_phone: "90123456",
    }),
    null,
  );
});

test("l'adresse s'affiche sur une ligne lisible", () => {
  assert.equal(formatDeliveryAddress({ street: "12 rue X", city: "Lomé", country: "TG" }), "12 rue X, Lomé (TG)");
  assert.equal(formatDeliveryAddress({ street: "12 rue X", city: null, country: "TG" }), "12 rue X (TG)");
  assert.equal(formatDeliveryAddress(null), "");
});

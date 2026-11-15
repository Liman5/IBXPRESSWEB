/**
 * IBXpress – E6 : le retrait chez le vendeur est une RÉCEPTION, pas une livraison.
 *
 * Ces tests figent les deux garanties :
 *   1. aucun expédition ne doit pouvoir être créée pour un retrait ;
 *   2. l'acheteur doit savoir OÙ se présenter (et jamais voir une donnée inventée).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { describePickupOnlyOrder, isPickupMode } from "../../app/lib/delivery/modeConsistency";
import {
  buildPickupInstructions,
  formatPickupDestination,
  hasPickupLocation,
} from "../../app/lib/orders/pickupInstructions";

test("E6 · retrait reconnu comme tel, aucun autre mode confondu", () => {
  assert.equal(isPickupMode("seller_pickup"), true);
  assert.equal(isPickupMode("ibxpress_driver"), false);
  assert.equal(isPickupMode("seller_driver"), false);
  assert.equal(isPickupMode("external_carrier"), false);
  assert.equal(isPickupMode(null), false);
});

test("E6 · un retrait ne peut pas devenir une expédition (message explicite)", () => {
  const message = describePickupOnlyOrder();
  assert.match(message, /retrait/i);
  assert.match(message, /aucune expédition/i);
  /* Le vendeur est renvoyé vers le bon geste : marquer « prête pour retrait ». */
  assert.match(message, /prête pour retrait/i);
});

test("E6 · informations de retrait construites depuis la boutique et le point de retrait", () => {
  const instructions = buildPickupInstructions(
    { shop_name: "Awa Store", contact_phone: "+228 90 00 00 00" },
    {
      label: "Boutique principale",
      address_line: "12 rue des Palmiers",
      city: "Lomé",
      country_code: "TG",
      contact_name: "Awa",
      contact_phone: "+228 91 11 11 11",
      instructions: "Portail bleu, 2e étage",
    },
  );

  assert.equal(instructions.shopName, "Awa Store");
  assert.equal(instructions.addressLine, "12 rue des Palmiers");
  assert.equal(instructions.city, "Lomé");
  /* Le téléphone du POINT est prioritaire : c'est celui qu'on appelle sur place. */
  assert.equal(instructions.contactPhone, "+228 91 11 11 11");
  assert.equal(instructions.instructions, "Portail bleu, 2e étage");
  assert.equal(hasPickupLocation(instructions), true);
});

test("E6 · sans point de retrait, le téléphone de la boutique sert de repli", () => {
  const instructions = buildPickupInstructions(
    { shop_name: "Awa Store", contact_phone: "+228 90 00 00 00" },
    null,
  );

  assert.equal(instructions.contactPhone, "+228 90 00 00 00");
  assert.equal(instructions.addressLine, null);
  /* Une boutique connue suffit à afficher un lieu ; l'adresse reste inconnue. */
  assert.equal(hasPickupLocation(instructions), true);
});

test("E6 · aucune donnée inventée quand rien n'est renseigné", () => {
  const instructions = buildPickupInstructions(null, null);
  assert.equal(instructions.shopName, null);
  assert.equal(instructions.addressLine, null);
  assert.equal(instructions.contactPhone, null);
  assert.equal(hasPickupLocation(instructions), false);
  assert.equal(formatPickupDestination(instructions), "");
});

test("E6 · adresse de retrait lisible (libellé, rue, ville)", () => {
  assert.equal(
    formatPickupDestination(
      buildPickupInstructions(
        { shop_name: "Awa Store" },
        { label: "Boutique principale", address_line: "12 rue des Palmiers", city: "Lomé" },
      ),
    ),
    "Boutique principale — 12 rue des Palmiers, Lomé",
  );

  /* Sans libellé ni boutique : la rue suffit, sans préfixe vide. */
  assert.equal(
    formatPickupDestination(
      buildPickupInstructions(null, { address_line: "12 rue des Palmiers", city: "Lomé" }),
    ),
    "12 rue des Palmiers, Lomé",
  );
});

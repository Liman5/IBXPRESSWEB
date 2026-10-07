/**
 * §9 et §21 – Configuration centralisée : aucun montant dispersé, et la
 * rémunération du livreur n'est jamais éligible avant la livraison.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { DELIVERY_CONFIG, getConfiguredActiveCountries, isZeroDecimalCurrency } from "../../app/lib/delivery/config";
import { DEFAULT_DRIVER_LEVEL, DRIVER_LEVELS, getDriverLevelDefinition } from "../../app/lib/delivery/driverLevels";
import { DELIVERY_MODES, MODES_REQUIRING_MISSION } from "../../app/lib/delivery/constants";

test("les niveaux de livreur sont centralisés et cohérents", () => {
  assert.equal(DRIVER_LEVELS.length, 4);
  assert.deepEqual(
    DRIVER_LEVELS.map((level) => level.level),
    [1, 2, 3, 4],
  );

  const codes = DRIVER_LEVELS.map((level) => level.code);
  assert.equal(new Set(codes).size, codes.length, "les codes de niveau doivent être uniques");

  for (let index = 1; index < DRIVER_LEVELS.length; index += 1) {
    assert.ok(
      DRIVER_LEVELS[index].maxParcelValue > DRIVER_LEVELS[index - 1].maxParcelValue,
      "la valeur maximale de colis doit croître avec le niveau",
    );
    assert.ok(
      DRIVER_LEVELS[index].maxActiveDeliveries >= DRIVER_LEVELS[index - 1].maxActiveDeliveries,
      "le nombre de missions simultanées ne doit pas diminuer",
    );
  }
});

test("le niveau 1 est le niveau d'entrée", () => {
  assert.equal(DEFAULT_DRIVER_LEVEL, 1);
  assert.equal(getDriverLevelDefinition(1)?.code, "new");
  assert.equal(getDriverLevelDefinition(1)?.canHandleFragile, false);
  assert.equal(getDriverLevelDefinition(4)?.maxWeightKg, null);
});

test("un niveau inconnu ne renvoie aucune définition", () => {
  assert.equal(getDriverLevelDefinition(99), null);
});

test("la configuration de rémunération respecte §21", () => {
  assert.equal(DELIVERY_CONFIG.payout.eligibleOnStatus, "delivered");
  assert.equal(DELIVERY_CONFIG.payout.releaseBeforeDeliveryAllowed, false);
  assert.ok(DELIVERY_CONFIG.payout.holdHours >= 0);
});

test("la livraison sur devis bloque l'expédition", () => {
  assert.equal(DELIVERY_CONFIG.quote.blocksShipment, true);
  assert.equal(DELIVERY_CONFIG.quote.requiresManualValidation, true);
});

test("le suivi GPS est restreint à la mission en cours", () => {
  assert.equal(DELIVERY_CONFIG.location.requiredDuringMission, true);
  assert.ok(DELIVERY_CONFIG.location.maxPointsPerMission > 0);
  assert.ok(DELIVERY_CONFIG.location.retentionDays > 0);
});

test("les codes sont à 6 chiffres avec limitation des tentatives", () => {
  assert.equal(DELIVERY_CONFIG.codes.length, 6);
  assert.ok(DELIVERY_CONFIG.codes.maxAttempts > 0);
  assert.ok(DELIVERY_CONFIG.codes.ttlMinutesByPurpose.pickup > 0);
  assert.ok(DELIVERY_CONFIG.codes.ttlMinutesByPurpose.delivery > 0);
  assert.match(DELIVERY_CONFIG.codes.alphabet, /^[0-9]+$/);
});

test("le Togo est le pays par défaut et la seule activation de repli", () => {
  assert.equal(DELIVERY_CONFIG.defaultCountryCode, "TG");
  assert.deepEqual(getConfiguredActiveCountries(), ["TG"]);
  assert.equal(DELIVERY_CONFIG.defaultCurrency, "XOF");
  assert.equal(isZeroDecimalCurrency("xof"), true);
  assert.equal(isZeroDecimalCurrency("EUR"), false);
});

test("les modes de livraison du cahier des charges existent", () => {
  // Les cinq modes de transport, PLUS le mode « contacter le vendeur pour le
  // prix » (spec §3) : ce dernier ne transporte rien, il ouvre la négociation —
  // le vendeur n'a alors aucun tarif à publier.
  assert.deepEqual(Object.values(DELIVERY_MODES).sort(), [
    "contact_seller",
    "external_carrier",
    "ibxpress_driver",
    "pickup_point",
    "seller_driver",
    "seller_pickup",
  ]);

  // Aucun mode de transport n'est créé pour « contacter le vendeur » : le
  // vendeur organise lui-même la livraison une fois le prix convenu.
  assert.equal(MODES_REQUIRING_MISSION.includes(DELIVERY_MODES.CONTACT_SELLER), false);
  assert.equal(MODES_REQUIRING_MISSION.includes(DELIVERY_MODES.SELLER_PICKUP), false);
});

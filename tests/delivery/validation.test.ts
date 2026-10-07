/**
 * §38 – Validation serveur : le backend ne fait jamais confiance au frontend.
 * Le sellerId reçu dans la requête est systématiquement ignoré.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  validatePickupPointInput,
  validateRateInput,
  validateSellerDeliverySettings,
  validateZoneInput,
} from "../../app/lib/delivery/validation";

const SELLER_ID = "11111111-2222-3333-4444-555555555555";
const OTHER_SELLER_ID = "99999999-8888-7777-6666-555555555555";

test("les paramètres de livraison valides sont normalisés", () => {
  const result = validateSellerDeliverySettings(
    {
      enabledModes: ["ibxpress_driver", "seller_pickup"],
      defaultMode: "ibxpress_driver",
      supportsLocal: true,
      supportsNational: true,
      supportsInternational: false,
      countryCode: "tg",
      currency: "xof",
      minDays: 1,
      maxDays: 3,
      baseCityId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      baseZoneCode: "TG-MARITIME",
    },
    SELLER_ID,
  );

  assert.equal(result.ok, true);
  assert.equal(result.value?.sellerId, SELLER_ID);
  assert.deepEqual(result.value?.enabledModes, ["ibxpress_driver", "seller_pickup"]);
  assert.equal(result.value?.countryCode, "TG");
  assert.equal(result.value?.currency, "XOF");
  // Zone de base du vendeur (étape 1 de la refonte des zones de couverture).
  assert.equal(result.value?.baseCityId, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
  assert.equal(result.value?.baseZoneCode, "TG-MARITIME");
});

test("une zone de base invalide est ignorée, jamais devinée", () => {
  const result = validateSellerDeliverySettings(
    {
      enabledModes: ["seller_pickup"],
      baseCityId: "pas-un-uuid",
      baseZoneCode: "  ",
    },
    SELLER_ID,
  );

  assert.equal(result.ok, true);
  assert.equal(result.value?.baseCityId, null);
  assert.equal(result.value?.baseZoneCode, null);
});

test("un vendeur ne peut pas imposer le sellerId d'un autre vendeur", () => {
  const result = validateSellerDeliverySettings(
    {
      sellerId: OTHER_SELLER_ID,
      enabledModes: ["seller_pickup"],
      defaultMode: "seller_pickup",
    },
    SELLER_ID,
  );
  assert.equal(result.ok, true);
  assert.equal(result.value?.sellerId, SELLER_ID);
  assert.notEqual(result.value?.sellerId, OTHER_SELLER_ID);
});

test("les paramètres incohérents sont refusés", () => {
  const noMode = validateSellerDeliverySettings({ enabledModes: [] }, SELLER_ID);
  assert.equal(noMode.ok, false);
  assert.ok(noMode.errors.length > 0);

  const badDefault = validateSellerDeliverySettings(
    { enabledModes: ["seller_pickup"], defaultMode: "ibxpress_driver" },
    SELLER_ID,
  );
  assert.equal(badDefault.ok, false);

  const badDelay = validateSellerDeliverySettings(
    { enabledModes: ["seller_pickup"], minDays: 7, maxDays: 2 },
    SELLER_ID,
  );
  assert.equal(badDelay.ok, false);

  const badSeller = validateSellerDeliverySettings({ enabledModes: ["seller_pickup"] }, "pas-un-uuid");
  assert.equal(badSeller.ok, false);

  const unknownMode = validateSellerDeliverySettings(
    { enabledModes: ["seller_pickup", "teleportation"] },
    SELLER_ID,
  );
  assert.equal(unknownMode.ok, false);
});

test("une zone doit avoir un nom valide", () => {
  const invalid = validateZoneInput({ name: "  " }, SELLER_ID);
  assert.equal(invalid.ok, false);

  const valid = validateZoneInput(
    { name: "Lomé", coverageLevel: "local", zoneCode: "TG-MARITIME", minDays: 0, maxDays: 2 },
    SELLER_ID,
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.value?.coverageLevel, "local");
  assert.equal(valid.value?.sellerId, SELLER_ID);
});

test("un tarif fixe exige un montant", () => {
  const invalid = validateRateInput(
    { mode: "seller_flat", rateModel: "seller_flat", flatAmount: 0 },
    SELLER_ID,
  );
  assert.equal(invalid.ok, false);

  const valid = validateRateInput(
    { mode: "seller_flat", rateModel: "seller_flat", flatAmount: 2000 },
    SELLER_ID,
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.value?.flatAmount, 2000);
  assert.equal(valid.value?.currency, "XOF");
});

test("un tarif à la distance exige une base et un prix au kilomètre", () => {
  const invalid = validateRateInput(
    { mode: "ibxpress_driver", rateModel: "distance", baseAmount: 1000 },
    SELLER_ID,
  );
  assert.equal(invalid.ok, false);

  const valid = validateRateInput(
    { mode: "ibxpress_driver", rateModel: "distance", baseAmount: 1000, pricePerKm: 200 },
    SELLER_ID,
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.value?.pricePerKm, 200);
});

test("le modèle sur devis n'exige aucun montant", () => {
  const result = validateRateInput(
    { mode: "external_carrier", rateModel: "quote" },
    SELLER_ID,
  );
  assert.equal(result.ok, true);
  assert.equal(result.value?.flatAmount, null);
});

test("le point de collecte exige un libellé, une adresse et des coordonnées valides", () => {
  const invalid = validatePickupPointInput({ label: "Dépôt" }, SELLER_ID);
  assert.equal(invalid.ok, false);

  const badCoords = validatePickupPointInput(
    { label: "Dépôt", addressLine: "Rue 1", lat: 120, lng: 1 },
    SELLER_ID,
  );
  assert.equal(badCoords.ok, false);

  const badPhone = validatePickupPointInput(
    { label: "Dépôt", addressLine: "Rue 1", contactPhone: "abc" },
    SELLER_ID,
  );
  assert.equal(badPhone.ok, false);

  const valid = validatePickupPointInput(
    {
      label: "Dépôt Lomé",
      addressLine: "Boulevard du 13 janvier",
      city: "Lomé",
      contactPhone: "+228 90 00 00 00",
      lat: 6.131944,
      lng: 1.222778,
      isDefault: true,
    },
    SELLER_ID,
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.value?.lat, 6.131944);
  assert.equal(valid.value?.isDefault, true);
});

test("une latitude négative valide est acceptée", () => {
  const result = validatePickupPointInput(
    { label: "Dépôt", addressLine: "Rue 1", lat: -12.5, lng: -7.4 },
    SELLER_ID,
  );
  assert.equal(result.ok, true);
  assert.equal(result.value?.lat, -12.5);
});

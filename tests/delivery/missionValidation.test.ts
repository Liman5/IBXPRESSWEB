/**
 * §6, §33 – Validation serveur des demandes de mission et des actions.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  validateMissionActionInput,
  validateMissionCreateInput,
} from "../../app/lib/delivery/validation";

const ORDER_ID = "11111111-2222-3333-4444-555555555555";
const SELLER_ID = "99999999-8888-7777-6666-555555555555";

const VALID_CREATE = {
  orderId: ORDER_ID,
  mode: "ibxpress_driver",
  parcel: { description: "Téléphone", value: 50_000, weightKg: "1.5", isFragile: true },
  dropoff: {
    address: "12 rue des Cocotiers, Bè",
    city: "Lomé",
    countryCode: "tg",
    lat: "6.131944",
    lng: "1.222778",
    contactName: "Ama",
    contactPhone: "+228 90 00 00 00",
  },
};

test("une demande de mission valide est normalisée", () => {
  const result = validateMissionCreateInput(VALID_CREATE);
  assert.equal(result.ok, true);
  assert.equal(result.value?.mode, "ibxpress_driver");
  assert.equal(result.value?.parcel.value, 50_000);
  assert.equal(result.value?.parcel.weightKg, 1.5);
  assert.equal(result.value?.parcel.isFragile, true);
  assert.equal(result.value?.dropoff.countryCode, "TG");
  assert.equal(result.value?.dropoff.lat, 6.131944);
  assert.equal(result.value?.sellerId, null);
});

test("le retrait chez le vendeur ne crée pas d'expédition", () => {
  const result = validateMissionCreateInput({
    ...VALID_CREATE,
    mode: "seller_pickup",
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("Mode de livraison invalide")));
});

test("le point relais n'est pas encore ouvrable (Phase 13)", () => {
  // Phase 13 : le mode point relais est désormais accepté à la création ;
  // le point relais est rattaché ensuite via /api/delivery/missions/{id}/relay.
  assert.equal(validateMissionCreateInput({ ...VALID_CREATE, mode: "pickup_point" }).ok, true);
});

test("les informations de colis et de livraison sont contrôlées", () => {
  assert.equal(validateMissionCreateInput(null).ok, false);
  assert.equal(validateMissionCreateInput({ ...VALID_CREATE, orderId: "abc" }).ok, false);
  assert.equal(validateMissionCreateInput({ ...VALID_CREATE, parcel: null }).ok, false);
  assert.equal(
    validateMissionCreateInput({ ...VALID_CREATE, parcel: { value: -5 } }).ok,
    false,
  );
  assert.equal(
    validateMissionCreateInput({
      ...VALID_CREATE,
      parcel: { value: 1000, weightKg: "99999" },
    }).ok,
    false,
  );
  assert.equal(validateMissionCreateInput({ ...VALID_CREATE, dropoff: null }).ok, false);
  // L'adresse définie par l'acheteur est reprise telle quelle : elle doit
  // exister, mais sa longueur n'est pas un critère (« Lomé » est acceptée).
  assert.equal(
    validateMissionCreateInput({ ...VALID_CREATE, dropoff: { address: "" } }).ok,
    false,
  );
  assert.equal(
    validateMissionCreateInput({ ...VALID_CREATE, dropoff: { address: "Lomé" } }).ok,
    true,
  );
  assert.equal(
    validateMissionCreateInput({
      ...VALID_CREATE,
      dropoff: { ...VALID_CREATE.dropoff, contactPhone: "abc" },
    }).ok,
    false,
  );
  assert.equal(
    validateMissionCreateInput({
      ...VALID_CREATE,
      dropoff: { ...VALID_CREATE.dropoff, lat: "120" },
    }).ok,
    false,
  );
});

test("le vendeur peut être désigné pour une commande multi-vendeurs", () => {
  const result = validateMissionCreateInput({ ...VALID_CREATE, sellerId: SELLER_ID });
  assert.equal(result.ok, true);
  assert.equal(result.value?.sellerId, SELLER_ID);

  assert.equal(
    validateMissionCreateInput({ ...VALID_CREATE, sellerId: "pas-un-uuid" }).ok,
    false,
  );
});

test("les actions de mission sont validées", () => {
  assert.equal(validateMissionActionInput({ action: "confirm" }).ok, true);
  assert.equal(validateMissionActionInput({ action: "cancel", reason: "Annulé par le client" }).ok, true);

  const quote = validateMissionActionInput({ action: "validate_quote", quoteAmount: "3500" });
  assert.equal(quote.ok, true);
  assert.equal(quote.value?.quoteAmount, 3500);

  assert.equal(validateMissionActionInput({ action: "supprimer_tout" }).ok, false);
  assert.equal(validateMissionActionInput({ action: "validate_quote", quoteAmount: 0 }).ok, false);
  assert.equal(validateMissionActionInput({ action: "validate_quote", quoteAmount: -10 }).ok, false);
  assert.equal(validateMissionActionInput("confirm").ok, false);
});

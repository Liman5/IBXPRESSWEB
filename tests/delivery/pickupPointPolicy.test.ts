/**
 * IBXpress – Livraison : points relais (§32) et partenaires (§31).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  PICKUP_POINT_STATUS,
  canAssignRelayPoint,
  describeRelayCollection,
  isPickupPointStatus,
  normalizePickupPointCode,
  validatePickupPointInput,
} from "../../app/lib/delivery/pickupPointPolicy";
import { MISSION_MODES } from "../../app/lib/delivery/constants";

describe("validation d'un point relais (§32)", () => {
  it("accepte un point complet et normalise son code", () => {
    const result = validatePickupPointInput({
      code: "Relais Bè-Kpota",
      name: "Point relais Bè",
      address: "Rue des Marchés, Bè",
      lat: 6.13,
      lng: 1.22,
      capacity: 40,
    });
    assert.equal(result.ok, true);
    assert.equal(result.value?.code, "relais-be-kpota");
    assert.equal(result.value?.countryCode, "TG");
  });

  it("refuse un point sans nom ni adresse", () => {
    assert.equal(validatePickupPointInput({ code: "relais-1", name: "A" }).ok, false);
    assert.equal(validatePickupPointInput({ code: "relais-1", name: "Point A" }).ok, false);
  });

  it("refuse des coordonnées hors bornes et une capacité négative", () => {
    assert.equal(
      validatePickupPointInput({
        code: "relais-1",
        name: "Point A",
        address: "Adresse valide",
        lat: 200,
      }).ok,
      false,
    );
    assert.equal(
      validatePickupPointInput({
        code: "relais-1",
        name: "Point A",
        address: "Adresse valide",
        capacity: -5,
      }).ok,
      false,
    );
  });

  it("normalise les codes (accents, espaces, casse)", () => {
    assert.equal(normalizePickupPointCode("  Point Relais N°1  "), "point-relais-n-1");
    assert.equal(isPickupPointStatus("active"), true);
    assert.equal(isPickupPointStatus("ouvert"), false);
  });
});

describe("rattachement d'un point relais", () => {
  it("accepte une expédition relais en attente de livreur", () => {
    assert.equal(
      canAssignRelayPoint({
        missionMode: "pickup_point",
        missionStatus: "waiting_for_driver",
        pointStatus: PICKUP_POINT_STATUS.ACTIVE,
        alreadyDelivered: false,
      }).allowed,
      true,
    );
  });

  it("refuse un mode qui n'est pas « point relais »", () => {
    const decision = canAssignRelayPoint({
      missionMode: "ibxpress_driver",
      missionStatus: "waiting_for_driver",
      pointStatus: PICKUP_POINT_STATUS.ACTIVE,
      alreadyDelivered: false,
    });
    assert.equal(decision.allowed, false);
  });

  it("refuse un point fermé ou une expédition avancée", () => {
    assert.equal(
      canAssignRelayPoint({
        missionMode: "pickup_point",
        missionStatus: "created",
        pointStatus: PICKUP_POINT_STATUS.CLOSED,
        alreadyDelivered: false,
      }).allowed,
      false,
    );
    assert.equal(
      canAssignRelayPoint({
        missionMode: "pickup_point",
        missionStatus: "in_transit",
        pointStatus: PICKUP_POINT_STATUS.ACTIVE,
        alreadyDelivered: false,
      }).allowed,
      false,
    );
  });

  it("le mode relais est ouvert à la création d'expédition", () => {
    assert.ok(MISSION_MODES.includes("pickup_point"));
  });
});

describe("message de retrait (§32)", () => {
  it("indique le point, l'adresse et l'usage du code de livraison", () => {
    const message = describeRelayCollection({
      pointName: "Point relais Bè",
      address: "Rue des Marchés",
      city: "Lomé",
      openingHours: { lundi: "08:00-18:00" },
    });
    assert.match(message, /Point relais Bè/);
    assert.match(message, /Lomé/);
    assert.match(message, /code de retrait/i);
    assert.match(message, /lundi/);
  });
});

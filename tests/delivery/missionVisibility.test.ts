/**
 * §12 et §34 – Visibilité des missions pour le livreur : les données sensibles
 * restent masquées tant que la mission n'est pas acceptée.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { getDriverLevelDefinition } from "../../app/lib/delivery/driverLevels";
import {
  MISSION_RISK_LEVELS,
  assessMissionRisk,
  isMissionActiveForDriver,
  isMissionOpenForAcceptance,
  maskMissionForDriver,
} from "../../app/lib/delivery/missionVisibility";
import { DELIVERY_STATUS } from "../../app/lib/delivery/constants";
import type { DeliveryOrder } from "../../app/lib/delivery/types";

function mission(overrides: Partial<DeliveryOrder> = {}): DeliveryOrder {
  return {
    id: "mission-1",
    orderId: "order-1",
    sellerId: "seller-1",
    buyerId: "buyer-1",
    mode: "ibxpress_driver",
    status: DELIVERY_STATUS.WAITING_FOR_DRIVER,
    countryCode: "TG",
    coverageLevel: "local",
    zoneId: null,
    rateId: null,
    pickupPointId: null,
    pickup: {
      address: "Dépôt, rue 12",
      city: "Lomé",
      lat: 6.131944,
      lng: 1.222778,
      contactName: "Ali",
      contactPhone: "+228 90 00 00 00",
      instructions: "Portail bleu",
    },
    dropoff: {
      address: "Avenue de la Paix, Bè",
      city: "Lomé",
      countryCode: "TG",
      lat: 6.1725,
      lng: 1.2311,
      contactName: "Ama",
      contactPhone: "+228 91 11 11 11",
      instructions: "Appeler en arrivant",
    },
    parcel: { description: "Téléphone", value: 50_000, weightKg: 2, isFragile: false },
    pricing: {
      rateModel: "seller_flat",
      currency: "XOF",
      distanceKm: null,
      durationMinutes: null,
      productAmount: 50_000,
      deliveryFee: 2000,
      platformFee: 200,
      sellerAmount: 50_000,
      driverAmount: 1800,
      requiresQuote: false,
      quoteAmount: null,
      quoteValidatedAt: null,
    },
    driverId: null,
    assignedAt: null,
    sellerDriverId: null,
    /* E5 : aucun exécutant vendeur par défaut dans les fixtures. */
    sellerSelfDelivery: false,
    pickedUpAt: null,
    deliveredAt: null,
    confirmedAt: null,
    cancelledAt: null,
    cancelReason: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

test("les coordonnées et contacts sont masqués avant acceptation", () => {
  const masked = maskMissionForDriver(mission(), { accepted: false });

  assert.equal(masked.pickup.contactName, null);
  assert.equal(masked.pickup.contactPhone, null);
  assert.equal(masked.pickup.instructions, null);
  assert.equal(masked.dropoff.contactName, null);
  assert.equal(masked.dropoff.contactPhone, null);
  assert.equal(masked.dropoff.instructions, null);
  assert.equal(masked.parcel.description, null);

  // Zone approximative : la ville reste, l'adresse exacte NON (§12 renforcé).
  assert.equal(masked.pickup.address, "");
  assert.equal(masked.dropoff.address, "");
  assert.equal(masked.pickup.city, "Lomé");
  assert.equal(masked.dropoff.city, "Lomé");

  // Le nécessaire pour décider reste visible (§12).
  assert.equal(masked.parcel.value, 50_000);
  assert.equal(masked.parcel.weightKg, 2);
  assert.equal(masked.pricing.driverAmount, 1800);
});

test("les coordonnées sont arrondies à la centaine de mètres", () => {
  const masked = maskMissionForDriver(mission(), { accepted: false });
  assert.equal(masked.pickup.lat, 6.13);
  assert.equal(masked.pickup.lng, 1.22);
});

test("après acceptation, le livreur obtient les détails complets", () => {
  const source = mission({ driverId: "driver-1", status: DELIVERY_STATUS.DRIVER_ACCEPTED });
  const accepted = maskMissionForDriver(source, { accepted: true });

  assert.equal(accepted, source);
  assert.equal(accepted.pickup.contactPhone, "+228 90 00 00 00");
  assert.equal(accepted.dropoff.instructions, "Appeler en arrivant");
  assert.equal(accepted.parcel.description, "Téléphone");
});

test("le niveau de risque tient compte de la valeur, du poids et de la fragilité", () => {
  const level1 = getDriverLevelDefinition(1);

  const simple = assessMissionRisk(
    { parcel: { description: null, value: 5000, weightKg: 1, isFragile: false }, pricing: mission().pricing },
    level1,
  );
  assert.equal(simple.level, MISSION_RISK_LEVELS.LOW);

  const risky = assessMissionRisk(
    { parcel: { description: null, value: 48_000, weightKg: 19, isFragile: true }, pricing: mission().pricing },
    level1,
  );
  assert.equal(risky.level, MISSION_RISK_LEVELS.HIGH);
  assert.ok(risky.reasons.length >= 2);

  const moderate = assessMissionRisk(
    { parcel: { description: null, value: 30_000, weightKg: 2, isFragile: false }, pricing: mission().pricing },
    level1,
  );
  assert.equal(moderate.level, MISSION_RISK_LEVELS.MEDIUM);
});

test("une mission n'est ouverte à l'acceptation que si elle est libre", () => {
  assert.equal(isMissionOpenForAcceptance(mission()), true);
  assert.equal(
    isMissionOpenForAcceptance(mission({ driverId: "driver-1", status: DELIVERY_STATUS.DRIVER_ASSIGNED })),
    false,
  );
  assert.equal(
    isMissionOpenForAcceptance(mission({ status: DELIVERY_STATUS.DELIVERED })),
    false,
  );
});

test("une mission livrée n'est plus active pour le livreur", () => {
  assert.equal(
    isMissionActiveForDriver(
      mission({ driverId: "driver-1", status: DELIVERY_STATUS.IN_TRANSIT }),
      "driver-1",
    ),
    true,
  );
  assert.equal(
    isMissionActiveForDriver(
      mission({ driverId: "driver-1", status: DELIVERY_STATUS.DELIVERED }),
      "driver-1",
    ),
    false,
  );
  assert.equal(
    isMissionActiveForDriver(mission({ driverId: "driver-2" }), "driver-1"),
    false,
  );
});

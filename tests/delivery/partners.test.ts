/**
 * IBXpress – Livraison : transporteurs externes (§31).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  getPartnerProvider,
  isPartnerImplemented,
  describePartnerStatus,
} from "../../app/lib/delivery/partners";
import {
  MANUAL_STATUS_SEQUENCE,
  ManualProvider,
  UnavailableProvider,
} from "../../app/lib/delivery/partners/adapters";
import { PARTNER_SHIPMENT_STATUS } from "../../app/lib/delivery/partners/types";

describe("registre des partenaires (§31)", () => {
  it("« manual » est le seul adapter réellement opérationnel", () => {
    const provider = getPartnerProvider("manual");
    assert.equal(provider.configured, true);
    assert.equal(provider.manual, true);
    assert.equal(isPartnerImplemented("manual"), true);
  });

  it("un partenaire non déployé reste explicitement non configuré", () => {
    const provider = getPartnerProvider("gozem");
    assert.equal(provider.configured, false);
    assert.equal(isPartnerImplemented("gozem"), false);
    assert.match(describePartnerStatus(provider), /non configuré|aucune intégration/i);
  });

  it("aucun devis ni suivi n'est fabriqué sans API", () => {
    const provider = new ManualProvider();
    return Promise.all([
      provider.getQuote({
        deliveryId: "d1",
        pickup: { address: "A", city: null, countryCode: "TG", lat: null, lng: null },
        dropoff: { address: "B", city: null, countryCode: "TG", lat: null, lng: null },
        weightKg: 2,
        parcelValue: 10000,
        currency: "XOF",
      }),
      provider.createShipment({
        deliveryId: "d1",
        pickup: { address: "A", city: null, countryCode: "TG", lat: null, lng: null },
        dropoff: { address: "B", city: null, countryCode: "TG", lat: null, lng: null },
        weightKg: 2,
        parcelValue: 10000,
        currency: "XOF",
        quoteAmount: 2500,
      }),
    ]).then(([quote, shipment]) => {
      assert.equal(quote, null);
      assert.equal(shipment, null);
    });
  });

  it("l'adapter indisponible ne renvoie jamais de données", async () => {
    const provider = new UnavailableProvider("nimporte");
    assert.equal(await provider.getQuote({
      deliveryId: "d1",
      pickup: { address: "A", city: null, countryCode: "TG", lat: null, lng: null },
      dropoff: { address: "B", city: null, countryCode: "TG", lat: null, lng: null },
      weightKg: null,
      parcelValue: null,
      currency: "XOF",
    }), null);
    assert.equal(await provider.trackShipment("X"), null);
    assert.equal(await provider.getShipmentStatus("X"), null);
    assert.equal(await provider.cancelShipment("X"), false);
  });

  it("le cycle manuel reste borné aux statuts prévus", () => {
    assert.ok(MANUAL_STATUS_SEQUENCE.includes(PARTNER_SHIPMENT_STATUS.SUBMITTED));
    assert.ok(MANUAL_STATUS_SEQUENCE.includes(PARTNER_SHIPMENT_STATUS.DELIVERED));
    assert.equal(MANUAL_STATUS_SEQUENCE.length, 7);
  });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { internationalOrderIds, orderDeliveryStatusLabel } from "../../app/lib/orders/deliveryWording";

test("local, national, mixed and unknown deliveries do not use Expédiée", () => {
  const ids = internationalOrderIds([
    { order_id: "local", coverage_level: "local" },
    { order_id: "national", coverage_level: "national" },
    { order_id: "international", coverage_level: "international" },
    { order_id: "mixed", coverage_level: "international" },
    { order_id: "mixed", coverage_level: "national" },
  ]);
  for (const id of ["local", "national", "mixed", "unknown"]) {
    assert.equal(orderDeliveryStatusLabel("shipped", "Expédiée", ids.has(id)), "En livraison");
  }
  assert.equal(orderDeliveryStatusLabel("shipped", "Expédiée", ids.has("international")), "Expédiée");
  assert.equal(orderDeliveryStatusLabel("ready_for_pickup", "Prête à retirer"), "Prête à retirer");
  assert.equal(orderDeliveryStatusLabel("picked_up", "Récupérée"), "Récupérée");
});

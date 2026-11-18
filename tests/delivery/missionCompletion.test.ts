/**
 * Fin de mission : versement IMMÉDIAT + notifications aux trois parties.
 *
 * Décision produit : le livreur doit voir son argent dès la livraison (et non
 * 24 h après), le vendeur doit savoir que la mission est terminée, et le livreur
 * doivent recevoir une confirmation. Ces tests verrouillent ces trois points.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { DELIVERY_CONFIG } from "../../app/lib/delivery/config";
import {
  PAYOUT_STATUS,
  canReleaseEarning,
  payoutReleaseAt,
} from "../../app/lib/delivery/payoutPolicy";
import { buildNotificationJobs } from "../../app/lib/delivery/notificationPolicy";

test("le gain du livreur est disponible IMMÉDIATEMENT après livraison", () => {
  assert.equal(DELIVERY_CONFIG.payout.holdHours, 0);

  const deliveredAt = new Date().toISOString();
  const decision = canReleaseEarning({
    status: PAYOUT_STATUS.PENDING,
    deliveredAt,
    now: new Date(Date.parse(deliveredAt) + 1000),
  });

  assert.equal(decision.allowed, true);
  assert.equal(
    payoutReleaseAt(deliveredAt)?.toISOString(),
    new Date(deliveredAt).toISOString(),
  );
});

test("une rémunération reste non libérable avant la livraison", () => {
  const decision = canReleaseEarning({
    status: PAYOUT_STATUS.PENDING,
    deliveredAt: null,
  });
  assert.equal(decision.allowed, false);
});

test("la livraison notifie le client, le vendeur ET le livreur", () => {
  const jobs = buildNotificationJobs({ eventType: "DELIVERED" });
  const audiences = jobs.map((job) => job.audience).sort();

  assert.deepEqual(audiences, ["buyer", "driver", "seller"]);

  const driverJob = jobs.find((job) => job.audience === "driver");
  assert.ok(driverJob);
  assert.match(driverJob.title, /succès/i);
  assert.match(driverJob.body, /portefeuille/i);

  const sellerJob = jobs.find((job) => job.audience === "seller");
  assert.ok(sellerJob);
  assert.match(sellerJob.title, /mission terminée/i);
});

test("la collecte notifie le client et le vendeur", () => {
  const jobs = buildNotificationJobs({ eventType: "PACKAGE_PICKED_UP" });
  const audiences = jobs.map((job) => job.audience).sort();

  assert.deepEqual(audiences, ["buyer", "seller"]);
  assert.ok(jobs.every((job) => /récupéré/i.test(job.title)));
});

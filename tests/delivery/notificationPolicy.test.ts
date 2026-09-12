/**
 * IBXpress – Notifications : politique (§35, §34).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_STATUS,
  NOTIFICATION_STATUS_LABELS,
  SILENT_EVENT_TYPES,
  buildNotificationJobs,
  defaultChannels,
  isNotificationChannel,
  isSilentEvent,
  notificationKey,
} from "../../app/lib/delivery/notificationPolicy";
import { describeChannels, dispatchChannel } from "../../app/lib/delivery/channels";

describe("canaux et seuils (§34)", () => {
  it("la cloche est toujours dans les canaux par défaut", () => {
    const channels = defaultChannels(false, false);
    assert.deepEqual(channels, [NOTIFICATION_CHANNELS.IN_APP]);
  });

  it("l'e-mail et le SMS ne sont ciblés que si les données existent", () => {
    assert.deepEqual(defaultChannels(true, false), ["in_app", "email"]);
    assert.deepEqual(defaultChannels(true, true), ["in_app", "email", "sms"]);
  });

  it("un canal inconnu n'est jamais accepté", () => {
    assert.equal(isNotificationChannel("in_app"), true);
    assert.equal(isNotificationChannel("fax"), false);
  });

  it("les libellés de statut sont explicites", () => {
    assert.equal(NOTIFICATION_STATUS_LABELS[NOTIFICATION_STATUS.SKIPPED], "Non envoyée");
  });
});

describe("événement → notifications (§35)", () => {
  it("une commande confirmée alerte l'acheteur ET le vendeur", () => {
    const jobs = buildNotificationJobs({ eventType: "DELIVERY_CONFIRMED" });
    assert.equal(jobs.length, 2);
    assert.deepEqual(
      jobs.map((item) => item.audience),
      ["buyer", "seller"],
    );
    assert.equal(jobs[1].priority, "high");
  });

  it("un livreur assigné prévient l'acheteur et le vendeur", () => {
    const jobs = buildNotificationJobs({ eventType: "DRIVER_ASSIGNED" });
    assert.equal(jobs.length, 2);
  });

  it("la livraison notifie l'acheteur en priorité haute", () => {
    const jobs = buildNotificationJobs({ eventType: "DELIVERED" });
    const buyerJob = jobs.find((item) => item.audience === "buyer");
    assert.ok(buyerJob);
    assert.equal(buyerJob?.priority, "high");
  });

  it("la perte de localisation alerte le livreur", () => {
    const jobs = buildNotificationJobs({ eventType: "LOCATION_UNAVAILABLE" });
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].audience, "driver");
    assert.equal(jobs[0].priority, "high");
  });

  it("un incident alerte les trois parties concernées", () => {
    const jobs = buildNotificationJobs({ eventType: "INCIDENT_CREATED" });
    assert.deepEqual(
      jobs.map((item) => item.audience),
      ["buyer", "seller", "driver"],
    );
  });

  it("un événement technique ne notifie personne", () => {
    for (const eventType of SILENT_EVENT_TYPES) {
      assert.equal(buildNotificationJobs({ eventType }).length, 0, eventType);
      assert.equal(isSilentEvent(eventType), true);
    }
  });

  it("un événement inconnu est ignoré silencieusement (pas d'erreur)", () => {
    assert.deepEqual(buildNotificationJobs({ eventType: "EVENEMENT_INCONNU" }), []);
  });

  it("la clé de dédoublonnage est stable", () => {
    assert.equal(
      notificationKey({ audience: "buyer", notificationType: "delivered", channel: "in_app" }),
      "buyer:delivered:in_app",
    );
  });
});

describe("canaux sans clé serveur : jamais de faux envoi", () => {
  it("le canal in-app est toujours considéré comme envoyé", async () => {
    const result = await dispatchChannel(NOTIFICATION_CHANNELS.IN_APP, {
      to: "user",
      title: "Titre",
      body: "Corps",
    });
    assert.equal(result.status, "sent");
  });

  it("sans clé, l'e-mail est « skipped » avec un motif explicite", async () => {
    const previousApi = process.env.RESEND_API_KEY;
    const previousFrom = process.env.NOTIFICATION_EMAIL_FROM;
    delete process.env.RESEND_API_KEY;
    delete process.env.NOTIFICATION_EMAIL_FROM;

    try {
      const result = await dispatchChannel(NOTIFICATION_CHANNELS.EMAIL, {
        to: "acheteur@example.com",
        title: "Titre",
        body: "Corps",
      });
      assert.equal(result.status, "skipped");
      assert.match(result.reason ?? "", /non configuré/);
      assert.equal(result.providerReference, undefined);
    } finally {
      if (previousApi !== undefined) process.env.RESEND_API_KEY = previousApi;
      if (previousFrom !== undefined) process.env.NOTIFICATION_EMAIL_FROM = previousFrom;
    }
  });

  it("sans webhook, le SMS et le push sont « skipped »", async () => {
    const sms = await dispatchChannel(NOTIFICATION_CHANNELS.SMS, {
      to: "+22890000000",
      title: "Titre",
      body: "Corps",
    });
    const push = await dispatchChannel(NOTIFICATION_CHANNELS.PUSH, {
      to: "user",
      title: "Titre",
      body: "Corps",
    });
    assert.equal(sms.status, "skipped");
    assert.equal(push.status, "skipped");
  });

  it("l'état des canaux décrit la réalité", () => {
    const status = describeChannels();
    assert.equal(status.length, 4);
    const inApp = status.find((item) => item.channel === "in_app");
    assert.equal(inApp?.configured, true);
  });
});

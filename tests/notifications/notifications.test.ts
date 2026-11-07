import test from "node:test";
import assert from "node:assert/strict";

import {
  ALL_NOTIFICATION_EVENTS,
  RETENTION_FLOOR_DAYS,
  findNotificationEvent,
  listNotificationEventKeys,
} from "../../app/lib/notifications/catalog";
import { resolveNotificationRule } from "../../app/lib/notifications/rules";
import {
  NotificationRuleError,
  applyUserChannelPreferences,
  assertRuleModifiable,
  canUserDisableChannel,
  isChannelSupported,
} from "../../app/lib/notifications/guards";
import { evaluateQuota } from "../../app/lib/notifications/quotas";
import { buildGroupedCopy, groupingKey, shouldGroup } from "../../app/lib/notifications/grouping";
import { renderNotification, safeDeepLink } from "../../app/lib/notifications/render";
import { canPurge, computeExpireAt, isExpired } from "../../app/lib/notifications/expiry";

/**
 * NOTIFICATIONS – fondation (P0).
 *
 * Ces tests protègent les règles qui ne doivent JAMAIS pouvoir être cassées :
 * événements critiques intouchables, quotas, regroupement, pas de contenu de
 * chat, conservation planchée.
 */

test("catalogue : clés uniques et immuables, personnes informées", () => {
  const keys = listNotificationEventKeys();
  assert.equal(new Set(keys).size, keys.length, "aucune clé en double");
  assert.ok(keys.includes("order.shipped"));
  assert.ok(keys.includes("payment.completed"));
  assert.ok(keys.includes("chat.message_received"));
  for (const event of ALL_NOTIFICATION_EVENTS) {
    assert.ok(event.audiences.length > 0, `${event.key} doit avoir une audience`);
    assert.ok(event.channels.length > 0, `${event.key} doit avoir au moins un canal`);
  }
});

test("catalogue : les événements critiques sont in_app + push au minimum", () => {
  for (const event of ALL_NOTIFICATION_EVENTS.filter((item) => item.level === "critical")) {
    assert.ok(event.channels.includes("in_app"), `${event.key} doit garder la cloche`);
    assert.ok(event.channels.includes("push"), `${event.key} doit garder le push`);
    assert.ok(
      event.retentionDays >= RETENTION_FLOOR_DAYS.critical,
      `${event.key} doit conserver au moins 365 jours`,
    );
  }
});

test("règles : une surcharge admin ne peut PAS toucher un événement critique", () => {
  const rule = resolveNotificationRule("payment.completed", {
    eventKey: "payment.completed",
    channels: ["in_app"],
    retentionDays: 1,
    isEnabled: false,
  });

  assert.ok(rule);
  assert.equal(rule.locked, true);
  assert.equal(rule.isEnabled, true);
  assert.equal(rule.retentionDays, 365);
  assert.ok(rule.channels.includes("push"));
});

test("règles : le transactionnel garde la cloche et une conservation plancher", () => {
  const rule = resolveNotificationRule("order.shipped", {
    eventKey: "order.shipped",
    retentionDays: 1,
    isEnabled: false,
  });

  assert.ok(rule);
  assert.equal(rule.retentionDays, RETENTION_FLOOR_DAYS.transactional);
  assert.equal(rule.isEnabled, true, "une trace de commande ne se coupe pas");
});

test("règles : le marketing est réellement configurable", () => {
  const rule = resolveNotificationRule("promo.started", {
    eventKey: "promo.started",
    channels: ["in_app"],
    retentionDays: 3,
    isEnabled: false,
  });

  assert.ok(rule);
  assert.equal(rule.isEnabled, false);
  assert.deepEqual(rule.channels, ["in_app"]);
  assert.equal(rule.retentionDays, 3);
});

test("règles : événement inconnu ⇒ aucune règle (donc aucune notification)", () => {
  assert.equal(resolveNotificationRule("inconnu.total"), null);
  assert.equal(findNotificationEvent("inconnu.total"), null);
});

test("gardes : modification d'un événement critique refusée (code critical_locked)", () => {
  assert.throws(() => assertRuleModifiable("security.new_login"), (error: unknown) => {
    return error instanceof NotificationRuleError && error.code === "critical_locked";
  });
  assert.doesNotThrow(() => assertRuleModifiable("promo.started"));
});

test("gardes : l'utilisateur ne peut pas couper un canal critique", () => {
  assert.equal(canUserDisableChannel("critical", "push"), false);
  assert.equal(canUserDisableChannel("critical", "in_app"), false);
  assert.equal(canUserDisableChannel("transactional", "in_app"), false);
  assert.equal(canUserDisableChannel("transactional", "push"), true);
  assert.equal(canUserDisableChannel("marketing", "push"), true);

  const kept = applyUserChannelPreferences("critical", ["in_app", "push", "email"], {
    push: false,
    email: false,
    in_app: false,
  });
  assert.ok(kept.includes("in_app"));
  assert.ok(kept.includes("push"));

  assert.equal(isChannelSupported("sms"), false);
});

test("quotas : un événement critique n'est jamais limité", () => {
  const decision = evaluateQuota({
    category: "payment",
    level: "critical",
    state: { countLastHour: 999, countLastDay: 9999, lastSentAt: new Date().toISOString() },
  });
  assert.equal(decision.allowed, true);
});

test("quotas : le marketing est différé au-delà du quota journalier", () => {
  const decision = evaluateQuota({
    category: "promotions",
    level: "marketing",
    state: { countLastHour: 0, countLastDay: 2 },
  });
  assert.equal(decision.allowed, false);
  assert.equal(decision.defer, true);
  assert.equal(decision.reason, "day");
});

test("quotas : espacement minimum respecté (nouveaux produits)", () => {
  const now = new Date("2026-01-01T12:00:00.000Z");
  const decision = evaluateQuota({
    category: "followed_sellers",
    level: "marketing",
    state: { countLastHour: 1, countLastDay: 1, lastSentAt: "2026-01-01T11:30:00.000Z" },
    now,
  });
  assert.equal(decision.allowed, false);
  assert.equal(decision.reason, "gap");
});

test("quotas : une commande passe même avec plusieurs notifications dans l'heure", () => {
  const decision = evaluateQuota({
    category: "commerce",
    level: "transactional",
    state: { countLastHour: 5, countLastDay: 12 },
  });
  assert.equal(decision.allowed, true);
});

test("regroupement : 3 produits suivis deviennent UNE notification", () => {
  assert.equal(shouldGroup(2), false);
  assert.equal(shouldGroup(3), true);

  const copy = buildGroupedCopy("product.new_from_followed_seller", 12);
  assert.match(copy.body, /12 nouveaux produits/);

  const chat = buildGroupedCopy("chat.message_received", 4);
  assert.match(chat.body, /4 nouveaux messages/);
});

test("regroupement : clé par événement, suffixe optionnel pour le chat", () => {
  assert.equal(groupingKey("promo.started"), "promo");
  assert.equal(groupingKey("chat.message_received", { groupSuffix: "conv-1" }), "chat:conv-1");
  assert.equal(groupingKey("order.shipped"), null);
});

test("rendu : le contenu d'un message de chat n'apparaît JAMAIS", () => {
  const notification = renderNotification("chat.message_received", {
    sellerName: "Awa",
    message: "Voici mon numéro 0700000000, payez en dehors de l'app",
    imageUrl: "https://cdn.example.com/a.jpg",
  });

  assert.equal(notification.title, "Message de Awa");
  assert.doesNotMatch(notification.body, /0700000000/);
  assert.doesNotMatch(notification.body, /payez/);
  assert.equal(notification.imageUrl, null, "aucune image pour le chat");
});

test("rendu : un paiement n'affiche ni montant ni image", () => {
  const notification = renderNotification("payment.completed", {
    amount: "125000",
    imageUrl: "https://cdn.example.com/produit.jpg",
  });

  assert.equal(notification.imageUrl, null);
  assert.doesNotMatch(notification.body, /125000/);
});

test("rendu : image https acceptée pour un produit, http refusé", () => {
  const ok = renderNotification("product.new_from_followed_seller", {
    productName: "Meuble Salon",
    sellerName: "Awa Store",
    imageUrl: "https://cdn.ibxpress.com/p.jpg",
  });
  assert.match(ok.body, /Meuble Salon/);
  assert.equal(ok.imageUrl, "https://cdn.ibxpress.com/p.jpg");

  const bad = renderNotification("product.price_dropped", {
    productName: "Chaise",
    imageUrl: "http://cdn.ibxpress.com/p.jpg",
  });
  assert.equal(bad.imageUrl, null);
});

test("rendu : lien profond filtré (aucune URL externe, aucun javascript:)", () => {
  assert.equal(safeDeepLink("/orders/abc-123"), "/orders/abc-123");
  assert.equal(safeDeepLink("https://evil.example.com"), null);
  assert.equal(safeDeepLink("javascript:alert(1)"), null);

  const notification = renderNotification("order.shipped", { deepLink: "https://evil.example.com" });
  assert.equal(notification.deepLink, null);
});

test("rendu : événement inconnu ⇒ texte générique marqué `generic`", () => {
  const notification = renderNotification("evenement.inexistant");
  assert.equal(notification.generic, true);
  assert.equal(notification.imageUrl, null);
});

test("cycle de vie : expiration plancher pour le critique", () => {
  const now = new Date("2026-01-01T00:00:00.000Z");

  const critical = computeExpireAt("critical", 1, now);
  const criticalDays = (Date.parse(critical) - now.getTime()) / (24 * 3600 * 1000);
  assert.equal(criticalDays, RETENTION_FLOOR_DAYS.critical);

  const marketing = computeExpireAt("marketing", 7, now);
  const marketingDays = (Date.parse(marketing) - now.getTime()) / (24 * 3600 * 1000);
  assert.equal(marketingDays, 7);

  assert.equal(isExpired("2025-12-31T00:00:00.000Z", now), true);
});

test("cycle de vie : une notification critique récente n'est jamais purgée", () => {
  const now = new Date("2026-01-01T00:00:00.000Z");

  assert.equal(
    canPurge(
      { priority: "critical", createdAt: "2025-12-01T00:00:00.000Z", expireAt: "2025-12-02T00:00:00.000Z" },
      now,
    ),
    false,
  );

  assert.equal(
    canPurge(
      { priority: "normal", createdAt: "2025-11-01T00:00:00.000Z", expireAt: "2025-11-08T00:00:00.000Z" },
      now,
    ),
    true,
  );

  assert.equal(
    canPurge(
      {
        priority: "normal",
        createdAt: "2025-12-20T00:00:00.000Z",
        expireAt: "2025-12-21T00:00:00.000Z",
        deletedAt: "2025-11-25T00:00:00.000Z",
      },
      now,
    ),
    true,
    "supprimée par l'utilisateur depuis plus de 30 jours",
  );
});


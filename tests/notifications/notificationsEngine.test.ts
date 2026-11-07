import test from "node:test";
import assert from "node:assert/strict";

import { planNotifications } from "../../app/lib/notifications/dispatchPlan";
import {
  CLOCHE_MAX_PAGE_SIZE,
  clampLimit,
  decodeCursor,
  encodeCursor,
  normalizeCategory,
} from "../../app/lib/notifications/cloche";
import { buildRuleViews, parseRulePatch } from "../../app/lib/notifications/admin";
import {
  buildDigest,
  digestKeyFor,
  groupByCategory,
  shouldSendDigest,
} from "../../app/lib/notifications/digest";
import {
  canAutoArchive,
  clampConversationLimit,
  clampMessageLimit,
  conversationRetentionDays,
  encodeConversationCursor,
  mergeUnique,
  parseCursor,
} from "../../app/lib/chat/pagination";

/**
 * NOTIFICATIONS – moteur (P2, P3, P4, P5, P7).
 * Tests PURS : aucun réseau, aucune base.
 */

const BUYER = { userId: "11111111-1111-1111-1111-111111111111", audience: "buyer" as const };
const NOW = new Date("2026-03-10T12:00:00.000Z");

test("plan : une commande produit exactement cloche + push", () => {
  const plan = planNotifications({
    eventKey: "order.shipped",
    recipients: [BUYER],
    params: { productName: "Meuble", deepLink: "/orders/abc" },
    now: NOW,
  });

  assert.equal(plan.jobs.length, 1);
  assert.deepEqual(plan.jobs[0].channels, ["in_app", "push"]);
  assert.equal(plan.jobs[0].deepLink, "/orders/abc");
  assert.equal(plan.jobs[0].locked, false);
});

test("plan : un événement critique garde la cloche même si l'utilisateur coupe tout", () => {
  const plan = planNotifications({
    eventKey: "payment.completed",
    recipients: [{ ...BUYER, preferences: { in_app: false, push: false, email: false } }],
    now: NOW,
  });

  assert.equal(plan.jobs.length, 1);
  assert.ok(plan.jobs[0].channels.includes("in_app"));
  assert.ok(plan.jobs[0].channels.includes("push"));
  assert.equal(plan.jobs[0].locked, true);
});

test("plan : le marketing désactivé en base est ignoré", () => {
  const plan = planNotifications({
    eventKey: "promo.started",
    recipients: [BUYER],
    ruleOverrides: [{ eventKey: "promo.started", isEnabled: false }],
    now: NOW,
  });

  assert.equal(plan.jobs.length, 0);
  assert.equal(plan.skipped[0]?.reason, "disabled");
});

test("plan : au-delà du quota, la notification est différée (pas perdue)", () => {
  const plan = planNotifications({
    eventKey: "promo.started",
    recipients: [{ ...BUYER, quota: { countLastHour: 5, countLastDay: 5 } }],
    now: NOW,
  });

  assert.equal(plan.jobs.length, 0);
  assert.equal(plan.deferred.length, 1);
});

test("plan : 4 nouveaux produits deviennent UN seul message", () => {
  const plan = planNotifications({
    eventKey: "product.new_from_followed_seller",
    recipients: [BUYER],
    occurrences: 4,
    now: NOW,
  });

  assert.equal(plan.jobs.length, 1);
  assert.equal(plan.jobs[0].grouped, true);
  assert.match(plan.jobs[0].body, /4 nouveaux produits/);
});

test("cloche : curseur stable, limite bornée, catégorie validée", () => {
  const cursor = encodeCursor("2026-03-10T12:00:00.000Z", "abc");
  assert.equal(cursor, "2026-03-10T12:00:00.000Z|abc");
  assert.deepEqual(decodeCursor(cursor), { createdAt: "2026-03-10T12:00:00.000Z", id: "abc" });
  assert.equal(decodeCursor("invalide"), null);

  assert.equal(clampLimit(0), 20);
  assert.equal(clampLimit(999), CLOCHE_MAX_PAGE_SIZE);
  assert.equal(normalizeCategory("payment"), "payment");
  assert.equal(normalizeCategory("inconnue"), null);
});

test("admin : validation pure des modifications de règle", () => {
  const good = parseRulePatch({
    channels: ["in_app", "push", "sms"],
    retentionDays: 15,
    isEnabled: true,
  });
  assert.equal(good.ok, true);
  assert.deepEqual(good.value.channels, ["in_app", "push"], "SMS non supporté, retiré");

  assert.equal(parseRulePatch({ retentionDays: 0 }).ok, false);
  assert.equal(parseRulePatch({ retentionDays: 5000 }).ok, false);
  assert.equal(parseRulePatch({ isEnabled: "oui" }).ok, false);
  assert.equal(parseRulePatch({}).ok, false);
});

test("admin : le catalogue expose les événements verrouillés", () => {
  const views = buildRuleViews([]);
  const payment = views.find((item) => item.eventKey === "payment.completed");
  const promo = views.find((item) => item.eventKey === "promo.started");

  assert.equal(payment?.locked, true);
  assert.equal(promo?.locked, false);
  assert.ok(views.length > 40, "le catalogue doit rester complet");
});

test("digest : un seul envoi par jour, après l'heure prévue", () => {
  const candidates = [
    {
      eventKey: "promo.started",
      category: "promotions",
      title: "Promo",
      createdAt: NOW.toISOString(),
    },
  ];

  assert.equal(shouldSendDigest({ lastSentOn: "2026-03-10", candidates, now: NOW }).send, false);
  assert.equal(
    shouldSendDigest({ lastSentOn: null, candidates, now: new Date("2026-03-10T09:00:00") }).send,
    false,
  );
  assert.equal(
    shouldSendDigest({ lastSentOn: null, candidates, now: new Date("2026-03-10T19:00:00") }).send,
    true,
  );
  assert.equal(shouldSendDigest({ lastSentOn: null, candidates: [], now: NOW }).send, false);

  assert.equal(digestKeyFor("Promotions"), "digest:promotions");
  assert.match(buildDigest(candidates).title, /Promotions/);
  assert.equal(groupByCategory(candidates).get("promotions")?.length, 1);
});

test("chat : pagination 20 conversations / 50 messages, curseurs sûrs", () => {
  assert.equal(clampConversationLimit(undefined), 20);
  assert.equal(clampConversationLimit(500), 40);
  assert.equal(clampMessageLimit(undefined), 50);
  assert.equal(clampMessageLimit(500), 100);

  const cursor = encodeConversationCursor("2026-03-10T12:00:00.000Z", "c1");
  assert.deepEqual(parseCursor(cursor), { at: "2026-03-10T12:00:00.000Z", id: "c1" });
  assert.equal(parseCursor("n'importe quoi"), null);

  assert.deepEqual(
    mergeUnique([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }]).map((item) => item.id),
    ["a", "b", "c"],
  );
});

test("chat : une conversation de commande n'est jamais archivée automatiquement", () => {
  const old = "2025-01-01T00:00:00.000Z";

  assert.equal(canAutoArchive({ last_message_at: old }, NOW), true);
  assert.equal(canAutoArchive({ last_message_at: old, order_id: "order-1" }, NOW), false);
  assert.equal(conversationRetentionDays({ order_id: "order-1" }), 365);
  assert.ok(conversationRetentionDays({}) > 365);
});


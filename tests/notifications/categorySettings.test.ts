/**
 * IBXpress – E11 : réglages administrateur par catégorie × canal.
 *
 * Ces tests garantissent deux choses :
 *   1. l'administration ne peut pas cacher un PAIEMENT ou une alerte de SÉCURITÉ ;
 *   2. le réglage global est réellement APPLIQUÉ par le moteur (pas décoratif).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CATEGORY_CHANNEL_DEFAULTS,
  applyCategoryGate,
  isProtectedCategory,
  listCategorySettings,
  resolveCategorySetting,
  validateCategoryPatch,
} from "../../app/lib/notifications/categorySettings";
import { planNotifications } from "../../app/lib/notifications/dispatchPlan";

test("E11 · paiement et sécurité sont protégées", () => {
  assert.equal(isProtectedCategory("payment"), true);
  assert.equal(isProtectedCategory("security"), true);
  assert.equal(isProtectedCategory("promotions"), false);
});

test("E11 · une tentative de couper la cloche/la push sur une catégorie protégée est refusée", () => {
  const current = CATEGORY_CHANNEL_DEFAULTS.payment;

  const noPush = validateCategoryPatch("payment", { push: false }, current);
  assert.equal(noPush.ok, false);
  assert.ok(noPush.errors.some((error) => /push/i.test(error)));

  const noInApp = validateCategoryPatch("security", { in_app: false }, current);
  assert.equal(noInApp.ok, false);

  /* L'e-mail, lui, reste réglable. */
  const emailOnly = validateCategoryPatch("payment", { email: false }, current);
  assert.equal(emailOnly.ok, true);
});

test("E11 · même forcée en base, la protection reste appliquée à la lecture", () => {
  const settings = { payment: { in_app: false, push: false, email: false } };
  const resolved = resolveCategorySetting("payment", settings);
  assert.equal(resolved.in_app, true);
  assert.equal(resolved.push, true);
  /* L'e-mail n'est pas protégé : le réglage est respecté. */
  assert.equal(resolved.email, false);
});

test("E11 · tout couper est interdit hors marketing", () => {
  const allOff = { in_app: false, push: false, email: false };

  const commerce = validateCategoryPatch("commerce", allOff, CATEGORY_CHANNEL_DEFAULTS.commerce);
  assert.equal(commerce.ok, false);
  assert.ok(commerce.errors.some((error) => /au moins un canal/i.test(error)));

  const promo = validateCategoryPatch("promotions", allOff, CATEGORY_CHANNEL_DEFAULTS.promotions);
  assert.equal(promo.ok, true);
});

test("E11 · le filtre global retire bien un canal", () => {
  const settings = { recommendations: { in_app: true, push: false, email: false } };
  const channels = applyCategoryGate(
    "recommendations",
    ["in_app", "push"],
    settings,
  );
  assert.deepEqual(channels, ["in_app"]);
});

test("E11 · catégorie inconnue refusée", () => {
  const result = validateCategoryPatch("inconnue", { push: false }, CATEGORY_CHANNEL_DEFAULTS.commerce);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => /inconnue/i.test(error)));
});

test("E11 · les 12 catégories sont exposées à l'administration", () => {
  const rows = listCategorySettings(null);
  assert.equal(rows.length, 12);
  assert.ok(rows.some((row) => row.category === "payment" && row.protected));
  assert.ok(rows.some((row) => row.category === "promotions" && !row.protected));
});

test("E11 · le MOTEUR applique le réglage global (le panneau n'est pas décoratif)", () => {
  const recipients: Array<{ userId: string; audience: "buyer" }> = [
    { userId: "u1", audience: "buyer" },
  ];

  const open = planNotifications({
    eventKey: "order.created",
    recipients,
    params: { orderShort: "ABCD1234" },
  });
  assert.ok(open.jobs.length > 0);
  assert.ok(open.jobs[0].channels.includes("push"));

  /* Cloche conservée, push coupée globalement → aucune push planifiée. */
  const gated = planNotifications({
    eventKey: "order.created",
    recipients,
    params: { orderShort: "ABCD1234" },
    categorySettings: { commerce: { in_app: true, push: false, email: false } },
  });
  assert.equal(gated.jobs.length, 1);
  assert.deepEqual(gated.jobs[0].channels, ["in_app"]);

  /* Tout est coupé → aucun envoi, et la raison est explicite. */
  const blocked = planNotifications({
    eventKey: "order.created",
    recipients,
    params: { orderShort: "ABCD1234" },
    categorySettings: { commerce: { in_app: false, push: false, email: false } },
  });
  assert.equal(blocked.jobs.length, 0);
  assert.equal(blocked.skipped[0]?.reason, "category_disabled");
});

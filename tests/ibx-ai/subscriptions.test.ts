import assert from "node:assert/strict";
import { test } from "node:test";

import {
  EMPTY_ENTITLEMENTS,
  entitlementsForPlan,
  effectiveStatus,
  hasFeature,
  isInGrace,
  normalizeEntitlements,
  resolveAccess,
} from "../../app/lib/ibx-ai/subscriptions/entitlements";
import { validatePlanInput } from "../../app/lib/ibx-ai/subscriptions/plansService";
import type { IbxAiPlan, IbxAiSubscription } from "../../app/lib/ibx-ai/subscriptions/types";

/**
 * IBXpress – IBX AI : droits d'accès et validation des plans (phase 1).
 *
 * Ces tests portent sur les modules PURS : aucune base, aucun réseau. Ils
 * garantissent les règles annoncées : plan inactif = aucun droit, grâce bornée,
 * abonnement expiré = accès coupé, saisie admin validée avant écriture.
 */

const NOW = new Date("2026-06-15T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

function plan(overrides: Partial<IbxAiPlan> = {}): IbxAiPlan {
  return {
    id: "plan-1",
    code: "essentiel",
    name: "Essentiel",
    description: null,
    priceXofMonth: 3000,
    priceXofYear: 30000,
    monthlyCredits: 300,
    dailyRequestLimit: 40,
    graceDays: 3,
    durationDays: 30,
    features: { ...EMPTY_ENTITLEMENTS, chat: true, product_draft: true },
    displayOrder: 20,
    isActive: true,
    isDefaultFree: false,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function subscription(overrides: Partial<IbxAiSubscription> = {}): IbxAiSubscription {
  return {
    id: "sub-1",
    userId: "user-1",
    planId: "plan-1",
    status: "active",
    startedAt: new Date(NOW.getTime() - 10 * DAY).toISOString(),
    currentPeriodEnd: new Date(NOW.getTime() + 20 * DAY).toISOString(),
    nextRenewalAt: null,
    graceUntil: null,
    cancelledAt: null,
    endedAt: null,
    source: "admin",
    activatedBy: null,
    notes: null,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

test("normalizeEntitlements n'ouvre que les clés connues explicitement vraies", () => {
  const entitlements = normalizeEntitlements({
    chat: true,
    image_generate: "true",
    inconnu: true,
    product_publish: 1,
  });

  assert.equal(entitlements.chat, true);
  // Une valeur non booléenne ne doit JAMAIS ouvrir un droit.
  assert.equal(entitlements.image_generate, false);
  assert.equal(entitlements.product_publish, false);
  assert.equal(entitlements.invoices, false);
  assert.equal("inconnu" in entitlements, false);
});

test("un plan absent ou inactif ne délivre aucun droit", () => {
  assert.deepEqual(entitlementsForPlan(null), EMPTY_ENTITLEMENTS);
  assert.equal(hasFeature(plan({ isActive: false }), "chat"), false);
  assert.equal(hasFeature(null, "chat"), false);
  assert.equal(hasFeature(plan(), "chat"), true);
  assert.equal(hasFeature(plan(), "invoices"), false);
});

test("statut effectif : cas de base", () => {
  assert.equal(effectiveStatus(null, null, NOW), "none");
  assert.equal(effectiveStatus(subscription({ status: "paused" }), plan(), NOW), "paused");
  assert.equal(effectiveStatus(subscription({ status: "cancelled" }), plan(), NOW), "cancelled");
  assert.equal(effectiveStatus(subscription({ status: "expired" }), plan(), NOW), "expired");
  // Sans échéance (plan gratuit) : toujours actif.
  assert.equal(effectiveStatus(subscription({ currentPeriodEnd: null }), plan(), NOW), "active");
  // Échéance future.
  assert.equal(effectiveStatus(subscription(), plan(), NOW), "active");
});

test("statut effectif : échéance, grâce puis expiration", () => {
  const ended = subscription({
    currentPeriodEnd: new Date(NOW.getTime() - 1 * DAY).toISOString(),
  });

  // Plan avec 3 jours de grâce : accès conservé (past_due).
  assert.equal(effectiveStatus(ended, plan({ graceDays: 3 }), NOW), "past_due");
  assert.equal(isInGrace(ended, plan({ graceDays: 3 }), NOW), true);

  // Plan sans grâce : coupé immédiatement.
  assert.equal(effectiveStatus(ended, plan({ graceDays: 0 }), NOW), "expired");

  // Au-delà de la grâce.
  const old = subscription({
    currentPeriodEnd: new Date(NOW.getTime() - 10 * DAY).toISOString(),
  });
  assert.equal(effectiveStatus(old, plan({ graceDays: 3 }), NOW), "expired");
  assert.equal(isInGrace(old, plan({ graceDays: 3 }), NOW), false);
});

test("resolveAccess coupe les droits dès l'expiration", () => {
  const active = resolveAccess(plan(), subscription(), NOW);
  assert.equal(active.hasAccess, true);
  assert.equal(active.status, "active");
  assert.equal(active.inGrace, false);
  assert.equal(active.isFreePlan, false);
  assert.equal(active.entitlements.chat, true);

  const expired = resolveAccess(
    plan({ graceDays: 0 }),
    subscription({ currentPeriodEnd: new Date(NOW.getTime() - DAY).toISOString() }),
    NOW,
  );
  assert.equal(expired.hasAccess, false);
  assert.equal(expired.status, "expired");
  assert.equal(expired.entitlements.chat, false);

  const grace = resolveAccess(
    plan({ graceDays: 3 }),
    subscription({ currentPeriodEnd: new Date(NOW.getTime() - DAY).toISOString() }),
    NOW,
  );
  assert.equal(grace.hasAccess, true);
  assert.equal(grace.inGrace, true);

  // Plan désactivé : aucun accès, même avec un abonnement actif.
  const disabledPlan = resolveAccess(plan({ isActive: false }), subscription(), NOW);
  assert.equal(disabledPlan.hasAccess, false);
  assert.equal(disabledPlan.plan, null);

  // Plan gratuit (prix 0).
  const free = resolveAccess(
    plan({ priceXofMonth: 0 }),
    subscription({ currentPeriodEnd: null }),
    NOW,
  );
  assert.equal(free.isFreePlan, true);
  assert.equal(free.hasAccess, true);
});

test("validatePlanInput accepte une saisie correcte et applique les valeurs par défaut", () => {
  const result = validatePlanInput({
    code: "essentiel",
    name: "Essentiel",
    priceXofMonth: 3000,
    monthlyCredits: 300,
    displayOrder: 20,
    features: { chat: true },
  });

  assert.equal(result.ok, true);
  assert.equal(result.value?.code, "essentiel");
  assert.equal(result.value?.priceXofMonth, 3000);
  assert.equal(result.value?.graceDays, 0);
  assert.equal(result.value?.dailyRequestLimit, 0);
  assert.equal(result.value?.isActive, true);
  assert.equal(result.value?.isDefaultFree, false);
  assert.equal(result.value?.features.chat, true);
});

test("validatePlanInput refuse les saisies invalides (aucune écriture partielle)", () => {
  assert.equal(validatePlanInput({ code: "Essentiel Pro!", name: "Essentiel" }).ok, false);
  assert.equal(validatePlanInput({ code: "essentiel", name: "E" }).ok, false);
  assert.equal(validatePlanInput({ code: "essentiel", name: "Essentiel", priceXofMonth: -5 }).ok, false);
  assert.equal(validatePlanInput({ code: "essentiel", name: "Essentiel", graceDays: 500 }).ok, false);
  assert.equal(validatePlanInput({ code: "essentiel", name: "Essentiel", monthlyCredits: 12.5 }).ok, false);

  // Un refus ne renvoie jamais de valeur partielle à écrire.
  assert.equal(validatePlanInput({ code: "X", name: "Essentiel" }).value, null);
});


/**
 * IBX AI – anti-doublon des notifications.
 *
 * La règle métier : un même évènement IBX AI ne notifie une personne qu'une
 * seule fois par fenêtre (24 h). Cela évite le harcèlement et les boucles.
 * Le module est testé sans base : seule la garde mémoire est exercée.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  resetIbxAiNotificationState,
  shouldNotifyIbxAi,
} from "../../app/lib/ibx-ai/notify";

test("une première notification passe", () => {
  resetIbxAiNotificationState();
  assert.equal(shouldNotifyIbxAi("user-1", "purchase", 1_000), true);
});

test("le même évènement ne repasse pas dans les 24 h", () => {
  resetIbxAiNotificationState();
  assert.equal(shouldNotifyIbxAi("user-1", "purchase", 1_000), true);
  assert.equal(shouldNotifyIbxAi("user-1", "purchase", 2_000), false);
  assert.equal(shouldNotifyIbxAi("user-1", "purchase", 1_000 + 60_000), false);
});

test("après la fenêtre de 24 h, la notification repasse", () => {
  resetIbxAiNotificationState();
  const start = 1_000;
  assert.equal(shouldNotifyIbxAi("user-1", "credits_exhausted", start), true);
  assert.equal(
    shouldNotifyIbxAi("user-1", "credits_exhausted", start + 24 * 60 * 60 * 1000 + 1),
    true,
  );
});

test("deux évènements différents pour la même personne sont indépendants", () => {
  resetIbxAiNotificationState();
  assert.equal(shouldNotifyIbxAi("user-1", "purchase", 1_000), true);
  assert.equal(shouldNotifyIbxAi("user-1", "quota_reached", 1_000), true);
});

test("deux personnes différentes sont indépendantes", () => {
  resetIbxAiNotificationState();
  assert.equal(shouldNotifyIbxAi("user-1", "purchase", 1_000), true);
  assert.equal(shouldNotifyIbxAi("user-2", "purchase", 1_000), true);
});

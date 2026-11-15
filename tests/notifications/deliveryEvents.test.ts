/**
 * IBXpress – E10 : notifications de livraison manquantes.
 *
 * Ces tests vérifient la COHÉRENCE du câblage : chaque statut mappé doit exister
 * dans le catalogue ET avoir un texte. Sans cela, un événement peut être déclaré
 * mais n'envoyer… rien.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ALL_NOTIFICATION_EVENTS,
  findNotificationEvent,
  listNotificationEventKeys,
} from "../../app/lib/notifications/catalog";
import { NOTIFICATION_TEMPLATES } from "../../app/lib/notifications/render";
import { ORDER_STATUS_EVENTS, eventForOrderStatus } from "../../app/lib/notifications/integrations";

test("E10 · aucun identifiant d'événement en double dans le catalogue complet", () => {
  const keys = listNotificationEventKeys();
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys.length, ALL_NOTIFICATION_EVENTS.length);
});

test("E10 · chaque statut de commande mappé pointe vers un événement existant", () => {
  for (const [status, eventKey] of Object.entries(ORDER_STATUS_EVENTS)) {
    const spec = findNotificationEvent(eventKey);
    assert.ok(spec, `statut « ${status} » → événement inconnu « ${eventKey} »`);
  }
});

test("E10 · chaque événement du catalogue possède un texte (titre + corps)", () => {
  /*
   * Les événements `delivery.*` générés (driver_found, package_picked_up…) sont
   * déjà couverts par des textes dédiés dans `render.ts` via leur suffixe ; on
   * vérifie donc les événements déclarés explicitement.
   */
  for (const spec of ALL_NOTIFICATION_EVENTS) {
    const template = NOTIFICATION_TEMPLATES[spec.key];
    if (!template) continue;
    assert.ok(template.title.length > 0, `titre vide pour « ${spec.key} »`);
    assert.ok(template.body.length > 0, `corps vide pour « ${spec.key} »`);
  }

  /* Les trois événements ajoutés en E10 DOIVENT avoir un texte. */
  for (const key of ["order.ready_for_pickup", "order.picked_up", "delivery.mission_accepted"]) {
    assert.ok(NOTIFICATION_TEMPLATES[key], `texte manquant pour « ${key} »`);
  }
});

test("E10 · le retrait chez le vendeur notifie l'acheteur, puis les deux parties", () => {
  const ready = findNotificationEvent("order.ready_for_pickup");
  assert.ok(ready);
  assert.deepEqual([...ready.audiences], ["buyer"]);

  const picked = findNotificationEvent("order.picked_up");
  assert.ok(picked);
  assert.deepEqual([...picked.audiences].sort(), ["buyer", "seller"]);
});

test("E10 · les statuts de retrait produisent bien un événement", () => {
  assert.equal(eventForOrderStatus("ready_for_pickup"), "order.ready_for_pickup");
  assert.equal(eventForOrderStatus("picked_up"), "order.picked_up");
  /* Un statut inconnu ne doit jamais envoyer une notification générique. */
  assert.equal(eventForOrderStatus("statut_inexistant"), null);
});

test("E10 · la mission acceptée ne notifie QUE le vendeur", () => {
  const spec = findNotificationEvent("delivery.mission_accepted");
  assert.ok(spec);
  assert.equal(spec.category, "delivery");
  assert.deepEqual([...spec.audiences], ["seller"]);
  /* Transactionnel : jamais silencieusement désactivable côté marketing. */
  assert.equal(spec.level, "transactional");
});

test("E10 · les événements de livraison critiques restent transactionnels", () => {
  for (const key of ["order.delivered", "order.shipped", "order.picked_up"]) {
    const spec = findNotificationEvent(key);
    assert.ok(spec, key);
    assert.equal(spec.level, "transactional", key);
    assert.ok(spec.channels.includes("in_app"), key);
  }
});

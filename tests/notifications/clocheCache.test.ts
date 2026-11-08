import test from "node:test";
import assert from "node:assert/strict";

import {
  CLOCHE_CACHE_TTL_MS,
  clocheCacheKey,
  clocheChanged,
  describeClocheCacheAge,
  isClocheCacheFresh,
  mergeClocheItems,
  type ClocheItemView,
  type ClochePageView,
} from "../../app/lib/notifications/clocheClient";
import {
  androidChannelForCategory,
  expoPriorityForCategory,
} from "../../app/lib/delivery/channels";
import { PREVIEW_MAX_CHARS, safePreview } from "../../app/lib/notifications/render";

/**
 * CLOCHE (Phase 4) et PUSH (Phase 2) — fonctions PURES.
 * Aucun réseau, aucune base, aucun navigateur.
 */

function item(id: string, isRead = false): ClocheItemView {
  return {
    id,
    eventKey: "order.shipped",
    category: "commerce",
    title: `Notification ${id}`,
    body: "Corps",
    imageUrl: null,
    deepLink: "/orders",
    isRead,
    priority: "high",
    createdAt: "2026-03-10T12:00:00.000Z",
    expireAt: null,
  };
}

function page(ids: string[], unread = 0, cursor: string | null = null): ClochePageView {
  return { items: ids.map((id) => item(id)), nextCursor: cursor, unread };
}

test("cloche : le cache expire (60 s) et reste lié au compte", () => {
  const now = 1_000_000;

  assert.equal(isClocheCacheFresh(now - 10_000, now), true);
  assert.equal(isClocheCacheFresh(now - CLOCHE_CACHE_TTL_MS, now), true, "limite incluse");
  assert.equal(isClocheCacheFresh(now - CLOCHE_CACHE_TTL_MS - 1, now), false, "trop ancien");
  assert.equal(isClocheCacheFresh(now + 5_000, now), false, "date dans le futur ⇒ ignorée");
  assert.equal(isClocheCacheFresh(null, now), false);
  assert.equal(isClocheCacheFresh("pas une date", now), false);

  assert.equal(clocheCacheKey("user-1"), "ibx_cloche_v1_user-1");
  assert.notEqual(clocheCacheKey("user-1"), clocheCacheKey("user-2"));
  assert.equal(clocheCacheKey(null), "ibx_cloche_v1_anonyme");
});

test("cloche : fusion sans doublon et ordre conservé", () => {
  const merged = mergeClocheItems([item("a"), item("b")], [item("b"), item("c")]);
  assert.deepEqual(merged.map((row) => row.id), ["a", "b", "c"]);
  assert.deepEqual(mergeClocheItems([], []).length, 0);
});

test("cloche : aucun rendu inutile si rien n'a changé", () => {
  const first = page(["a", "b"], 2, "cursor-1");

  assert.equal(clocheChanged(null, first), true, "premier affichage");
  assert.equal(clocheChanged(first, page(["a", "b"], 2, "cursor-1")), false, "identique");
  assert.equal(clocheChanged(first, page(["a", "b"], 1, "cursor-1")), true, "compteur non lus");
  assert.equal(clocheChanged(first, page(["a", "b", "c"], 2, "cursor-1")), true, "nouvel élément");
  assert.equal(clocheChanged(first, page(["c", "a", "b"], 2, "cursor-1")), true, "ordre différent");

  const read = page(["a", "b"], 2, "cursor-1");
  read.items[0] = { ...read.items[0], isRead: true };
  assert.equal(clocheChanged(first, read), true, "état lu modifié");
});

test("cloche : âge du cache lisible", () => {
  const now = 5_000_000;
  assert.equal(describeClocheCacheAge(now, now), "à l'instant");
  assert.equal(describeClocheCacheAge(now - 60_000, now), "il y a 1 min");
  assert.equal(describeClocheCacheAge(now - 300_000, now), "il y a 5 min");
  assert.equal(describeClocheCacheAge(null, now), "");
});

test("push : le canal Android découle de la catégorie (jamais deviné au hasard)", () => {
  assert.equal(androidChannelForCategory("communication"), "messages_v2");
  assert.equal(androidChannelForCategory("support"), "messages_v2");
  assert.equal(androidChannelForCategory("promotions"), "marketing");
  assert.equal(androidChannelForCategory("recommendations"), "marketing");
  assert.equal(androidChannelForCategory("product_alerts"), "marketing");
  assert.equal(androidChannelForCategory("followed_sellers"), "marketing");
  assert.equal(androidChannelForCategory("commerce"), "default_v2");
  assert.equal(androidChannelForCategory("payment"), "default_v2");
  assert.equal(androidChannelForCategory("security"), "default_v2");
  assert.equal(androidChannelForCategory(null), "default_v2", "valeur inconnue ⇒ canal sûr");
});

test("push : priorité haute pour l'important (bannière), normale pour le marketing", () => {
  assert.equal(expoPriorityForCategory("commerce"), "high");
  assert.equal(expoPriorityForCategory("delivery"), "high");
  assert.equal(expoPriorityForCategory("payment"), "high");
  assert.equal(expoPriorityForCategory("security", "critical"), "high");
  assert.equal(expoPriorityForCategory("communication"), "high", "un message doit réveiller l'écran");
  assert.equal(expoPriorityForCategory("promotions"), "default");
  assert.equal(expoPriorityForCategory(undefined), "default");
});

test("push : aperçu du message borné à une ligne, jamais le texte entier", () => {
  assert.equal(safePreview("  Salut   le vendeur,\n\nvous avez du stock ?  "), "Salut le vendeur, vous avez du stock ?");
  assert.equal(safePreview(null), "");
  assert.equal(safePreview(undefined), "");

  const long = "a".repeat(PREVIEW_MAX_CHARS + 50);
  const out = safePreview(long);
  assert.equal(out.length, PREVIEW_MAX_CHARS);
  assert.ok(out.endsWith("…"), "un texte trop long est tronqué avec une ellipse");
});

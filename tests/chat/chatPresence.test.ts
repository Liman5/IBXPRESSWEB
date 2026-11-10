/**
 * Tests de la présence affichée dans l'en-tête du chat (fonction PURE).
 *
 * Exigence produit : montrer « En ligne » ou la DERNIÈRE activité réelle, au
 * lieu d'un badge technique. Aucune valeur inventée : sans date connue, on dit
 * « Hors ligne ».
 */

import test from "node:test";
import assert from "node:assert/strict";

import { formatPresence, ONLINE_WINDOW_MS } from "../../app/lib/chat/presence";

const NOW = new Date("2026-03-10T12:00:00.000Z");

test("sans date connue : jamais « en ligne »", () => {
  assert.deepEqual(formatPresence(null, NOW), { online: false, label: "Hors ligne" });
  assert.deepEqual(formatPresence(undefined, NOW), { online: false, label: "Hors ligne" });
  assert.deepEqual(formatPresence("pas une date", NOW), { online: false, label: "Hors ligne" });
});

test("lecture très récente : en ligne", () => {
  const justNow = new Date(NOW.getTime() - 20_000).toISOString();
  assert.deepEqual(formatPresence(justNow, NOW), { online: true, label: "En ligne" });
});

test("au-delà de la fenêtre : minutes écoulées", () => {
  const fiveMinutes = new Date(NOW.getTime() - 5 * 60_000).toISOString();
  assert.deepEqual(formatPresence(fiveMinutes, NOW), {
    online: false,
    label: "Vu il y a 5 min",
  });
});

test("la borne exacte de la fenêtre bascule hors ligne", () => {
  const atLimit = new Date(NOW.getTime() - ONLINE_WINDOW_MS).toISOString();
  const presence = formatPresence(atLimit, NOW);
  assert.equal(presence.online, false);
  assert.match(presence.label, /^Vu il y a \d+ min$/);
});

test("plus d'une heure le même jour : heure de passage", () => {
  const seen = new Date(NOW);
  seen.setHours(Math.max(0, seen.getHours() - 3), 14, 0, 0);
  const presence = formatPresence(seen.toISOString(), NOW);
  assert.equal(presence.online, false);
  assert.match(presence.label, /^Vu à \d{2}:\d{2}$/);
});

test("une date future ne prétend pas à une absence", () => {
  const future = new Date(NOW.getTime() + 60_000).toISOString();
  assert.deepEqual(formatPresence(future, NOW), { online: true, label: "En ligne" });
});

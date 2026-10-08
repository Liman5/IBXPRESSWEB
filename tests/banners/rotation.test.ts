/**
 * IBXpress – Régie publicitaire : rotation des bannières.
 *
 * La rotation est ce qui garantit qu'un vendeur qui a payé obtient réellement des
 * affichages : chaque campagne active d'un emplacement doit passer en tête.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  pickBannerForRotation,
  rotationOrder,
  seededShuffle,
} from "../../app/lib/banners/rotation";

const BANNERS = [
  { id: "a", imageUrl: "https://cdn/a.jpg", priority: 1 },
  { id: "b", imageUrl: "https://cdn/b.jpg", priority: 1 },
  { id: "c", imageUrl: "https://cdn/c.jpg", priority: 1 },
];

test("aucune bannière disponible → aucune diffusion", () => {
  assert.equal(pickBannerForRotation([], {}), null);
  assert.equal(pickBannerForRotation(null, {}), null);
});

test("une bannière sans image n'est jamais diffusée", () => {
  const result = pickBannerForRotation([{ id: "x", imageUrl: "" }], {});
  assert.equal(result, null);
});

test("avec une seule bannière, c'est toujours elle", () => {
  const only = [{ id: "solo", imageUrl: "https://cdn/solo.jpg", priority: 2 }];
  assert.equal(pickBannerForRotation(only, { seed: 7 })?.id, "solo");
  assert.equal(pickBannerForRotation(only, { seed: 99 })?.id, "solo");
});

test("la rotation est déterministe pour une même graine", () => {
  const first = pickBannerForRotation(BANNERS, { seed: 42 });
  const second = pickBannerForRotation(BANNERS, { seed: 42 });
  assert.equal(first?.id, second?.id);
});

test("en rotation équitable, chaque campagne finit en tête", () => {
  const seen = new Set();
  for (let seed = 1; seed <= 60; seed += 1) {
    seen.add(pickBannerForRotation(BANNERS, { mode: "round_robin", seed })?.id);
  }
  assert.deepEqual([...seen].sort(), ["a", "b", "c"], "les trois campagnes sont servies");
});

test("en rotation pondérée, la priorité élevée sort plus souvent", () => {
  const candidates = [
    { id: "petit", imageUrl: "https://cdn/1.jpg", priority: 1 },
    { id: "grand", imageUrl: "https://cdn/2.jpg", priority: 9 },
  ];

  let petit = 0;
  let grand = 0;
  for (let seed = 1; seed <= 400; seed += 1) {
    const picked = pickBannerForRotation(candidates, { mode: "weighted", seed });
    if (picked?.id === "grand") grand += 1;
    if (picked?.id === "petit") petit += 1;
  }

  assert.equal(grand + petit, 400, "chaque tirage renvoie une campagne");
  assert.ok(grand > petit, `la priorité 9 doit dominer (grand=${grand}, petit=${petit})`);
});

test("le mélange déterministe ne modifie pas la liste d'origine", () => {
  const original = [...BANNERS];
  seededShuffle(BANNERS, 5);
  assert.deepEqual(BANNERS, original);
});

test("l'ordre complet contient toutes les campagnes, sans doublon", () => {
  const order = rotationOrder(BANNERS, { seed: 3 });
  assert.equal(order.length, 3);
  assert.deepEqual([...order.map((entry) => entry.id)].sort(), ["a", "b", "c"]);
});

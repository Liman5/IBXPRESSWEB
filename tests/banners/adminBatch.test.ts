/**
 * IBXpress – Administration : PLUSIEURS PHOTOS → PLUSIEURS BANNIÈRES.
 *
 * L'administration importe plusieurs photos d'un coup ; chaque photo devient sa
 * propre campagne sur le même emplacement, donc elles tournent l'une après
 * l'autre. Le vendeur n'a qu'une photo : le comportement d'origine est conservé.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_BANNER_IMAGES, bannerImages, bannerPayloads } from "../../app/lib/banners/adminBatch";

const form = (images: unknown[], imageUrl = "") => ({
  title: "Soldes",
  placementCode: "HOME_HERO",
  days: 3,
  images,
  imageUrl,
  imageKey: "cle",
});

test("plusieurs photos donnent plusieurs bannières, une par photo", () => {
  const payloads = bannerPayloads(
    form([{ imageUrl: "u1", imageKey: "k1" }, { imageUrl: "u2", imageKey: "k2" }, { imageUrl: "u3" }]),
  );

  assert.equal(payloads.length, 3);
  assert.deepEqual(
    payloads.map((p: { imageUrl?: string }) => p.imageUrl),
    ["u1", "u2", "u3"],
  );
  // Tout le reste est identique : seule la photo change.
  assert.ok(
    payloads.every(
      (p: { title?: string; placementCode?: string; days?: number }) =>
        p.title === "Soldes" && p.placementCode === "HOME_HERO" && p.days === 3,
    ),
  );
  // La LISTE n'est pas envoyée à l'API : une requête = une bannière.
  assert.ok(payloads.every((p: { images?: unknown }) => p.images === undefined));
});

test("une seule photo (vendeur) → une seule bannière", () => {
  const payloads = bannerPayloads(form([], "unique.jpg"));
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].imageUrl, "unique.jpg");

  // Même avec une liste d'un seul élément.
  assert.equal(bannerPayloads(form([{ imageUrl: "seul.jpg" }])).length, 1);
});

test("aucune photo → aucune bannière (rien n'est envoyé)", () => {
  assert.deepEqual(bannerPayloads(form([])), []);
  assert.deepEqual(bannerImages({ images: [] }), []);
  assert.deepEqual(bannerImages({ images: [{ imageUrl: "   " }] }), []);
});

test("les visuels vides ou en double sont écartés", () => {
  const kept = bannerImages(
    form([
      { imageUrl: "a.jpg" },
      { imageUrl: "a.jpg" }, // doublon involontaire
      { imageUrl: "  " }, // vide
      { imageUrl: "b.jpg" },
      null,
    ]),
  );
  assert.deepEqual(
    kept.map((image: { imageUrl: string }) => image.imageUrl),
    ["a.jpg", "b.jpg"],
  );
});

test("le lot est borné : jamais plus de photos que la limite", () => {
  const many = Array.from({ length: MAX_BANNER_IMAGES + 5 }, (_, index) => ({
    imageUrl: `photo-${index}.jpg`,
  }));
  const payloads = bannerPayloads(form(many));
  assert.equal(payloads.length, MAX_BANNER_IMAGES);
  assert.ok(MAX_BANNER_IMAGES > 1, "le mode multi-photos doit permettre au moins 2 photos");
});

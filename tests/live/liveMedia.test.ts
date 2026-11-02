import test from "node:test";
import assert from "node:assert/strict";

import { buildProductMedia } from "../../app/lib/live/policy";

/**
 * GALERIE + CLIP DU PRODUIT PRÉSENTÉ.
 *
 * Bug corrigé : le serveur ne lisait que `products.image_url` et
 * `product_media` ; la colonne historique `products.images[]` (la vraie galerie
 * chez beaucoup de produits) était ignorée, donc une seule photo s'affichait.
 */

test("médias : les trois sources sont réunies, sans doublon", () => {
  const media = buildProductMedia({
    mainImage: "https://cdn.test/1.jpg",
    legacyImages: ["https://cdn.test/2.jpg", "https://cdn.test/1.jpg"],
    videoUrl: null,
    mediaRows: [
      { public_url: "https://cdn.test/3.jpg", media_type: "image" },
      { public_url: "https://cdn.test/2.jpg", media_type: "image" },
    ],
  });

  assert.deepEqual(media.images, [
    "https://cdn.test/1.jpg",
    "https://cdn.test/2.jpg",
    "https://cdn.test/3.jpg",
  ]);
  assert.equal(media.videoUrl, null);
});

test("médias : la vidéo vient de la colonne historique OU de product_media", () => {
  const fromColumn = buildProductMedia({ videoUrl: "https://cdn.test/clip.mp4" });
  assert.equal(fromColumn.videoUrl, "https://cdn.test/clip.mp4");
  assert.deepEqual(fromColumn.images, []);

  const fromMedia = buildProductMedia({
    mediaRows: [
      { public_url: "https://cdn.test/a.jpg", media_type: "image" },
      { public_url: "https://cdn.test/b.mp4", media_type: "video" },
    ],
  });
  assert.equal(fromMedia.videoUrl, "https://cdn.test/b.mp4");
  // Une vidéo n'est JAMAIS ajoutée à la galerie d'images.
  assert.deepEqual(fromMedia.images, ["https://cdn.test/a.jpg"]);

  // La colonne historique gagne : pas d'écrasement par product_media.
  const both = buildProductMedia({
    videoUrl: "https://cdn.test/colonne.mp4",
    mediaRows: [{ public_url: "https://cdn.test/autre.mp4", media_type: "video" }],
  });
  assert.equal(both.videoUrl, "https://cdn.test/colonne.mp4");
});

test("médias : seules les URL https publiques sont retenues", () => {
  const media = buildProductMedia({
    mainImage: "http://cdn.test/insecure.jpg",
    legacyImages: ["javascript:alert(1)", "data:image/png;base64,AAA", 42, null],
    videoUrl: "ftp://cdn.test/clip.mp4",
    mediaRows: [{ public_url: "https://cdn.test/ok.jpg", media_type: "image" }],
  });

  assert.deepEqual(media.images, ["https://cdn.test/ok.jpg"]);
  assert.equal(media.videoUrl, null);
});

test("médias : 12 images au maximum (charge maîtrisée)", () => {
  const legacyImages = Array.from({ length: 20 }, (_, index) => `https://cdn.test/${index}.jpg`);
  const media = buildProductMedia({ legacyImages });
  assert.equal(media.images.length, 12);
  assert.equal(media.images[0], "https://cdn.test/0.jpg");
});

test("médias : entrées absentes ou invalides ne cassent rien", () => {
  assert.deepEqual(buildProductMedia({}), { images: [], videoUrl: null });
  assert.deepEqual(buildProductMedia({ legacyImages: "pas un tableau" }), {
    images: [],
    videoUrl: null,
  });
  assert.deepEqual(buildProductMedia({ mediaRows: [{ media_type: "image" }] }), {
    images: [],
    videoUrl: null,
  });
});

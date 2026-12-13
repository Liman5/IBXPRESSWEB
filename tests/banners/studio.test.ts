import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import {
  FAMILIES,
  placementSvg,
  studioSvg,
  templates,
} from "../../app/lib/banners/studio";
import {
  parseStudioReview,
  studioFingerprint,
} from "../../app/lib/banners/studioReview";

test("24 compositions distinctes, en six familles de quatre", async () => {
  assert.equal(templates.length, 24);
  for (const family of FAMILIES)
    assert.equal(templates.filter((item) => item.family === family).length, 4);
  assert.equal(new Set(templates.map((item) => item.id)).size, 24);
  const example = await sharp({
    create: { width: 40, height: 30, channels: 4, background: "#53CDA3" },
  })
    .png()
    .toBuffer();
  const source = "data:image/png;base64," + example.toString("base64");
  const fingerprints = new Set<string>();
  for (const item of templates) {
    const svg = studioSvg(
      {
        templateId: item.id,
        title: "Catalogue",
        subtitle: "Le modèle du vendeur",
        offer: "40 000 FCFA",
        cta: "Découvrir",
      },
      [source, source, source],
      750,
      400,
    );
    const image = await sharp(Buffer.from(svg))
      .png()
      .toBuffer({ resolveWithObject: true });
    assert.equal(image.info.width, 750);
    assert.equal(image.info.height, 400);
    fingerprints.add(studioFingerprint(image.data, {}));
  }
  assert.equal(fingerprints.size, 24);
});

test("texte, palette et prix contrôlés dans les modèles", () => {
  const result = studioSvg(
    {
      templateId: "P01",
      title: "<script>x</script>",
      subtitle: "A&B",
      offer: "50 FCFA",
      cta: "Voir",
      background: "url(foo)",
      showPrice: false,
    },
    [],
    1200,
    250,
  );
  assert.ok(!result.includes("<script>"));
  assert.ok(result.includes("A&amp;B"));
  assert.ok(!result.includes("url(foo)"));
  assert.ok(!result.includes("50 FCFA"));
  assert.notEqual(placementSvg("HOME_HERO"), placementSvg("PRODUCT_BANNER"));
});

test("analyse invalide ou hors seuil et infractions graves", () => {
  const criteria = Object.fromEntries(
    [
      "image",
      "netteté",
      "lisibilité",
      "orthographe",
      "couleurs",
      "composition",
      "produit",
      "surcharge",
      "exactitude",
      "conformité",
    ].map((key) => [key, 80]),
  );
  assert.equal(parseStudioReview(null).decision, "human");
  assert.equal(parseStudioReview("{}").decision, "human");
  assert.equal(
    parseStudioReview(JSON.stringify({ score: 99, severe: true, criteria }))
      .decision,
    "corrections",
  );
  assert.equal(
    parseStudioReview(JSON.stringify({ score: 40, severe: false, criteria }))
      .decision,
    "corrections",
  );
  assert.equal(
    parseStudioReview(JSON.stringify({ score: 96, severe: false, criteria }))
      .decision,
    "approved",
  );
});

test("les changements de visuel et de destination changent l’empreinte", () => {
  const original = studioFingerprint(new Uint8Array([1, 2, 3]), {
    target: "product",
  });
  assert.equal(
    studioFingerprint(new Uint8Array([1, 2, 3]), { target: "product" }),
    original,
  );
  assert.notEqual(
    studioFingerprint(new Uint8Array([1, 2, 3]), { target: "shop" }),
    original,
  );
  assert.notEqual(
    studioFingerprint(new Uint8Array([2, 3, 4]), { target: "product" }),
    original,
  );
});

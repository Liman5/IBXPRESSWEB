import assert from "node:assert/strict";
import { test } from "node:test";

import {
  detectImageFormat,
  isRealImageOfMime,
  isVisionMime,
  parseProductVision,
  VISION_MAX_BASE64,
  VISION_SYSTEM_PROMPT,
} from "../../app/lib/ibx-ai/vision";

/**
 * IBXpress – IBX AI : analyse d'image produit (module pur).
 *
 * Vérifie surtout les INTERDITS : une fiche ne doit jamais contenir un prix, un
 * stock, une marque ou une garantie inventés, et le parseur doit ignorer tout ce
 * qui n'est pas visible.
 */

test("parseProductVision lit une fiche complète", () => {
  const draft = parseProductVision(
    JSON.stringify({
      title: "Sac à main en cuir marron",
      description: "Sac à main marron avec bandoulière. Fermeture à rabat.",
      category: "Mode",
      attributes: [
        { name: "couleur", value: "marron" },
        { name: "matière visible", value: "cuir" },
      ],
      toConfirm: ["dimensions exactes"],
      missing: ["prix"],
    }),
  );

  assert.ok(draft);
  assert.equal(draft?.title, "Sac à main en cuir marron");
  assert.equal(draft?.category, "Mode");
  assert.equal(draft?.attributes.length, 2);
  assert.deepEqual(draft?.toConfirm, ["dimensions exactes"]);
  // Prix et stock sont TOUJOURS demandés, même si le modèle ne les liste pas.
  assert.ok(draft?.missing.includes("prix de vente"));
  assert.ok(draft?.missing.includes("stock disponible"));
});

test("parseProductVision refuse une réponse sans titre exploitable", () => {
  assert.equal(parseProductVision("je ne peux pas analyser cette image"), null);
  assert.equal(parseProductVision('{"description":"quelque chose"}'), null);
  assert.equal(parseProductVision('{"title":"  "}'), null);
});

test("parseProductVision ignore les attributs vides ou malformés", () => {
  const draft = parseProductVision(
    JSON.stringify({
      title: "Tasse",
      description: "Tasse blanche.",
      attributes: [{ name: "couleur" }, { value: "sans nom" }, { name: "couleur", value: "blanc" }],
    }),
  );

  assert.equal(draft?.attributes.length, 1);
  assert.deepEqual(draft?.attributes[0], { name: "couleur", value: "blanc" });
});

test("parseProductVision ne recopie aucun montant fourni par le modèle", () => {
  const draft = parseProductVision(
    JSON.stringify({
      title: "Chaise",
      description: "Chaise en bois.",
      price: 15000,
      stock: 4,
      brand: "Marque inventée",
      warranty: "2 ans",
    }),
  );

  assert.ok(draft);
  // Aucun de ces champs n'existe dans le brouillon : ils ne sont jamais repris.
  assert.equal("price" in (draft as object), false);
  assert.equal("stock" in (draft as object), false);
  assert.equal("brand" in (draft as object), false);
  assert.equal("warranty" in (draft as object), false);
  // Et ils restent explicitement à fournir.
  assert.ok(draft?.missing.includes("prix de vente"));
});

test("isVisionMime n'accepte que les formats prévus", () => {
  assert.equal(isVisionMime("image/jpeg"), true);
  assert.equal(isVisionMime("image/png"), true);
  assert.equal(isVisionMime("image/webp"), true);
  assert.equal(isVisionMime("image/gif"), false);
  assert.equal(isVisionMime("application/pdf"), false);
  assert.equal(isVisionMime(null), false);
});

test("detectImageFormat lit la signature binaire réelle", () => {
  /* PNG 1×1 valide. */
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  assert.equal(detectImageFormat(png), "png");

  /* JPEG : octets FF D8 FF E0 … (base64 « /9j/… »). */
  const jpeg = "/9j/4AAAAAAAAAAAAAAAAAAA";
  assert.equal(detectImageFormat(jpeg), "jpeg");

  /* WebP : « RIFF » … « WEBP ». */
  const webp = `UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/vuUAAA=`;
  assert.equal(detectImageFormat(webp), "webp");

  /* Contenu arbitraire : aucun format reconnu. */
  assert.equal(detectImageFormat("ceci-n-est-pas-une-image-du-tout-0123456789"), null);
  assert.equal(detectImageFormat("abc"), null);
});

test("isRealImageOfMime refuse un fichier renommé", () => {
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

  assert.equal(isRealImageOfMime(png, "image/png"), true);
  // Déclaré JPEG alors que le contenu est PNG : refusé.
  assert.equal(isRealImageOfMime(png, "image/jpeg"), false);
  // Contenu non-image déclaré comme image : refusé.
  assert.equal(isRealImageOfMime("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "image/png"), false);
  assert.equal(isRealImageOfMime(png, "application/pdf"), false);
});

test("la consigne système interdit explicitement d'inventer", () => {
  for (const forbidden of ["marque", "garantie", "authenticité", "certification", "prix", "stock"]) {
    assert.match(VISION_SYSTEM_PROMPT, new RegExp(forbidden, "i"));
  }
  assert.ok(VISION_MAX_BASE64 > 0);
});

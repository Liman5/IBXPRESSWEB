/**
 * Formats de bannière et tailles d'affichage.
 *
 * Ces règles sont celles montrées à l'administration : proposer un format
 * cohérent, traduire un nombre de pixels en proportion lisible, et convertir un
 * choix de bouton (XS…XL) en hauteur réelle.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  BANNER_FORMATS,
  DISPLAY_SCALES,
  FORMAT_LIMITS,
  formatPreset,
  heightForScale,
  matchingFormat,
  ratioLabel,
  scaleForHeight,
} from "../../app/lib/banners/formats";

test("les formats proposés sont exploitables et distincts", () => {
  const seen = new Set<string>();
  for (const format of BANNER_FORMATS) {
    assert.ok(format.id && format.label && format.usage, `format incomplet : ${format.id}`);
    assert.ok(!seen.has(format.id), `format en double : ${format.id}`);
    seen.add(format.id);

    // Les bornes sont celles du SQL (100–4000 / 60–4000) : un format proposé par
    // l'application ne doit jamais être refusé par la base.
    assert.ok(format.width >= 100 && format.width <= 4000, `largeur hors bornes : ${format.id}`);
    assert.ok(format.height >= 60 && format.height <= 4000, `hauteur hors bornes : ${format.id}`);
    assert.ok(format.width >= format.height, `un bandeau est plus large que haut : ${format.id}`);
  }
  // Les formats proposés au clic restent dans les limites du formulaire.
  assert.ok(FORMAT_LIMITS.width.min >= 100 && FORMAT_LIMITS.width.max <= 4000);
  assert.ok(FORMAT_LIMITS.height.min >= 60 && FORMAT_LIMITS.height.max <= 4000);
});

test("les tailles d'affichage montent de façon monotone", () => {
  assert.ok(DISPLAY_SCALES.length >= 3);
  let previous = 0;
  for (const scale of DISPLAY_SCALES) {
    assert.ok(scale.height > previous, `taille ${scale.id} non croissante`);
    previous = scale.height;
  }
});

test("ratioLabel traduit une proportion en langage lisible", () => {
  assert.equal(ratioLabel(1200, 400), "3:1");
  assert.equal(ratioLabel(1200, 200), "6:1");
  assert.equal(ratioLabel(1000, 250), "4:1");
  // Cas dégénérés : jamais de crash, jamais de valeur absurde.
  assert.equal(ratioLabel(0, 400), "—");
  assert.equal(ratioLabel("abc", 400), "—");
});

test("formatPreset et matchingFormat restent cohérents", () => {
  const hero = formatPreset("hero");
  assert.ok(hero);
  assert.deepEqual(matchingFormat(hero.width, hero.height)?.id, "hero");
  // Un format qui n'existe pas n'est pas inventé.
  assert.equal(matchingFormat(1234, 567), null);
  assert.equal(formatPreset("inexistant"), null);
});

test("la hauteur d'un bouton se relit sur le même bouton", () => {
  for (const scale of DISPLAY_SCALES) {
    assert.equal(scaleForHeight(scale.height), scale.id, `aller-retour cassé : ${scale.id}`);
    assert.equal(heightForScale(scale.id), scale.height);
  }
  // Une valeur libre retombe sur la taille la plus proche (jamais NaN).
  assert.equal(heightForScale("inconnu"), 220);
  assert.equal(scaleForHeight(undefined), "m");
});

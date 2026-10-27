/**
 * IBXpress – Bannière : PROMOTION DYNAMIQUE (règles pures).
 *
 * Le point sensible : une remise affichée sur une bannière doit venir des prix
 * RÉELS du produit. Ces tests verrouillent cette règle — un vendeur ne doit
 * jamais pouvoir annoncer « -30 % » sur un article vendu plein tarif, et la
 * pastille doit suivre automatiquement le vrai prix.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  mentionsPercent,
  productDiscountPercent,
  resolveCampaignBadge,
} from "../../app/lib/banners/validation";

test("remise : calculée sur les deux prix réels, jamais devinée", () => {
  assert.equal(productDiscountPercent(800, 1000), 20);
  assert.equal(productDiscountPercent(297500, 350000), 15);
  // Pas de prix barré : aucune remise.
  assert.equal(productDiscountPercent(1000, null), 0);
  assert.equal(productDiscountPercent(1000, undefined), 0);
  // Prix barré inférieur ou égal : aucune « remise » inventée.
  assert.equal(productDiscountPercent(1000, 900), 0);
  assert.equal(productDiscountPercent(1000, 1000), 0);
  // Valeurs non numériques : on ne devine rien.
  assert.equal(productDiscountPercent("abc", 1000), 0);
});

test("pastille : la remise réelle remplace ce que le vendeur avait saisi", () => {
  assert.equal(resolveCampaignBadge("-30 %", 20), "-20 %");
  assert.equal(resolveCampaignBadge("Exclusivité", 15), "-15 %");
  assert.equal(resolveCampaignBadge(null, 5), "-5 %");
});

test("pastille : sans remise réelle, aucun pourcentage n'est accepté", () => {
  // Un pourcentage sans prix barré réel est refusé…
  assert.equal(resolveCampaignBadge("-20 %", 0), null);
  assert.equal(resolveCampaignBadge("Jusqu'à 40%", 0), null);
  // …alors qu'une mention sans pourcentage reste possible.
  assert.equal(resolveCampaignBadge("Nouveau", 0), "Nouveau");
  assert.equal(resolveCampaignBadge("", 0), null);
});

test("détection d'un pourcentage écrit", () => {
  assert.equal(mentionsPercent("-20 %"), true);
  assert.equal(mentionsPercent("-20%"), true);
  assert.equal(mentionsPercent("Nouveau"), false);
  assert.equal(mentionsPercent(null), false);
});

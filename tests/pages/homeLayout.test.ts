/**
 * IBXpress – Accueil : ESPACEMENT DES BANNIÈRES et VARIÉTÉ DES PRODUITS.
 *
 * Ces tests verrouillent les deux réglages réclamés par l'administration :
 *   * « N produits avant cette section » : c'est ce qui ESPACE deux bannières ;
 *   * source « mélange de catégories » : une vraie variété, jamais dix articles
 *     de la même catégorie.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { bannerInjections, sanitizeSettings } from "../../app/lib/pages/sectionTypes";
import { pickProducts } from "../../app/lib/pages/sectionProducts";

const productsSection = (id: string, settings: Record<string, unknown> = {}) => ({
  id,
  kind: "products",
  isEnabled: true,
  settings: { productSource: "new", productLimit: 10, layout: "grid", columns: 5, ...settings },
});

const bannerSection = (id: string, settings: Record<string, unknown> = {}) => ({
  id,
  kind: "banner",
  isEnabled: true,
  settings: { placement: "mid", maxHeight: 220, ...settings },
});

test("une bannière est insérée après N produits, et « avant la grille » reste en place", () => {
  const sections = [
    bannerSection("b0", { slot: "before", productsBefore: 8 }),
    productsSection("p1"),
    bannerSection("b1", { productsBefore: 8 }),
    productsSection("p2"),
  ];

  const { injections, consumed } = bannerInjections(sections);

  assert.equal(injections.length, 1);
  assert.equal(injections[0].hostId, "p1", "la bannière se glisse dans la grille la plus proche");
  assert.equal(injections[0].list[0].count, 8, "après exactement 8 produits");
  assert.equal(injections[0].list[0].banner.id, "b1");
  // Sa propre section ne doit PAS être rendue une seconde fois.
  assert.ok(consumed.has("b1"));
  assert.equal(consumed.has("b0"), false, "« avant la grille » garde sa place en tête");
});

test("DEUX bannières qui se suivent sont séparées par des produits (le cas signalé)", () => {
  // Ordre réellement enregistré : les deux bannières se touchent, et la grille
  // de produits vient APRÈS elles. Le nombre de produits est donc respecté en
  // prenant la grille la PLUS PROCHE (celle qui suit).
  const sections = [
    bannerSection("b1", { slot: "after", productsBefore: 8 }),
    bannerSection("b2", { slot: "after", productsBefore: 10 }),
    productsSection("p1", { productLimit: 24 }),
  ];

  const { injections, consumed } = bannerInjections(sections);

  assert.equal(injections.length, 1, "les deux bannières partagent la même grille");
  assert.equal(injections[0].hostId, "p1");
  assert.deepEqual(
    injections[0].list.map((entry: { count: number }) => entry.count),
    [8, 10],
    "8 produits, la 1re bannière, puis 10 produits avant la 2e",
  );
  assert.ok(consumed.has("b1") && consumed.has("b2"), "aucune bannière n'est rendue deux fois");
});

test("l'espacement est borné et jamais absurde", () => {
  const build = (productsBefore: number | undefined) =>
    bannerInjections([productsSection("p1"), bannerSection("b1", { slot: "between", productsBefore })]);

  assert.equal(build(2).injections[0].list[0].count, 2);
  assert.equal(build(24).injections[0].list[0].count, 24);
  // Hors bornes : on reste dans l'intervalle affiché (2 à 24).
  assert.equal(build(500).injections[0].list[0].count, 24);
  assert.equal(build(-3).injections[0].list[0].count, 2);
  // Valeur absente : repli sur 8 (aucune insertion « par surprise » à zéro).
  assert.equal(build(undefined).injections[0].list[0].count, 8);
});

test("sans section de produits avant, rien n'est inséré", () => {
  const { injections, consumed } = bannerInjections([
    bannerSection("b1", { slot: "after" }),
    bannerSection("b2", { slot: "between", productsBefore: 6 }),
  ]);
  assert.equal(injections.length, 0);
  assert.equal(consumed.size, 0, "la bannière « entre » reste affichée normalement");
});

test("une section désactivée ne sert pas d'hôte", () => {
  const host = productsSection("p1");
  host.isEnabled = false;
  const { injections } = bannerInjections([host, bannerSection("b1", { slot: "between", productsBefore: 5 })]);
  assert.equal(injections.length, 0);
});

test("source « mélange de catégories » : la variété est réelle", () => {
  const catalog = [
    { id: "a1", category: "Electronics" },
    { id: "a2", category: "Electronics" },
    { id: "a3", category: "Electronics" },
    { id: "a4", category: "Electronics" },
    { id: "b1", category: "Fashion" },
    { id: "b2", category: "Fashion" },
    { id: "c1", category: "Sports" },
  ];

  const picked = pickProducts(
    { settings: { productSource: "mixed", productLimit: 6 } },
    catalog,
  );

  assert.equal(picked.length, 6);
  // Premier tour : un article de chaque catégorie (c'est ce qui garantit la variété).
  assert.deepEqual(picked.slice(0, 3).map((p: { id: string }) => p.id), ["a1", "b1", "c1"]);
  assert.deepEqual(picked.slice(3, 6).map((p: { id: string }) => p.id), ["a2", "b2", "a3"]);
  // Aucune catégorie n'est répétée 6 fois de suite.
  const categories = new Set(picked.map((p: { category?: string }) => p.category));
  assert.equal(categories.size, 3);
});

test("source « mélange » : les cas vides restent sans erreur", () => {
  assert.deepEqual(pickProducts({ settings: { productSource: "mixed" } }, []), []);
  const sansCategorie = [{ id: "x", category: "" }, { id: "y" }];
  assert.equal(pickProducts({ settings: { productSource: "mixed", productLimit: 5 } }, sansCategorie).length, 2);
});

test("le réglage d'espacement survit au nettoyage de la configuration", () => {
  const settings = sanitizeSettings("banner", { slot: "between", productsBefore: 12, placement: "mid" });
  assert.equal(settings.slot, "between");
  assert.equal(settings.productsBefore, 12);
  assert.equal(settings.placement, "mid");
  // Et la source « mélange » est acceptée telle quelle.
  const promo = sanitizeSettings("promo", { productSource: "mixed" });
  assert.equal(promo.productSource, "mixed");
});

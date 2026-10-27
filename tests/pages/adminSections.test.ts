/**
 * IBXpress – Administration : MODIFIER une section sans rien casser.
 *
 * Deux défauts RÉELS sont verrouillés ici :
 *   1. changer le TYPE d'une section effaçait sa configuration (`settings: {}`).
 *      Une bannière perdait donc son EMPLACEMENT : elle disparaissait de la
 *      page, même après enregistrement ;
 *   2. un refus de la base (liste des types obsolète) remontait en 500 opaque :
 *      l'administrateur ne savait pas quoi faire (« rien ne marche »).
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { sanitizeSettings } from "../../app/lib/pages/sectionTypes";
import { HttpError } from "../../app/lib/http";
import { saveSection } from "../../app/lib/pages/pageService";

/** Ligne existante : une bannière réellement configurée. */
const EXISTING = {
  id: "11111111-2222-4333-8444-555555555555",
  page: "home",
  page_ref: "",
  section_key: "main_banner",
  label: "Bannière principale",
  kind: "banner",
  position: 1,
  is_enabled: true,
  settings: { placement: "mid", maxHeight: 380, animation: "fade", rotationMs: 8000, slot: "before" },
};

/**
 * Faux client : renvoie la ligne existante puis capture celle qui est ÉCRITE.
 * `writeError` permet de simuler un refus de la base (contrainte CHECK).
 */
function fakeClient(capture: { written?: Record<string, unknown> }, writeError: { code?: string; message?: string } | null = null) {
  return {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: EXISTING, error: null }) }) }),
      update: (changes: Record<string, unknown>) => {
        capture.written = changes;
        return {
          eq: () => ({
            select: () => ({
              single: async () => ({
                data: writeError ? null : { ...EXISTING, ...changes },
                error: writeError,
              }),
            }),
          }),
        };
      },
    }),
  };
}

test("changer de type ne DÉTRUIT plus la configuration de la bannière", () => {
  // Ce que fait désormais le formulaire : compléter les valeurs du nouveau type
  // en conservant celles qui restent valables.
  const kept = sanitizeSettings("banner", EXISTING.settings);
  assert.equal(kept.placement, "mid", "l'emplacement doit être conservé");
  assert.equal(kept.maxHeight, 380);
  assert.equal(kept.animation, "fade");
  assert.equal(kept.rotationMs, 8000);
  assert.equal(kept.slot, "before");

  // Ancien comportement : `{}` → l'emplacement retombait sur « top » et la
  // bannière quittait sa place.
  const wiped = sanitizeSettings("banner", {});
  assert.equal(wiped.placement, "top");
  assert.notEqual(wiped.maxHeight, 380);
});

test("changer de type remplit TOUJOURS les champs du nouveau type", () => {
  // Aucune clé utile ne doit rester indéfinie : sinon le formulaire affiche des
  // champs vides et l'écran paraît cassé.
  const products = sanitizeSettings("products", { placement: "mid" }) as unknown as Record<string, unknown>;
  for (const key of ["slot", "productsBefore", "productSource", "productLimit", "layout", "columns"]) {
    assert.notEqual(products[key], undefined, `champ manquant après changement de type : ${key}`);
  }
  const categories = sanitizeSettings("categories", {}) as unknown as Record<string, unknown>;
  assert.notEqual(categories.categoryLimit, undefined);
  assert.notEqual(categories.showImages, undefined);
});

test("saveSection : une configuration vidée par l'écran ne peut pas effacer l'emplacement", async () => {
  const capture: { written?: Record<string, unknown> } = {};
  // Exactement ce qu'envoyait l'ancien formulaire : settings vide.
  await saveSection(fakeClient(capture) as never, EXISTING.id, {
    label: "Bannière principale",
    kind: "banner",
    settings: {},
  });

  const written = capture.written ?? {};
  const settings = written.settings as Record<string, unknown>;
  assert.equal(settings.placement, "mid", "l'emplacement enregistré doit rester intact");
  assert.equal(settings.maxHeight, 380);
  assert.equal(written.kind, "banner");
});

test("saveSection : changer de type conserve les réglages compatibles", async () => {
  const capture: { written?: Record<string, unknown> } = {};
  await saveSection(fakeClient(capture) as never, EXISTING.id, {
    label: "Tendances et promotions",
    kind: "promo",
    settings: { placement: "trending", productLimit: 8 },
  });

  const written = capture.written ?? {};
  assert.equal(written.kind, "promo");
  const settings = written.settings as Record<string, unknown>;
  assert.equal(settings.placement, "trending");
  assert.equal(settings.productLimit, 8);
  // Le délai de rotation de la bannière n'est pas perdu au passage.
  assert.equal(settings.rotationMs, 8000);
});

test("saveSection : un type refusé par la base donne un message ACTIONNABLE", async () => {
  const capture: { written?: Record<string, unknown> } = {};
  const failure = { code: "23514", message: "violates check constraint page_sections_kind_check" };

  await assert.rejects(
    () =>
      saveSection(fakeClient(capture, failure) as never, EXISTING.id, {
        label: "Section",
        kind: "deals",
        settings: {},
      }),
    (error) => {
      assert.ok(error instanceof HttpError, "une erreur HTTP explicite est attendue (jamais un 500 opaque)");
      assert.equal(error.status, 400);
      assert.match(error.message, /migration 86/, "le message doit dire QUOI faire");
      return true;
    },
  );
});

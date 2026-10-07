/**
 * IBXpress – Texte indicatif de la barre de recherche.
 *
 * L'idée qui défile doit rester LISIBLE : courte sur téléphone (sinon elle est
 * coupée), explicite sur ordinateur. Cette règle vit dans une fonction pure, donc
 * elle est vérifiable ici — pas à l'œil sur un écran.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { searchIdeaPlaceholder } from "../../app/components/ai/useRotatingSearchIdea";

describe("texte indicatif de la barre de recherche", () => {
  it("reste COURT sur téléphone : l'idée seule, sans préfixe", () => {
    assert.equal(
      searchIdeaPlaceholder("téléphone Samsung 128 Go pas cher", true),
      "téléphone Samsung 128 Go pas cher",
    );
  });

  it("est explicite sur ordinateur (l'idée est présentée comme un exemple)", () => {
    assert.equal(searchIdeaPlaceholder("casque bluetooth", false), "Essayez : « casque bluetooth »");
  });

  it("ne reste JAMAIS vide, même sans idée", () => {
    assert.equal(searchIdeaPlaceholder("", false), "Rechercher un produit…");
    assert.equal(searchIdeaPlaceholder(null, true), "Rechercher un produit…");
    assert.equal(searchIdeaPlaceholder("   ", true), "Rechercher un produit…");
  });
});

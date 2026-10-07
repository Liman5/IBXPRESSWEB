/**
 * IBXpress – Recherche : quand l'IA vaut-elle la peine d'être appelée ?
 *
 * Règle économique autant qu'ergonomique : une phrase mérite l'IA (elle la
 * transforme en mots-clés), des mots-clés n'en ont pas besoin — l'appel serait
 * payant pour rien et plus lent.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  looksLikeNaturalLanguageQuery,
  meaningfulWordCount,
  searchIdeas,
  searchPhaseAt,
  SEARCH_IDEAS,
  SEARCH_PHASES,
} from "../../app/lib/ai/searchAssist";

describe("comptage des mots utiles", () => {
  it("ignore les petits mots de liaison", () => {
    assert.equal(meaningfulWordCount("des chaussures pour un homme"), 2);
    assert.equal(meaningfulWordCount("iphone 13"), 2);
  });

  it("résiste aux valeurs vides", () => {
    assert.equal(meaningfulWordCount(""), 0);
    assert.equal(meaningfulWordCount(null), 0);
    assert.equal(meaningfulWordCount("   ???   "), 0);
  });
});

describe("phrase ou mots-clés ?", () => {
  it("une PHRASE déclenche la recherche IA", () => {
    assert.equal(looksLikeNaturalLanguageQuery("chaussures nike noires homme moins de 30000"), true);
    assert.equal(looksLikeNaturalLanguageQuery("je cherche un casque bluetooth pas cher"), true);
    assert.equal(looksLikeNaturalLanguageQuery("téléphone samsung moins de 50000"), true);
  });

  it("des MOTS-CLÉS partent directement (aucun appel payant)", () => {
    assert.equal(looksLikeNaturalLanguageQuery("iphone 13"), false);
    assert.equal(looksLikeNaturalLanguageQuery("chemise"), false);
    assert.equal(looksLikeNaturalLanguageQuery("nike air"), false);
    assert.equal(looksLikeNaturalLanguageQuery(""), false);
    assert.equal(looksLikeNaturalLanguageQuery(undefined), false);
  });

  it("une demande très courte ne déclenche rien, même avec un chiffre", () => {
    assert.equal(looksLikeNaturalLanguageQuery("sam 13"), false);
  });

describe("suggestions de recherche (elles changent toutes seules)", () => {
  it("propose largement de quoi écrire une vraie demande", () => {
    assert.ok(SEARCH_IDEAS.length >= 30, "il faut des dizaines de propositions");
  });

  it("la fenêtre glissante avance sans jamais se répéter dans la même vue", () => {
    const first = searchIdeas(0, 6);
    const second = searchIdeas(1, 6);
    assert.equal(first.length, 6);
    assert.equal(new Set(first).size, 6);
    assert.notDeepEqual(first, second);
  });

  it("un décalage hors bornes revient au début (jamais de trou)", () => {
    assert.deepEqual(searchIdeas(SEARCH_IDEAS.length, 4), searchIdeas(0, 4));
    assert.deepEqual(searchIdeas(-1, 4), searchIdeas(SEARCH_IDEAS.length - 1, 4));
  });

  it("la fenêtre ne demande jamais plus d'éléments qu'il n'en existe", () => {
    assert.equal(searchIdeas(0, 999).length, SEARCH_IDEAS.length);
    assert.deepEqual(searchIdeas(0, 0), []);
  });
});

describe("étapes affichées pendant la recherche", () => {
  it("avance étape par étape avec le temps", () => {
    assert.equal(searchPhaseAt(0), SEARCH_PHASES[0]);
    assert.equal(searchPhaseAt(900), SEARCH_PHASES[1]);
    assert.equal(searchPhaseAt(1800, 900), SEARCH_PHASES[2]);
  });

  it("revient au début au-delà de la dernière étape, sans jamais rester vide", () => {
    assert.equal(typeof searchPhaseAt(999_999), "string");
    assert.ok(searchPhaseAt(999_999).length > 0);
  });
});

});

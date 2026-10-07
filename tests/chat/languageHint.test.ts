/**
 * IBXpress – Chat : repérage de la langue d'un message (PUR, sans réseau).
 *
 * Deux règles comptent ici, et elles protègent l'expérience autant que la facture :
 *   * on ne propose « Traduire » QUE sur un message reçu dont la langue diffère
 *     vraiment — sinon la mention apparaîtrait partout et deviendrait du bruit ;
 *   * en cas de doute, on ne propose RIEN (`null`) : mieux vaut une mention absente
 *     qu'une mention au hasard.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CHAT_LANGUAGES,
  detectLanguage,
  languageBadge,
  normalizeLanguage,
  shouldOfferTranslation,
} from "../../app/lib/chat/languageHint";

describe("langue normalisée", () => {
  it("ne retient que les deux langues gérées", () => {
    assert.deepEqual(
      CHAT_LANGUAGES.map((item) => item.code),
      ["fr", "en"],
    );
    assert.equal(normalizeLanguage("en"), "en");
    assert.equal(normalizeLanguage("EN"), "en");
    assert.equal(normalizeLanguage("english"), "en");
    assert.equal(normalizeLanguage("fr"), "fr");
    assert.equal(normalizeLanguage("fr-FR"), "fr");
  });

  it("retombe sur le français pour tout le reste (plateforme FCFA)", () => {
    assert.equal(normalizeLanguage(undefined), "fr");
    assert.equal(normalizeLanguage(null), "fr");
    assert.equal(normalizeLanguage(""), "fr");
    assert.equal(normalizeLanguage(42), "fr");
  });

  it("produit un sigle court pour les micro-mentions", () => {
    assert.equal(languageBadge("en"), "EN");
    assert.equal(languageBadge("fr"), "FR");
    assert.equal(languageBadge(undefined), "FR");
  });
});

describe("repérage de la langue", () => {
  it("reconnaît l'anglais", () => {
    assert.equal(detectLanguage("Hello, how are you?"), "en");
    assert.equal(detectLanguage("What is the price please"), "en");
    assert.equal(detectLanguage("I would like to know the price"), "en");
  });

  it("reconnaît le français", () => {
    assert.equal(detectLanguage("Bonjour, comment allez-vous ?"), "fr");
    assert.equal(detectLanguage("Quel est le prix ?"), "fr");
    assert.equal(detectLanguage("La livraison est disponible ?"), "fr");
  });

  it("les accents suffisent à reconnaître du français", () => {
    assert.equal(detectLanguage("Déjà livré"), "fr");
  });

  it("ne se prononce pas quand le texte ne porte aucune langue", () => {
    assert.equal(detectLanguage("ok"), null, "trop court");
    assert.equal(detectLanguage(""), null);
    assert.equal(detectLanguage("1234567890123"), null, "chiffres seuls");
    assert.equal(detectLanguage("https://ibxpress.app/produit/12345"), null, "lien seul");
    assert.equal(detectLanguage("😀 😀 😀 😀"), null, "emojis seuls");
  });

  it("ne se prononce pas en cas d'ambiguïté", () => {
    // Un mot de chaque langue : proposer serait un coup de dés.
    assert.equal(detectLanguage("the la"), null);
  });
});

describe("proposition de traduction", () => {
  it("propose sur un message reçu écrit dans l'autre langue", () => {
    assert.equal(shouldOfferTranslation("Hello, how are you doing today?", "fr"), true);
    assert.equal(shouldOfferTranslation("Bonjour, comment allez-vous aujourd'hui ?", "en"), true);
  });

  it("ne propose rien quand la langue est déjà la nôtre", () => {
    assert.equal(shouldOfferTranslation("Hello, how are you doing today?", "en"), false);
    assert.equal(shouldOfferTranslation("Bonjour, comment allez-vous aujourd'hui ?", "fr"), false);
  });

  it("ne propose rien sur un message trop court ou sans langue", () => {
    assert.equal(shouldOfferTranslation("ok merci", "fr"), false);
    assert.equal(shouldOfferTranslation("", "fr"), false);
    assert.equal(shouldOfferTranslation("30 000 FCFA", "fr"), false);
    assert.equal(shouldOfferTranslation("😀😀😀😀😀😀😀", "fr"), false);
  });

  it("accepte une langue donnée en clair (EN), et retombe sur le français sinon", () => {
    assert.equal(shouldOfferTranslation("Bonjour, comment allez-vous ?", "EN"), true);
    assert.equal(shouldOfferTranslation("Bonjour, comment allez-vous ?", "italien"), false);
  });
});

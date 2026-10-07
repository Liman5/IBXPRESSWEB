/**
 * IBXpress – IBX AI Core : clés de cache.
 *
 * Ce que ces tests protègent : une traduction identique ne doit pas être payée
 * deux fois — mais changer de MOTEUR doit produire une nouvelle entrée, car les
 * formulations d'un modèle à l'autre ne sont pas interchangeables.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  fnv1a32,
  normalizeTextForCache,
  translationCacheKey,
} from "../../app/lib/ai/cache";

describe("canonicalisation du texte", () => {
  it("normalise les espaces et les bordures", () => {
    assert.equal(normalizeTextForCache("  Bonjour   le   monde  "), "Bonjour le monde");
    assert.equal(normalizeTextForCache("a\r\nb"), "a\nb");
    assert.equal(normalizeTextForCache("x\n\n\n\ny"), "x\n\ny");
  });
});

describe("empreinte", () => {
  it("est déterministe et fait 8 caractères hexadécimaux", () => {
    const first = fnv1a32("bonjour");
    const second = fnv1a32("bonjour");

    assert.equal(first, second);
    assert.match(first, /^[0-9a-f]{8}$/);
    assert.notEqual(fnv1a32("bonjour"), fnv1a32("bonjours"));
  });
});

describe("cle de cache d'une traduction", () => {
  it("porte la langue cible, la source et le moteur", () => {
    const key = translationCacheKey({
      text: "Bonjour",
      targetLanguage: "en",
      sourceLanguage: "fr",
      engine: "deepseek/deepseek-chat",
    });

    assert.match(key, /^tr:en:fr:deepseek\/deepseek-chat:[0-9a-f]{8}$/);
  });

  it("une langue source inconnue devient « auto », jamais une supposition", () => {
    const key = translationCacheKey({ text: "Bonjour", targetLanguage: "EN", engine: "Moteur" });
    assert.match(key, /^tr:en:auto:moteur:/);
  });

  it("meme demande = meme cle (espaces compris)", () => {
    const a = translationCacheKey({
      text: "Bonjour   le monde",
      targetLanguage: "en",
      sourceLanguage: "fr",
      engine: "deepseek/deepseek-chat",
    });
    const b = translationCacheKey({
      text: "  Bonjour le monde ",
      targetLanguage: "en",
      sourceLanguage: "fr",
      engine: "deepseek/deepseek-chat",
    });

    assert.equal(a, b);
  });

  it("changer de langue OU de moteur crée une autre entrée", () => {
    const base = { text: "Bonjour", targetLanguage: "en", sourceLanguage: "fr" };

    const deepseek = translationCacheKey({ ...base, engine: "deepseek/deepseek-chat" });
    const openai = translationCacheKey({ ...base, engine: "openai/gpt-4o-mini" });
    const spanish = translationCacheKey({ ...base, targetLanguage: "es", engine: "deepseek/deepseek-chat" });
    const textDifferent = translationCacheKey({ ...base, text: "Salut", engine: "deepseek/deepseek-chat" });

    assert.notEqual(deepseek, openai);
    assert.notEqual(deepseek, spanish);
    assert.notEqual(deepseek, textDifferent);
  });
});

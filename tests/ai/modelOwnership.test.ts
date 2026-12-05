/**
 * IBXpress – IBX AI : un modèle imposé par capacité ne doit viser que SON fournisseur.
 * Sans cela, `IBX_AI_VISION_MODEL=gemini-3.8-flash` serait envoyé à DeepSeek (400).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { modelBelongsToProvider } from "../../app/lib/ai/providers/registry";

describe("appartenance d'un modèle à un fournisseur", () => {
  it("un modèle Gemini ne vise que Gemini", () => {
    assert.equal(modelBelongsToProvider("gemini-3.8-flash", "gemini"), true);
    assert.equal(modelBelongsToProvider("gemini-3.8-flash", "deepseek"), false);
    assert.equal(modelBelongsToProvider("gemini-embedding-001", "openai"), false);
  });

  it("un modèle DeepSeek ne vise que DeepSeek", () => {
    assert.equal(modelBelongsToProvider("deepseek-flash", "deepseek"), true);
    assert.equal(modelBelongsToProvider("deepseek-flash", "gemini"), false);
  });

  it("un modèle OpenAI ne vise que OpenAI", () => {
    assert.equal(modelBelongsToProvider("gpt-image-1", "openai"), true);
    assert.equal(modelBelongsToProvider("gpt-image-1", "gemini"), false);
  });

  it("un nom inconnu reste valable pour tous (comportement historique)", () => {
    assert.equal(modelBelongsToProvider("mon-modele-maison", "deepseek"), true);
    assert.equal(modelBelongsToProvider("mon-modele-maison", "gemini"), true);
  });
});

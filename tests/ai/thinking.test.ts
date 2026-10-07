/**
 * IBXpress – IBX AI : le raisonnement des modèles est-il coupé ?
 *
 * Mesure qui justifie ce réglage : une réponse d'un seul mot prenait 14 054 ms
 * avec raisonnement, contre 1 à 3 s sans. Ces tests vérifient AUSSI qu'on ne
 * l'envoie jamais à un modèle qui ne le comprendrait pas (erreur 400 = appel
 * perdu).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { thinkingConfigFor } from "../../app/lib/ai/providers/gemini";

describe("coupure du raisonnement", () => {
  it("les familles récentes reçoivent le réglage adapté à leur génération", () => {
    // 3.x et au-delà : `thinkingLevel` (« low » = réponse directe).
    assert.deepEqual(thinkingConfigFor("gemini-3.8-flash"), { thinkingLevel: "low" });
    assert.deepEqual(thinkingConfigFor("gemini-4.0-pro"), { thinkingLevel: "low" });
    assert.deepEqual(thinkingConfigFor("GEMINI-3.8-FLASH"), { thinkingLevel: "low" });
    // 2.5 : budget de raisonnement mis à zéro.
    assert.deepEqual(thinkingConfigFor("gemini-2.5-flash"), { thinkingBudget: 0 });
  });

  it("les modèles qui l'ignorent ne le reçoivent PAS (sinon : erreur 400)", () => {
    assert.equal(thinkingConfigFor("gemini-2.0-flash"), null);
    assert.equal(thinkingConfigFor("gemini-1.5-pro"), null);
    assert.equal(thinkingConfigFor("gemini-embedding-001"), null);
  });

  it("les autres fournisseurs ne sont jamais concernés", () => {
    assert.equal(thinkingConfigFor("deepseek-chat"), null);
    assert.equal(thinkingConfigFor("gpt-4o-mini"), null);
  });

  it("une valeur absente ou incohérente ne casse rien", () => {
    assert.equal(thinkingConfigFor(""), null);
    assert.equal(thinkingConfigFor(undefined), null);
    assert.equal(thinkingConfigFor(null), null);
  });
});

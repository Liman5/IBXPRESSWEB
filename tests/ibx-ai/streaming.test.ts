/**
 * IBX AI – diffusion progressive de la réponse.
 *
 * `splitForStream` découpe le texte RÉEL en morceaux affichables au fil de
 * l'eau. La règle testée ici : aucune perte, aucune invention de caractère
 * (le texte reconstitué doit être identique à l'original).
 */

import assert from "node:assert/strict";
import test from "node:test";

import { splitForStream } from "../../app/lib/ibx-ai/orchestrator";

test("un texte vide ne produit aucun fragment", () => {
  assert.deepEqual(splitForStream(""), []);
});

test("le texte est découpé aux frontières de phrase", () => {
  const chunks = splitForStream("Bonjour. Voici deux produits. Lequel préférez-vous ?");
  assert.equal(chunks.length, 3);
  assert.equal(chunks.join(""), "Bonjour. Voici deux produits. Lequel préférez-vous ?");
});

test("aucun caractère n'est perdu ni ajouté", () => {
  const text =
    "J'ai trouvé 3 smartphones en promotion. Le moins cher est à 45 000 FCFA (-20 %). " +
    "Souhaitez-vous comparer les deux autres ?";
  const chunks = splitForStream(text);
  assert.equal(chunks.join(""), text);
  assert.ok(chunks.length > 1, "le texte doit être diffusé en plusieurs morceaux");
});

test("une phrase très longue est découpée par mots, sans casser un mot", () => {
  const long = `Un ${"mot ".repeat(120)}fin`;
  const chunks = splitForStream(long, 100);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 101, `fragment trop long : ${chunk.length}`);
  }
  assert.equal(chunks.join(""), long, "le texte doit être reconstituable à l'identique");
  /* Aucun fragment ne commence par un caractère coupé au milieu d'un mot. */
  for (const chunk of chunks.slice(1)) {
    assert.ok(!/^\S/.test(chunk) || chunk.startsWith("mot") || chunk === "fin", chunk);
  }
});

test("un texte sans ponctuation reste diffusé", () => {
  const chunks = splitForStream("Produit disponible en stock");
  assert.equal(chunks.join(""), "Produit disponible en stock");
});

test("les sauts de ligne créent des frontières", () => {
  const chunks = splitForStream("Première ligne\nDeuxième ligne");
  assert.equal(chunks.join(""), "Première ligne\nDeuxième ligne");
  assert.ok(chunks.length >= 2);
});

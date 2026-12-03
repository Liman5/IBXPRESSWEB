/**
 * IBX AI – choix interactifs STRUCTURÉS.
 *
 * Le serveur transforme une liste numérotée de Lia en contrat typé
 * (`{ kind: "options", items: [...] }`). Les clients n'ont plus à deviner.
 *
 * Règle de sécurité testée ici : une option ne transporte JAMAIS d'action
 * exécutable décidée par le modèle — uniquement du texte à renvoyer.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { extractOptions, mergeOptions } from "../../app/lib/ibx-ai/options";

test("une liste numérotée devient des options", () => {
  const items = extractOptions("Que veux-tu faire ?\n1. Ajouter un produit\n2. Modifier un produit");

  assert.equal(items.length, 2);
  assert.deepEqual(
    items.map((item) => item.label),
    ["Ajouter un produit", "Modifier un produit"],
  );
  assert.deepEqual(
    items.map((item) => item.id),
    ["o1", "o2"],
  );
});

test("les deux formes « 1. » et « 2) » sont acceptées", () => {
  const items = extractOptions("1) Taille\n2) Couleur");
  assert.equal(items.length, 2);
  assert.equal(items[0].label, "Taille");
});

test("une seule ligne numérotée n'est pas un choix", () => {
  /* « 1. » isolé est une étape de procédure, pas un menu. */
  assert.deepEqual(extractOptions("1. Vérifie le stock"), []);
});

test("un texte sans liste ne produit aucune option", () => {
  assert.deepEqual(extractOptions("Voici ton produit, il est en stock."), []);
  assert.deepEqual(extractOptions(""), []);
});

test("la collecte s'arrête à la première ligne non numérotée", () => {
  const items = extractOptions("1. Oui\n2. Non\n\nBonne journée.");
  assert.equal(items.length, 2);
});

test("les options sont bornées (8 par défaut)", () => {
  const text = Array.from({ length: 15 }, (_, index) => `${index + 1}. Option ${index + 1}`).join("\n");
  assert.equal(extractOptions(text).length, 8);
});

test("aucune option ne transporte d'action exécutable", () => {
  const items = extractOptions("1. Publier le produit\n2. Supprimer le produit");

  for (const item of items) {
    assert.equal(item.actionType, "send_text", "seul un renvoi de texte est autorisé");
    assert.equal(item.data, null, "aucune donnée d'exécution n'est transmise");
    assert.equal(item.value, item.label, "le clic renvoie exactement le libellé");
  }
});

test("un libellé trop long est tronqué (lisibilité mobile)", () => {
  const longLabel = "A".repeat(300);
  const items = extractOptions(`1. ${longLabel}\n2. Court`);
  assert.ok(items[0].label.length <= 120);
});

test("mergeOptions crée un bloc autonome quand aucun payload n'existe", () => {
  const payload = mergeOptions(null, "1. Oui\n2. Non", "conv-1");
  assert.deepEqual(payload, {
    kind: "options",
    conversationId: "conv-1",
    items: [
      { id: "o1", label: "Oui", value: "Oui", actionType: "send_text", data: null },
      { id: "o2", label: "Non", value: "Non", actionType: "send_text", data: null },
    ],
  });
});

test("mergeOptions ajoute les options à un payload existant (cartes + choix)", () => {
  const payload = mergeOptions(
    { kind: "products", items: [{ id: "p1" }] },
    "1. Modifier\n2. Voir la fiche",
    "conv-2",
  ) as { kind: string; options?: { items: unknown[] } };

  assert.equal(payload.kind, "products", "le payload d'origine est conservé");
  assert.equal(payload.options?.items.length, 2);
});

test("rétrocompatibilité : sans option, le payload reste intact", () => {
  const original = { kind: "products", items: [{ id: "p1" }] };
  assert.deepEqual(mergeOptions(original, "Aucun choix ici.", "conv-3"), original);
  assert.equal(mergeOptions(null, "Aucun choix ici.", "conv-3"), null);
});

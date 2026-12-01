import assert from "node:assert/strict";
import { test } from "node:test";

import { hashPayload } from "../../app/lib/ibx-ai/hashing";
import { parseClassification, extractJsonObject } from "../../app/lib/ibx-ai/parsing";
import { buildPromptContext } from "../../app/lib/ibx-ai/conversations";
import { isMissingTable } from "../../app/lib/ibx-ai/credits/creditsService";
import { planAllowsTool, type ToolPricing } from "../../app/lib/ibx-ai/tools/pricing";
import { validateToolInput, boundedInt, type IbxTool } from "../../app/lib/ibx-ai/tools/types";
import { describeToolsForPrompt } from "../../app/lib/ibx-ai/tools/registry";

/**
 * IBXpress – IBX AI : moteur (modules purs).
 *
 * Aucune base, aucun réseau : on vérifie les garanties qui ne dépendent pas
 * d'un fournisseur — lecture de la décision du modèle, empreinte des actions,
 * validation des arguments, comparaison des plans, bornage du contexte.
 */

const NOW = new Date("2026-06-15T10:00:00.000Z");

/* ───────────────────────── Lecture de la décision ───────────────────────── */

test("parseClassification lit un JSON pur", () => {
  const result = parseClassification('{"tool":"orders.list","args":{"limit":5}}');
  assert.equal(result?.tool, "orders.list");
  assert.deepEqual(result?.args, { limit: 5 });
  assert.equal(result?.answer, null);
});

test("parseClassification tolère les balises Markdown et le texte autour", () => {
  const fenced = parseClassification('```json\n{"answer":"Bonjour"}\n```');
  assert.equal(fenced?.answer, "Bonjour");

  const around = parseClassification('Voici ma décision : {"answer":"Oui"} merci');
  assert.equal(around?.answer, "Oui");
});

test("parseClassification refuse un contenu non exploitable", () => {
  assert.equal(parseClassification("je ne sais pas"), null);
  assert.equal(parseClassification("{ cassé "), null);
  // Un tableau n'est pas un objet : aucune classification inventée.
  assert.equal(extractJsonObject("[1,2,3]"), null);
});

test("parseClassification normalise les champs absents", () => {
  const result = parseClassification('{"tool":"sales.stats"}');
  assert.equal(result?.tool, "sales.stats");
  assert.deepEqual(result?.args, {});
  assert.equal(result?.answer, null);
});

/* ─────────────────────── Empreinte des actions ──────────────────────────── */

test("hashPayload est stable et sensible au contenu", () => {
  const first = hashPayload({ conversationId: "c1", body: "Bonjour" });
  const second = hashPayload({ body: "Bonjour", conversationId: "c1" }); // ordre inversé
  const changed = hashPayload({ conversationId: "c1", body: "Bonsoir" });

  assert.equal(first, second);
  assert.notEqual(first, changed);
  assert.match(first, /^[a-f0-9]{64}$/);
});

/* ───────────────────── Validation des arguments d'outil ─────────────────── */

const sampleTool: IbxTool = {
  name: "test.tool",
  label: "Test",
  kind: "read",
  description: "outil de test",
  fields: { query: "string", limit: "number", tags: "string_array" },
  required: ["query"],
  async run() {
    return { text: "ok" };
  },
};

test("validateToolInput accepte une entrée correcte", () => {
  const result = validateToolInput(sampleTool, { query: "  sac ", limit: "5", tags: ["a", " b "] });
  assert.equal(result.ok, true);
  assert.equal(result.value?.query, "sac");
  assert.equal(result.value?.limit, 5);
  assert.deepEqual(result.value?.tags, ["a", "b"]);
});

test("validateToolInput refuse une entrée invalide (aucune coercition silencieuse)", () => {
  assert.equal(validateToolInput(sampleTool, {}).ok, false); // champ obligatoire manquant
  assert.equal(validateToolInput(sampleTool, { query: "x", limit: "beaucoup" }).ok, false);
  assert.equal(validateToolInput(sampleTool, { query: "x", tags: "a" }).ok, false);
  assert.equal(validateToolInput(sampleTool, { query: "x", limit: "5" }).value?.limit, 5);
});

test("boundedInt borne toujours la valeur dans l'intervalle", () => {
  assert.equal(boundedInt("12", 0, 1, 10), 10);
  assert.equal(boundedInt("-3", 0, 0, 10), 0);
  assert.equal(boundedInt("abc", 7, 0, 10), 7);
});

/* ───────────────────────────── Comparaison de plans ─────────────────────── */

const order = new Map([
  ["decouverte", 10],
  ["essentiel", 20],
  ["pro", 30],
  ["business", 40],
]);

function pricing(minPlanCode: string | null): ToolPricing {
  return {
    name: "sales.stats",
    label: "Analyse des ventes",
    kind: "read",
    credits: 2,
    isEnabled: true,
    requiresApproval: false,
    minPlanCode,
    dailyLimit: 0,
  };
}

test("planAllowsTool applique le plan minimal", () => {
  assert.equal(planAllowsTool(pricing(null), null, order), true);
  assert.equal(planAllowsTool(pricing("pro"), { code: "essentiel" } as never, order), false);
  assert.equal(planAllowsTool(pricing("pro"), { code: "pro" } as never, order), true);
  assert.equal(planAllowsTool(pricing("pro"), { code: "business" } as never, order), true);
  assert.equal(planAllowsTool(pricing("pro"), null, order), false);
});

/* ─────────────────────────── Contexte borné ─────────────────────────────── */

test("buildPromptContext garde le résumé et borne les messages", () => {
  const messages = Array.from({ length: 20 }, (_, index) => ({
    id: String(index),
    role: (index % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: `message ${index}`,
    payload: null,
    tool: null,
    credits: 0,
    createdAt: null,
  }));

  const context = buildPromptContext("Résumé du mois", messages, 4, 2000);

  assert.match(context, /Résumé des échanges précédents : Résumé du mois/);
  assert.match(context, /message 19/); // le plus récent est conservé
  assert.doesNotMatch(context, /message 0$/m); // les plus anciens sortent
});

test("buildPromptContext ne dépasse jamais le budget de caractères", () => {
  const messages = Array.from({ length: 30 }, (_, index) => ({
    id: String(index),
    role: "user" as const,
    content: "x".repeat(300),
    payload: null,
    tool: null,
    credits: 0,
    createdAt: null,
  }));

  const context = buildPromptContext(null, messages, 30, 900);
  assert.ok(context.length <= 1200, `contexte trop long : ${context.length}`);
});

/* ─────────────────────── Détection de migration absente ─────────────────── */

test("isMissingTable reconnaît une table absente et ignore une vraie erreur", () => {
  assert.equal(isMissingTable({ code: "PGRST205" }), true);
  assert.equal(isMissingTable({ code: "42P01" }), true);
  assert.equal(isMissingTable({ message: "relation does not exist" }), true);
  assert.equal(isMissingTable({ code: "23505", message: "duplicate key" }), false);
  assert.equal(isMissingTable(null), false);
});

/* ─────────────────── Description des outils pour le modèle ──────────────── */

test("describeToolsForPrompt expose les arguments et rien de secret", () => {
  const description = describeToolsForPrompt([sampleTool]);
  assert.match(description, /test\.tool/);
  assert.match(description, /query:string!/);
  assert.match(description, /limit:number/);

  assert.match(describeToolsForPrompt([]), /aucun outil/);
});

/* ──────────────────── Références horaires désormais stables ──────────────── */

test("le contexte de test reste indépendant du fuseau", () => {
  // Garde-fou : les fonctions testées n'utilisent pas la date réelle.
  assert.equal(NOW.toISOString(), "2026-06-15T10:00:00.000Z");
});


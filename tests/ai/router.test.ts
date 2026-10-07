/**
 * IBXpress – IBX AI Core : routes de decision du MODEL ROUTER.
 *
 * Ces tests verifient la PROMESSE de la plateforme : on declare une FONCTION,
 * jamais un fournisseur. Et quand rien ne peut etre servi, on le dit avec un motif
 * lisible plutot que de basculer en silence.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AI_CAPABILITIES,
  AI_PROVIDERS,
  AI_TASKS,
  type AiCapability,
  type AiProviderName,
} from "../../app/lib/ai/constants";
import {
  availableProviders,
  failoverDecision,
  isProviderAllowed,
  resolveModel,
  routeAiTask,
} from "../../app/lib/ai/router";
import type { AiProviderAvailability, AiSettings } from "../../app/lib/ai/types";

/** Fiche d'etat d'un fournisseur, completee par defaut (texte, configure, modele). */
function makeProvider(input: {
  provider: AiProviderName;
  configured?: boolean;
  capabilities?: readonly AiCapability[];
  model?: string | null;
  missingKeys?: readonly string[];
}): AiProviderAvailability {
  const capability = AI_CAPABILITIES.TEXT;
  const models: Partial<Record<AiCapability, string>> =
    input.model === null ? {} : { [capability]: input.model ?? "modele-test" };

  return {
    provider: input.provider,
    configured: input.configured !== false,
    capabilities: input.capabilities ?? [capability],
    models,
    missingKeys: input.missingKeys ?? [],
    reason: "",
  };
}

function makeSettings(
  overrides: Partial<AiSettings> = {},
): Pick<AiSettings, "enabled" | "disabledTasks" | "enabledProviders" | "routing"> {
  return {
    enabled: true,
    disabledTasks: [],
    enabledProviders: [],
    routing: {},
    ...overrides,
  };
}

const DEEPSEEK = makeProvider({ provider: AI_PROVIDERS.DEEPSEEK, model: "deepseek-chat" });
const GEMINI = makeProvider({ provider: AI_PROVIDERS.GEMINI, model: "gemini-test" });

describe("routage : refus explicites", () => {
  it("refuse tout quand l'IA est coupee", () => {
    const decision = routeAiTask({
      task: AI_TASKS.TRANSLATION,
      settings: makeSettings({ enabled: false }),
      availability: [DEEPSEEK],
    });

    assert.equal(decision.ok, false);
    assert.equal(decision.status, "skipped");
    assert.equal(decision.provider, null);
    assert.match(decision.reason, /désactivée/i);
  });

  it("refuse une fonction coupee par l'administration", () => {
    const decision = routeAiTask({
      task: AI_TASKS.TRANSLATION,
      settings: makeSettings({ disabledTasks: [AI_TASKS.TRANSLATION] }),
      availability: [DEEPSEEK],
    });

    assert.equal(decision.ok, false);
    assert.match(decision.reason, /désactivée par l'administration/i);
  });

  it("refuse une fonction qu'aucun fournisseur configure ne sait servir", () => {
    // DeepSeek ne produit pas d'images : on refuse AVEC un motif, on n'approxime pas.
    const decision = routeAiTask({
      task: AI_TASKS.IMAGE_ENHANCE,
      settings: makeSettings(),
      availability: [DEEPSEEK],
    });

    assert.equal(decision.ok, false);
    assert.equal(decision.provider, null);
    assert.match(decision.reason, /ne sait traiter/i);
  });

  it("refuse une fonction inconnue", () => {
    const decision = routeAiTask({
      task: "fonction-imaginaire",
      settings: makeSettings(),
      availability: [DEEPSEEK],
    });

    assert.equal(decision.ok, false);
    assert.match(decision.reason, /inconnue/i);
  });

  it("sans aucune cle, le motif NOMME les variables a renseigner", () => {
    const unconfigured = makeProvider({
      provider: AI_PROVIDERS.DEEPSEEK,
      configured: false,
      missingKeys: ["DEEPSEEK_API_KEY"],
    });

    const decision = routeAiTask({
      task: AI_TASKS.TRANSLATION,
      settings: makeSettings(),
      availability: [unconfigured],
    });

    assert.equal(decision.ok, false);
    assert.match(decision.reason, /Aucun fournisseur IA n'est configuré/i);
    assert.match(decision.reason, /DEEPSEEK_API_KEY/);
  });
});

describe("routage : choix du fournisseur", () => {
  it("sans routage explicite, le premier fournisseur capable est choisi", () => {
    const decision = routeAiTask({
      task: AI_TASKS.TRANSLATION,
      settings: makeSettings(),
      availability: [GEMINI, DEEPSEEK],
    });

    assert.equal(decision.ok, true);
    assert.equal(decision.provider, AI_PROVIDERS.GEMINI);
    assert.equal(decision.model, "gemini-test");
  });

  it("un routage explicite est prioritaire", () => {
    const decision = routeAiTask({
      task: AI_TASKS.TRANSLATION,
      settings: makeSettings({ routing: { translation: { provider: AI_PROVIDERS.DEEPSEEK } } }),
      availability: [GEMINI, DEEPSEEK],
    });

    assert.equal(decision.ok, true);
    assert.equal(decision.provider, AI_PROVIDERS.DEEPSEEK);
  });

  it("le modele du routage remplace celui du fournisseur", () => {
    const decision = routeAiTask({
      task: AI_TASKS.TRANSLATION,
      settings: makeSettings({
        routing: { translation: { provider: AI_PROVIDERS.DEEPSEEK, model: "modele-impose" } },
      }),
      availability: [DEEPSEEK],
    });

    assert.equal(decision.ok, true);
    assert.equal(decision.model, "modele-impose");
  });

  it("un routage vers un fournisseur NON CONFIGURE est signale, sans bascule silencieuse", () => {
    const decision = routeAiTask({
      task: AI_TASKS.TRANSLATION,
      settings: makeSettings({ routing: { translation: { provider: AI_PROVIDERS.GEMINI } } }),
      availability: [DEEPSEEK, makeProvider({ provider: AI_PROVIDERS.GEMINI, configured: false })],
    });

    assert.equal(decision.ok, false);
    assert.equal(decision.provider, null);
    assert.match(decision.reason, /n'est pas configuré/i);
  });

  it("un routage vers un fournisseur NON AUTORISE est refuse", () => {
    const decision = routeAiTask({
      task: AI_TASKS.TRANSLATION,
      settings: makeSettings({
        enabledProviders: [AI_PROVIDERS.DEEPSEEK],
        routing: { translation: { provider: AI_PROVIDERS.GEMINI } },
      }),
      availability: [DEEPSEEK, GEMINI],
    });

    assert.equal(decision.ok, false);
    assert.match(decision.reason, /pas autorisé/i);
  });

  it("un fournisseur configure mais sans modele n'est pas utilise", () => {
    const decision = routeAiTask({
      task: AI_TASKS.TRANSLATION,
      settings: makeSettings(),
      availability: [makeProvider({ provider: AI_PROVIDERS.DEEPSEEK, model: null }), GEMINI],
    });

    assert.equal(decision.ok, true);
    assert.equal(decision.provider, AI_PROVIDERS.GEMINI);
  });
});

describe("helpers du routeur", () => {
  it("une liste vide de fournisseurs autorises = tous autorises", () => {
    assert.equal(isProviderAllowed(AI_PROVIDERS.DEEPSEEK, []), true);
    assert.equal(isProviderAllowed(AI_PROVIDERS.DEEPSEEK, [AI_PROVIDERS.GEMINI]), false);
  });

  it("availableProviders ecarte non configures et non autorises", () => {
    const list = availableProviders(
      [DEEPSEEK, GEMINI, makeProvider({ provider: AI_PROVIDERS.OPENAI, configured: false })],
      AI_CAPABILITIES.TEXT,
      [AI_PROVIDERS.DEEPSEEK],
    );

    assert.deepEqual(
      list.map((entry) => entry.provider),
      [AI_PROVIDERS.DEEPSEEK],
    );
  });

  it("resolveModel : la surcharge explicite gagne sur le modele declare", () => {
    assert.equal(resolveModel(DEEPSEEK, AI_CAPABILITIES.TEXT, "  impose  "), "impose");
    assert.equal(resolveModel(DEEPSEEK, AI_CAPABILITIES.TEXT, ""), "deepseek-chat");
    assert.equal(resolveModel(DEEPSEEK, AI_CAPABILITIES.TEXT), "deepseek-chat");
  });

  it("le repli apres echec ne repropose pas un fournisseur deja essaye", () => {
    const input = {
      task: AI_TASKS.TRANSLATION,
      settings: makeSettings(),
      availability: [DEEPSEEK, GEMINI],
    };

    const next = failoverDecision(input, [AI_PROVIDERS.DEEPSEEK]);
    assert.equal(next.ok, true);
    assert.equal(next.provider, AI_PROVIDERS.GEMINI);

    const none = failoverDecision(input, [AI_PROVIDERS.DEEPSEEK, AI_PROVIDERS.GEMINI]);
    assert.equal(none.ok, false);
    assert.match(none.reason, /Aucun autre fournisseur/i);
  });
});


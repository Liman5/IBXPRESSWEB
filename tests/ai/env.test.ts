/**
 * IBXpress – IBX AI Core : « choisir l'IA » par variables d'environnement.
 *
 * Ces tests protègent une promesse d'exploitation : changer de fournisseur ou de
 * modèle NE DEMANDE AUCUN REDÉPLOIEMENT DE CODE — et une valeur erronée ne doit
 * jamais empêcher l'IA de fonctionner.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AI_CAPABILITIES, AI_CAPABILITY_ENV, AI_ENV } from "../../app/lib/ai/constants";
import {
  PROVIDER_ORDER,
  declaredModels,
  listProviderAvailability,
  providerOrder,
} from "../../app/lib/ai/providers/registry";

/** Exécute `run` avec des variables d'environnement temporaires, puis restaure. */
function withEnv<T>(vars: Record<string, string | undefined>, run: () => T): T {
  const saved = Object.entries(vars).map(([key, value]) => [key, process.env[key]] as const);
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const PROVIDER_KEY = AI_ENV.DEFAULT_PROVIDER;
const TEXT_MODEL_KEY = AI_CAPABILITY_ENV[AI_CAPABILITIES.TEXT];
const EMBED_MODEL_KEY = AI_CAPABILITY_ENV[AI_CAPABILITIES.EMBED];
const DEEPSEEK_MODEL_KEY = "IBX_AI_DEEPSEEK_MODEL";

describe("choisir le fournisseur", () => {
  it("sans variable, l'ordre reste celui du code", () => {
    withEnv({ [PROVIDER_KEY]: undefined }, () => {
      assert.deepEqual(providerOrder(), PROVIDER_ORDER);
    });
  });

  it("le fournisseur choisi passe en premier, sans en perdre aucun", () => {
    withEnv({ [PROVIDER_KEY]: "gemini" }, () => {
      assert.equal(providerOrder()[0], "gemini");
      assert.equal(providerOrder().length, PROVIDER_ORDER.length);
    });
  });

  it("une valeur inconnue est ignorée : l'IA continue de fonctionner", () => {
    withEnv({ [PROVIDER_KEY]: "mistral" }, () => {
      assert.deepEqual(providerOrder(), PROVIDER_ORDER);
    });
    withEnv({ [PROVIDER_KEY]: "none" }, () => {
      assert.deepEqual(providerOrder(), PROVIDER_ORDER);
    });
  });

  it("l'état des fournisseurs suit le fournisseur choisi", () => {
    withEnv({ [PROVIDER_KEY]: "openai" }, () => {
      assert.equal(listProviderAvailability()[0]?.provider, "openai");
    });
  });
});

describe("choisir le modèle", () => {
  it("un modèle par CAPACITÉ s'applique à tous les fournisseurs", () => {
    withEnv({ [TEXT_MODEL_KEY]: "modele-texto-impose", [EMBED_MODEL_KEY]: "modele-vecteurs" }, () => {
      for (const entry of listProviderAvailability()) {
        // Un fournisseur n'est interrogé que sur les capacités qu'il implémente :
        // comparer un modèle de vecteurs à un fournisseur qui n'en produit pas
        // n'aurait aucun sens.
        if (entry.capabilities.includes(AI_CAPABILITIES.TEXT)) {
          assert.equal(
            entry.models[AI_CAPABILITIES.TEXT],
            "modele-texto-impose",
            `${entry.provider} (texte)`,
          );
        }
        if (entry.capabilities.includes(AI_CAPABILITIES.EMBED)) {
          assert.equal(
            entry.models[AI_CAPABILITIES.EMBED],
            "modele-vecteurs",
            `${entry.provider} (vecteurs)`,
          );
        }
      }
    });
  });

  it("le modèle par FOURNISSEUR sert quand aucune capacité n'est imposée", () => {
    withEnv({ [TEXT_MODEL_KEY]: undefined, [DEEPSEEK_MODEL_KEY]: "deepseek-perso" }, () => {
      const deepseek = listProviderAvailability().find((entry) => entry.provider === "deepseek");

      assert.equal(deepseek?.models[AI_CAPABILITIES.TEXT], "deepseek-perso");
      // Il ne touche PAS les autres capacités : un modèle de texte ne produit pas
      // de vecteurs, et le laisser croire fausserait tout l'index.
      assert.notEqual(deepseek?.models[AI_CAPABILITIES.EMBED], "deepseek-perso");
    });
  });

  it("declaredModels expose les modèles réellement utilisés", () => {
    withEnv({ [EMBED_MODEL_KEY]: "modele-vecteurs" }, () => {
      const rows = declaredModels().filter((row) => row.capability === AI_CAPABILITIES.EMBED);

      assert.ok(rows.length >= 2, "OpenAI et Gemini savent produire des vecteurs");
      assert.ok(rows.every((row) => row.model === "modele-vecteurs"));
      assert.ok(rows.every((row) => row.fromEnv === true));
    });
  });
});

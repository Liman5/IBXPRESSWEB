/**
 * IBXpress – IBX AI Core : REGISTRE des fournisseurs (SERVEUR UNIQUEMENT).
 *
 * C'est le SEUL endroit qui associe un nom de fournisseur a son adaptateur, et le
 * seul qui regarde l'environnement pour savoir ce qui est REELLEMENT utilisable.
 *
 * Consequence voulue : l'AI Core ne code jamais « DeepSeek » en dur. Ajouter un
 * fournisseur = ecrire un adaptateur et l'ajouter ici ; rien d'autre ne bouge.
 */

import {
  AI_CAPABILITIES,
  AI_CAPABILITY_ENV,
  AI_ENV,
  AI_PROVIDER_ENV,
  AI_PROVIDER_VALUES,
  isAiProviderName,
  type AiCapability,
  type AiProviderName,
} from "../constants";
import type { AiProviderAvailability } from "../types";
import { deepseekAdapter } from "./deepseek";
import { geminiAdapter } from "./gemini";
import { noneAdapter } from "./none";
import { openaiAdapter } from "./openai";
import { readEnv, type AiProviderAdapter } from "./types";

/** Ordre STABLE d'essai, independant de toute configuration. */
export const PROVIDER_ORDER: readonly AiProviderName[] = AI_PROVIDER_VALUES;

/**
 * Ordre d'essai REELLEMENT utilise.
 *
 * `IBX_AI_DEFAULT_PROVIDER` place un fournisseur en tete (ex. gemini) sans rien
 * coder en dur : c'est la facon la plus simple de « choisir l'IA » quand plusieurs
 * cles sont presentes. Un routage defini dans l'administration reste prioritaire
 * (le routeur le traite avant cet ordre).
 *
 * Une valeur inconnue est IGNOREE en silence : elle ne doit jamais empecher l'IA
 * de fonctionner (on retombe sur l'ordre stable).
 */
export function providerOrder(): readonly AiProviderName[] {
  const preferred = readEnv(AI_ENV.DEFAULT_PROVIDER);
  if (!preferred) return PROVIDER_ORDER;

  const normalized = preferred.trim().toLowerCase();
  if (!isAiProviderName(normalized) || normalized === "none") return PROVIDER_ORDER;

  return [normalized, ...PROVIDER_ORDER.filter((provider) => provider !== normalized)];
}

const ADAPTERS: Record<AiProviderName, AiProviderAdapter> = {
  deepseek: deepseekAdapter,
  gemini: geminiAdapter,
  openai: openaiAdapter,
  none: noneAdapter,
};

/** Adaptateur d'un fournisseur, ou `null` si le nom est inconnu. */
export function getProviderAdapter(name: string): AiProviderAdapter | null {
  return (ADAPTERS as Record<string, AiProviderAdapter>)[name] ?? null;
}

/**
 * Prefixes de noms de modeles, par fournisseur. Sert a ne JAMAIS envoyer le nom
 * d'un modele d'un fournisseur a un autre (ex. `gemini-3.8-flash` a DeepSeek :
 * erreur 400, appel perdu).
 */
const MODEL_PREFIXES: Record<string, readonly string[]> = {
  deepseek: ["deepseek"],
  gemini: ["gemini", "imagen", "veo"],
  openai: ["gpt", "chatgpt", "o1", "o3", "o4", "dall-e", "text-embedding", "whisper"],
};

/**
 * Un modele impose par CAPACITE vise le fournisseur dont il porte le prefixe.
 * Un nom qui n'appartient a aucun fournisseur connu reste valable pour tous
 * (comportement historique).
 */
export function modelBelongsToProvider(model: string, provider: string): boolean {
  const name = model.trim().toLowerCase();
  const owner = Object.entries(MODEL_PREFIXES).find(([, prefixes]) =>
    prefixes.some((prefix) => name.startsWith(prefix)),
  );
  return owner ? owner[0] === provider : true;
}

/** Modeles declares par un adaptateur (surcharge d'environnement appliquee). */
export function declaredModelsFor(
  adapter: AiProviderAdapter,
): { capability: AiCapability; model: string; fromEnv: boolean }[] {
  const providerOverride = readEnv(AI_PROVIDER_ENV[adapter.name].modelOverride);

  return adapter.capabilities.flatMap((capability) => {
    // 1) Modele impose par CAPACITE (tous fournisseurs) : le reglage le plus direct.
    const capabilityOverride = readEnv(AI_CAPABILITY_ENV[capability]);
    if (capabilityOverride && modelBelongsToProvider(capabilityOverride, adapter.name)) {
      return [{ capability, model: capabilityOverride, fromEnv: true }];
    }

    // 2) Modele impose pour CE fournisseur : il ne vise que le texte, seule
    // capacite dont le nom de modele change assez souvent pour etre reglable sans
    // code.
    const useProviderOverride =
      capability === AI_CAPABILITIES.TEXT && providerOverride !== null;
    const model = useProviderOverride ? providerOverride : adapter.defaultModels[capability];

    return typeof model === "string" && model.length > 0
      ? [{ capability, model, fromEnv: useProviderOverride === true }]
      : [];
  });
}

/**
 * Etat de chaque fournisseur, lu dans l'environnement du serveur.
 *
 * `configured` vaut faux des qu'une variable exigee manque : dans ce cas, le
 * fournisseur n'est JAMAIS appele et l'utilisateur recoit un motif qui nomme la
 * cle manquante, au lieu d'une erreur technique.
 */
export function listProviderAvailability(): AiProviderAvailability[] {
  return providerOrder().map((provider) => {
    const adapter = ADAPTERS[provider];
    const missingKeys = adapter.requiredEnvKeys.filter((key) => readEnv(key) === null);

    const models: Partial<Record<AiCapability, string>> = {};
    for (const entry of declaredModelsFor(adapter)) models[entry.capability] = entry.model;

    return {
      provider,
      configured: missingKeys.length === 0,
      capabilities: adapter.capabilities,
      models,
      missingKeys,
      reason:
        missingKeys.length === 0
          ? ""
          : `${adapter.label} n'est pas configuré : variable(s) absente(s) — ${missingKeys.join(", ")}.`,
    };
  });
}

export function findProviderAvailability(
  name: string,
): AiProviderAvailability | null {
  return listProviderAvailability().find((entry) => entry.provider === name) ?? null;
}

export interface DeclaredModel {
  provider: AiProviderName;
  label: string;
  capability: AiCapability;
  model: string;
  fromEnv: boolean;
}

/**
 * Tous les modeles declares (fournisseur + capacite).
 *
 * Sert a l'ecran des prix : l'administration CHOISIT un modele dans la liste au
 * lieu de taper son nom, ce qui evite une faute de frappe qui rendrait le cout
 * inconnu pour toujours.
 */
export function declaredModels(): DeclaredModel[] {
  return providerOrder().flatMap((provider) => {
    const adapter = ADAPTERS[provider];
    return declaredModelsFor(adapter).map((entry) => ({
      provider,
      label: adapter.label,
      capability: entry.capability,
      model: entry.model,
      fromEnv: entry.fromEnv,
    }));
  });
}

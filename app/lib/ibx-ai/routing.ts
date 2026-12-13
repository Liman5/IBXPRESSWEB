/**
 * IBXpress – IBX AI : ROUTAGE DES MODÈLES (serveur).
 *
 * Objectif économique : la tâche la plus simple utilise le modèle le moins cher.
 * On RÉUTILISE les adaptateurs existants (`app/lib/ai/providers`) sans modifier
 * un seul fichier de l'IA historique : on ne fait qu'appeler `completeText`.
 *
 * Un seul fournisseur est appelé par défaut. Le repli n'intervient qu'en cas
 * d'échec technique, et UNE seule fois : jamais de boucle de tentatives.
 */

import type { AiCapability } from "../ai/constants";
import { getProviderAdapter, listProviderAvailability } from "../ai/providers/registry";
import { HttpError } from "../http";

/** Classes de tâches (aucun nom de modèle n'est écrit en dur ici). */
export type ModelClass = "classify" | "quick" | "standard" | "advanced";

interface ClassBudget {
  maxOutputTokens: number;
  timeoutMs: number;
  capability: AiCapability;
}

/** Budgets volontairement serrés : un agent ne doit pas produire un roman. */
const CLASS_BUDGET: Record<ModelClass, ClassBudget> = {
  classify: { maxOutputTokens: 600, timeoutMs: 15_000, capability: "text" },
  quick: { maxOutputTokens: 500, timeoutMs: 25_000, capability: "text" },
  standard: { maxOutputTokens: 900, timeoutMs: 35_000, capability: "text" },
  advanced: { maxOutputTokens: 1400, timeoutMs: 45_000, capability: "text" },
};

export interface RouteChoice {
  provider: string;
  model: string;
  maxOutputTokens: number;
  timeoutMs: number;
}

/**
 * Choisit fournisseur + modèle pour une classe de tâche, parmi ce qui est
 * RÉELLEMENT configuré (clé présente). Aucun nom de modèle n'est écrit ici :
 * ils viennent des adaptateurs (et de leurs variables d'environnement).
 */
export function pickRoute(modelClass: ModelClass): RouteChoice | null {
  const budget = CLASS_BUDGET[modelClass];
  const available = listProviderAvailability().filter(
    (entry) => entry.configured && entry.capabilities.includes(budget.capability),
  );

  if (available.length === 0) return null;

  const chosen = available[0];
  const model = chosen.models[budget.capability];
  if (!model) return null;

  return {
    provider: chosen.provider,
    model,
    maxOutputTokens: budget.maxOutputTokens,
    timeoutMs: budget.timeoutMs,
  };
}

export function textStreamingConfigured(){
  const route=pickRoute("quick");
  return route?.provider==="deepseek"||route?.provider==="openai";
}

export interface TextCallResult {
  ok: boolean;
  text: string;
  provider: string | null;
  model: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  reason: string;
}

/**
 * Appelle le modèle pour une classe de tâche, avec au plus UN repli.
 * Ne lève jamais d'exception pour une panne fournisseur : renvoie `ok:false`
 * avec un motif lisible, pour que l'interface puisse proposer « Réessayer ».
 */
export async function callText(
  modelClass: ModelClass,
  system: string,
  user: string,
  options?: {signal?:AbortSignal;onDelta?:(text:string)=>void},
): Promise<TextCallResult> {
  const budget = CLASS_BUDGET[modelClass];
  const candidates = listProviderAvailability().filter(
    (entry) => entry.configured && entry.capabilities.includes(budget.capability),
  );

  if (candidates.length === 0) {
    return {
      ok: false,
      text: "",
      provider: null,
      model: null,
      tokensIn: null,
      tokensOut: null,
      reason:
        "Aucun fournisseur d'IA n'est configuré sur ce serveur. Ajoutez une clé (DEEPSEEK_API_KEY, GEMINI_API_KEY ou OPENAI_API_KEY).",
    };
  }

  let lastReason = "";
  let streamed = false;

  /* Au plus DEUX tentatives : fournisseur principal puis un seul repli. */
  for (const candidate of candidates.slice(0, 2)) {
    if(options?.signal?.aborted || streamed)break;
    const adapter = getProviderAdapter(candidate.provider);
    const model = candidate.models[budget.capability];
    if (!adapter || !model) continue;

    try {
      const result = await adapter.completeText({
        signal:options?.signal,
        onDelta:options?.onDelta ? text=>{streamed=true;options.onDelta?.(text)} : undefined,
        model,
        system,
        user,
        maxOutputTokens: budget.maxOutputTokens,
        timeoutMs: budget.timeoutMs,
      });

      if (result.ok && typeof result.text === "string" && result.text.trim().length > 0) {
        return {
          ok: true,
          text: result.text.trim(),
          provider: candidate.provider,
          model,
          tokensIn: result.tokensIn,
          tokensOut: result.tokensOut,
          reason: "",
        };
      }
      lastReason = result.reason || "Réponse vide du fournisseur.";
    } catch (error) {
      lastReason = error instanceof Error ? error.message : "Erreur fournisseur inconnue.";
    }
  }

  return {
    ok: false,
    text: "",
    provider: null,
    model: null,
    tokensIn: null,
    tokensOut: null,
    reason: lastReason || "Le fournisseur d'IA n'a pas répondu.",
  };
}

/** Lecture d'image (analyse photo produit) — même principe, un seul repli. */
export function visionConfigured(){
 return listProviderAvailability().some(entry=>entry.configured&&entry.capabilities.includes("vision")&&entry.models.vision&&
 (entry.provider!=="deepseek"||["deepseek-flash","deepseek-v4-flash","deepseek-v4-flash-vision-exp"].includes(entry.models.vision)));
}
export async function callVision(input: {
  system: string;
  user: string;
  mimeType: string;
  dataBase64: string;
  maxOutputTokens?: number;
}): Promise<TextCallResult> {
  const candidates = listProviderAvailability().filter(
    (entry) => entry.configured && entry.capabilities.includes("vision") && (entry.provider!=="deepseek" || ["deepseek-flash","deepseek-v4-flash","deepseek-v4-flash-vision-exp"].includes(entry.models.vision??"")),
  );

  if (candidates.length === 0) {
    return {
      ok: false,
      text: "",
      provider: null,
      model: null,
      tokensIn: null,
      tokensOut: null,
      reason: "Aucun fournisseur ne gère l'analyse d'image sur ce serveur.",
    };
  }

  let lastReason = "";
  for (const candidate of candidates.slice(0, 2)) {
    const adapter = getProviderAdapter(candidate.provider);
    const model = candidate.models.vision;
    if (!adapter?.completeVision || !model) continue;

    try {
      const result = await adapter.completeVision({
        model,
        system: input.system,
        user: input.user,
        mimeType: input.mimeType,
        dataBase64: input.dataBase64,
        maxOutputTokens: input.maxOutputTokens ?? 800,
        timeoutMs: 40_000,
      });

      if (result.ok && typeof result.text === "string" && result.text.trim().length > 0) {
        return {
          ok: true,
          text: result.text.trim(),
          provider: candidate.provider,
          model,
          tokensIn: result.tokensIn,
          tokensOut: result.tokensOut,
          reason: "",
        };
      }
      lastReason = result.reason || "Analyse d'image vide.";
    } catch (error) {
      lastReason = error instanceof Error ? error.message : "Erreur vision inconnue.";
    }
  }

  return {
    ok: false,
    text: "",
    provider: null,
    model: null,
    tokensIn: null,
    tokensOut: null,
    reason: lastReason || "L'analyse d'image a échoué.",
  };
}

/** Vérifie qu'au moins un fournisseur est prêt (message clair sinon). */
export function assertProviderConfigured(): void {
  const ready = listProviderAvailability().some((entry) => entry.configured);
  if (!ready) {
    throw new HttpError(
      503,
      "IBX AI n'a aucun fournisseur configuré : ajoutez une clé d'API côté serveur.",
      { code: "no_provider" },
    );
  }
}


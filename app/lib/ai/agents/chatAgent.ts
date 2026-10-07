/**
 * IBXpress – Agent CHAT : aide à écrire un message (SERVEUR UNIQUEMENT).
 *
 * Usage : le bouton « Reformuler / Raccourcir / Traduire » d'une conversation.
 * La personne garde TOUJOURS la main : l'IA remplit la zone de saisie, elle
 * n'envoie jamais un message à sa place.
 *
 * La traduction n'est jamais automatique : c'est la personne qui la demande
 * (contrôle du coût, et respect de ce qui est dit).
 */

import { AI_REASONS, AI_LIMITS, AI_TASKS, type AiStatus, type AiSurface } from "../constants";
import { runAiTask } from "../facade";
import { sanitizeModelText } from "../promptGuards";
import { translateText } from "../translations";
import type { AiServiceClient } from "../types";

export const CHAT_MODES = {
  REWRITE: "reformuler",
  SHORTEN: "raccourcir",
  PROFESSIONAL: "professionnel",
  TRANSLATE: "traduire",
} as const;

export type ChatMode = (typeof CHAT_MODES)[keyof typeof CHAT_MODES];

export const CHAT_MODE_VALUES: readonly ChatMode[] = [
  CHAT_MODES.REWRITE,
  CHAT_MODES.SHORTEN,
  CHAT_MODES.PROFESSIONAL,
  CHAT_MODES.TRANSLATE,
];

export function isChatMode(value: unknown): value is ChatMode {
  return typeof value === "string" && (CHAT_MODE_VALUES as readonly string[]).includes(value);
}

export interface ChatDraftResult {
  ok: boolean;
  status: AiStatus;
  mode: ChatMode;
  /** Texte proposé, ou `null` quand rien n'a été produit. */
  text: string | null;
  reason: string;
  provider: string | null;
  model: string | null;
  costUsd: number | null;
  cacheHit: boolean;
}

/** Consigne système propre au mode demandé. */
export function chatSystemPrompt(mode: ChatMode, targetLanguage?: string | null): string {
  const common = [
    "Tu aides une personne à écrire un message dans une conversation de marketplace.",
    "Réponds UNIQUEMENT par le message final, sans commentaire ni guillemets.",
    "Ne change jamais les faits : montants, dates, quantités, références et noms restent identiques.",
    "N'ajoute aucune promesse ni information absente du message d'origine.",
  ];

  if (mode === CHAT_MODES.SHORTEN) {
    return [...common, "Objectif : dire la même chose en beaucoup moins de mots, sans perdre l'essentiel."].join("\n");
  }
  if (mode === CHAT_MODES.PROFESSIONAL) {
    return [...common, "Objectif : ton professionnel, poli et clair, sans familiarité excessive."].join("\n");
  }
  if (mode === CHAT_MODES.TRANSLATE) {
    return [
      ...common,
      `Objectif : traduire le message vers la langue « ${targetLanguage ?? "en"} ».`,
      "Ne traduis pas les marques, les montants ni les numéros.",
    ].join("\n");
  }
  return [...common, "Objectif : reformuler pour être plus clair et plus fluide, même longueur environ."].join("\n");
}

/** Demande adressée au modèle. */
export function buildChatUserPrompt(text: string): string {
  return `Message à retravailler :\n${String(text ?? "").trim()}`;
}

/**
 * Prépare une proposition de message.
 *
 * Pour le mode « traduire », on réutilise le cache de traduction : une même
 * demande n'est jamais payée deux fois.
 */
export async function draftChatMessage(input: {
  supabase: AiServiceClient;
  text: string;
  mode: ChatMode;
  targetLanguage?: string | null;
  sourceLanguage?: string | null;
  userId?: string | null;
  surface?: AiSurface;
}): Promise<ChatDraftResult> {
  const text = typeof input.text === "string" ? input.text.trim() : "";

  if (text.length === 0) {
    return {
      ok: false,
      status: "skipped",
      mode: input.mode,
      text: null,
      reason: AI_REASONS.EMPTY_INPUT,
      provider: null,
      model: null,
      costUsd: null,
      cacheHit: false,
    };
  }

  if (input.mode === CHAT_MODES.TRANSLATE) {
    const translated = await translateText({
      supabase: input.supabase,
      text,
      target: input.targetLanguage ?? "en",
      source: input.sourceLanguage ?? null,
      userId: input.userId ?? null,
      surface: input.surface,
    });

    return {
      ok: translated.ok,
      status: translated.status,
      mode: input.mode,
      text: translated.translation,
      reason: translated.reason,
      provider: translated.provider,
      model: translated.model,
      costUsd: translated.costUsd,
      cacheHit: translated.cacheHit,
    };
  }

  const result = await runAiTask({
    task: AI_TASKS.CHAT,
    text: buildChatUserPrompt(text),
    system: chatSystemPrompt(input.mode, input.targetLanguage ?? null),
    supabase: input.supabase,
    userId: input.userId ?? null,
    surface: input.surface,
    maxOutputTokens: 500,
  });

  const draft = result.ok ? sanitizeModelText(result.text, AI_LIMITS.MAX_TEXT_CHARS) : null;

  return {
    ok: draft !== null,
    status: draft === null && result.ok ? "failed" : result.status,
    mode: input.mode,
    text: draft,
    reason:
      draft === null && result.ok
        ? "Le modèle n'a renvoyé aucun texte exploitable."
        : result.reason,
    provider: result.provider,
    model: result.model,
    costUsd: result.costUsd,
    cacheHit: result.cacheHit,
  };
}

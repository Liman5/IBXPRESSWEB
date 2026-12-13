/**
 * IBXpress – IBX AI Core : adaptateur DeepSeek (SERVEUR UNIQUEMENT).
 *
 * La cle reste ici : `DEEPSEEK_API_KEY`, jamais prefixee NEXT_PUBLIC_, jamais
 * envoyee au navigateur ni au telephone.
 */

import { AI_CAPABILITIES, AI_PROVIDERS, AI_PROVIDER_ENV } from "../constants";
import { completeChatCompletions } from "./openaiCompatible";
import { readEnv, skippedResult, type AiProviderAdapter } from "./types";

const ENDPOINT = "https://api.deepseek.com/v1/chat/completions";
const DEFAULT_TEXT_MODEL = "deepseek-flash";

/**
 * RAISONNEMENT DEEPSEEK : sur la famille V4 (`deepseek-flash`, `deepseek-v4-*`)
 * le mode « thinking » est ACTIVE PAR DEFAUT. Les jetons de raisonnement sont
 * decomptes dans `max_tokens` : avec un budget serre (classification JSON,
 * 600 jetons) la reponse pouvait etre vide ou coupee, et chaque appel est plus
 * lent et plus cher. Pour le chat commercial on le coupe, comme pour Gemini.
 * Les autres noms (anciens modeles) ne recoivent PAS ce champ (erreur 400).
 */
export function deepseekThinkingFor(model: unknown): { type: "disabled" } | null {
  if (typeof model !== "string") return null;
  return /^deepseek-(flash|v4)/i.test(model.trim()) ? { type: "disabled" } : null;
}

export const deepseekAdapter: AiProviderAdapter = {
  name: AI_PROVIDERS.DEEPSEEK,
  label: "DeepSeek",
  capabilities: [AI_CAPABILITIES.TEXT, AI_CAPABILITIES.VISION],
  requiredEnvKeys: [AI_PROVIDER_ENV.deepseek.apiKey],
  defaultModels: {
    [AI_CAPABILITIES.TEXT]: DEFAULT_TEXT_MODEL,
    /* `deepseek-flash` lit aussi les images (JPEG, PNG, WebP, GIF). */
    [AI_CAPABILITIES.VISION]: DEFAULT_TEXT_MODEL,
  },

  apiKey(): string | null {
    return readEnv(AI_PROVIDER_ENV.deepseek.apiKey);
  },

  async completeText(request) {
    const apiKey = deepseekAdapter.apiKey();
    if (!apiKey) {
      return skippedResult(
        "DeepSeek n'est pas configuré : définissez DEEPSEEK_API_KEY sur le serveur.",
      );
    }

    return completeChatCompletions({
      url: ENDPOINT,
      apiKey,
      signal: request.signal,
      onDelta: request.onDelta,
      model: request.model,
      system: request.system,
      user: request.user,
      maxOutputTokens: request.maxOutputTokens,
      timeoutMs: request.timeoutMs,
      providerLabel: "DeepSeek",
      extraBody: (() => {
        const thinking = deepseekThinkingFor(request.model);
        return thinking ? { thinking } : undefined;
      })(),
    });
  },

  /** LECTURE d'image : même modèle que le texte, image envoyée en data URL. */
  async completeVision(request) {
    const apiKey = deepseekAdapter.apiKey();
    if (!apiKey) {
      return skippedResult(
        "DeepSeek n'est pas configuré : définissez DEEPSEEK_API_KEY sur le serveur.",
      );
    }

    return completeChatCompletions({
      url: ENDPOINT,
      apiKey,
      model: request.model,
      system: request.system,
      user: request.user,
      imageDataUrl: `data:${request.mimeType};base64,${request.dataBase64}`,
      maxOutputTokens: request.maxOutputTokens,
      timeoutMs: request.timeoutMs,
      providerLabel: "DeepSeek (image)",
      extraBody: (() => {
        const thinking = deepseekThinkingFor(request.model);
        return thinking ? { thinking } : undefined;
      })(),
    });
  },
};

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
const DEFAULT_TEXT_MODEL = "deepseek-chat";

export const deepseekAdapter: AiProviderAdapter = {
  name: AI_PROVIDERS.DEEPSEEK,
  label: "DeepSeek",
  capabilities: [AI_CAPABILITIES.TEXT],
  requiredEnvKeys: [AI_PROVIDER_ENV.deepseek.apiKey],
  defaultModels: { [AI_CAPABILITIES.TEXT]: DEFAULT_TEXT_MODEL },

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
      model: request.model,
      system: request.system,
      user: request.user,
      maxOutputTokens: request.maxOutputTokens,
      timeoutMs: request.timeoutMs,
      providerLabel: "DeepSeek",
    });
  },
};

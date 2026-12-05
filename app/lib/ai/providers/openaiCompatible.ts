/**
 * IBXpress – IBX AI Core : appel « chat completions » compatible OpenAI.
 *
 * Deux fournisseurs de la plateforme parlent ce dialecte (DeepSeek et OpenAI) :
 * le partager evite deux implementations qui divergeraient. Le format etant
 * normalise, un modele peut etre corrige ou remplace sans toucher aux agents.
 */

import { AI_LIMITS } from "../constants";
import { requestProviderJson } from "./http";
import {
  elapsedMs,
  failedResult,
  safeTokenCount,
  successResult,
  type ProviderCallResult,
} from "./types";

interface ChatCompletionsPayload {
  choices?: { message?: { content?: unknown } }[];
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  error?: { message?: unknown };
}

export interface ChatCompletionsRequest {
  url: string;
  apiKey: string;
  model: string;
  system: string;
  user: string;
  maxOutputTokens: number;
  timeoutMs?: number;
  /** Libelle du fournisseur, utilise dans les motifs lisibles. */
  providerLabel: string;
  /**
   * Champs SUPPLEMENTAIRES du corps (ex. `thinking` de DeepSeek). Vide par
   * defaut : un fournisseur qui ne comprend pas un champ ne doit jamais le
   * recevoir (erreur 400 = appel perdu).
   */
  extraBody?: Record<string, unknown>;
  /**
   * Image jointe a la question (LECTURE d'image) : URL `data:` complete
   * (`data:image/jpeg;base64,...`). Absente = question texte seule.
   */
  imageDataUrl?: string;
}

/**
 * Genere un texte. Un refus ou une panne devient un resultat `failed` avec un
 * motif : l'appelant ne recoit JAMAIS un texte vide presente comme un succes.
 */
export async function completeChatCompletions(
  request: ChatCompletionsRequest,
): Promise<ProviderCallResult> {
  const startedAt = Date.now();

  const response = await requestProviderJson<ChatCompletionsPayload>({
    url: request.url,
    method: "POST",
    headers: { Authorization: `Bearer ${request.apiKey}` },
    timeoutMs: request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
    body: {
      model: request.model,
      messages: [
        { role: "system", content: request.system },
        {
          role: "user",
          content: request.imageDataUrl
            ? [
                { type: "text", text: request.user },
                { type: "image_url", image_url: { url: request.imageDataUrl } },
              ]
            : request.user,
        },
      ],
      max_tokens: request.maxOutputTokens,
      temperature: 0,
      stream: false,
      ...(request.extraBody ?? {}),
    },
  });

  const latency = elapsedMs(startedAt);

  if (!response.ok) {
    const detail =
      typeof response.payload?.error?.message === "string"
        ? ` ${response.payload.error.message}`
        : "";
    return failedResult(`${request.providerLabel} : ${response.error}${detail}`, latency);
  }

  const content = response.payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim().length === 0) {
    return failedResult(`${request.providerLabel} : réponse vide du modèle.`, latency);
  }

  return successResult({
    text: content,
    tokensIn: safeTokenCount(response.payload?.usage?.prompt_tokens),
    tokensOut: safeTokenCount(response.payload?.usage?.completion_tokens),
    latencyMs: latency,
  });
}

/**
 * IBXpress – IBX AI Core : adaptateur Google Gemini (SERVEUR UNIQUEMENT).
 *
 * La cle reste ici : `GEMINI_API_KEY`. Elle est transmise par EN-TETE
 * (`x-goog-api-key`) et non dans l'URL : une cle dans une adresse se retrouve
 * dans les journaux des intermediaires.
 */

import { AI_CAPABILITIES, AI_LIMITS, AI_PROVIDERS, AI_PROVIDER_ENV } from "../constants";
import { requestProviderJson } from "./http";
import {
  elapsedMs,
  failedResult,
  readEnv,
  safeTokenCount,
  skippedResult,
  successResult,
  type AiProviderAdapter,
  type ProviderCallResult,
} from "./types";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_TEXT_MODEL = "gemini-2.0-flash";
const DEFAULT_VISION_MODEL = "gemini-2.0-flash";
const DEFAULT_IMAGE_MODEL = "imagen-3.0-generate-002";
const DEFAULT_EMBED_MODEL = "text-embedding-004";

export type GeminiThinkingConfig = { thinkingBudget: number } | { thinkingLevel: string };

/**
 * Configuration qui COUPE le raisonnement interne — mesuré : 5 à 12 SECONDES
 * gagnées sur une réponse toute simple.
 *
 * Les modèles récents « réfléchissent » avant de répondre. Pour nos tâches
 * courtes et mécaniques (traduire, reformuler, raccourcir, préparer une fiche),
 * cette réflexion n'apporte rien et se paie deux fois : en temps d'attente et en
 * jetons facturés. On la désactive donc — mais UNIQUEMENT pour les familles de
 * modèles qui connaissent ce réglage : l'envoyer à un modèle qui l'ignore
 * provoquerait une erreur 400 (et l'appel échouerait, ce qui serait pire).
 */
export function thinkingConfigFor(model: unknown): GeminiThinkingConfig | null {
  const name = String(model ?? "").toLowerCase();
  if (!name.includes("gemini")) return null;

  /*
   * Le réglage a changé de nom selon la génération :
   *   * 3.x et au-delà → `thinkingLevel` (« low » = réponse directe) ;
   *   * 2.5            → `thinkingBudget: 0` (désactivé).
   * L'API refuse un nom qu'elle ne connaît pas (400) ; l'appelant rejoue alors sans
   * le réglage, donc aucun risque de perdre une traduction.
   */
  if (/gemini-(3|4|5)/.test(name)) return { thinkingLevel: "low" };
  if (/gemini-2\.5/.test(name)) return { thinkingBudget: 0 };

  // 2.0 et antérieurs : aucun réglage connu → on n'envoie rien.
  return null;
}

interface GeminiImagePayload {
  predictions?: { bytesBase64Encoded?: unknown; mimeType?: unknown }[];
  error?: { message?: unknown };
}

interface GeminiEmbeddingPayload {
  embeddings?: { values?: unknown }[];
  error?: { message?: unknown };
}

/** Reponse d'une RETOUCHE d'image : le modele rend une image, pas du texte. */
interface GeminiImageEditPayload {
  candidates?: {
    content?: { parts?: { text?: unknown; inlineData?: { data?: unknown; mimeType?: unknown } }[] };
  }[];
  usageMetadata?: { promptTokenCount?: unknown; candidatesTokenCount?: unknown };
  error?: { message?: unknown };
}

/**
 * Jetons de SORTIE reellement factures.
 *
 * Les modeles recents (Gemini 3.x) depensent des jetons de RAISONNEMENT interne
 * (`thoughtsTokenCount`) qui sont factures comme de la sortie mais n'apparaissent
 * PAS dans le texte. Les ignorer sous-estimerait le cout affiche dans le Centre de
 * controle — donc on les additionne, sans jamais inventer de valeur.
 */
function billableOutputTokens(usage: {
  candidatesTokenCount?: unknown;
  thoughtsTokenCount?: unknown;
} | undefined): number | null {
  const candidates = safeTokenCount(usage?.candidatesTokenCount);
  const thoughts = safeTokenCount(usage?.thoughtsTokenCount);

  if (candidates === null && thoughts === null) return null;
  return (candidates ?? 0) + (thoughts ?? 0);
}

/** Texte concatene des parties renvoyees par le modele (jamais invente). */
function readText(payload: GeminiPayload | null): string {
  const parts = payload?.candidates?.[0]?.content?.parts ?? [];
  return parts
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim();
}

interface GeminiPayload {
  candidates?: { content?: { parts?: { text?: unknown }[] } }[];
  usageMetadata?: {
    promptTokenCount?: unknown;
    candidatesTokenCount?: unknown;
    /** Jetons de raisonnement interne : factures comme de la sortie. */
    thoughtsTokenCount?: unknown;
  };
  error?: { message?: unknown };
}

export const geminiAdapter: AiProviderAdapter = {
  name: AI_PROVIDERS.GEMINI,
  label: "Google Gemini",
  capabilities: [
    AI_CAPABILITIES.TEXT,
    AI_CAPABILITIES.VISION,
    AI_CAPABILITIES.IMAGE,
    AI_CAPABILITIES.EMBED,
  ],
  requiredEnvKeys: [AI_PROVIDER_ENV.gemini.apiKey],
  defaultModels: {
    [AI_CAPABILITIES.TEXT]: DEFAULT_TEXT_MODEL,
    [AI_CAPABILITIES.VISION]: DEFAULT_VISION_MODEL,
    [AI_CAPABILITIES.IMAGE]: DEFAULT_IMAGE_MODEL,
    [AI_CAPABILITIES.EMBED]: DEFAULT_EMBED_MODEL,
  },

  apiKey(): string | null {
    return readEnv(AI_PROVIDER_ENV.gemini.apiKey);
  },

  async completeText(request): Promise<ProviderCallResult> {
    const apiKey = geminiAdapter.apiKey();
    if (!apiKey) {
      return skippedResult(
        "Gemini n'est pas configuré : définissez GEMINI_API_KEY sur le serveur.",
      );
    }

    const startedAt = Date.now();
    const thinking = thinkingConfigFor(request.model);

    const send = (withThinking: boolean) =>
      requestProviderJson<GeminiPayload>({
        url: `${ENDPOINT}/${encodeURIComponent(request.model)}:generateContent`,
        method: "POST",
        headers: { "x-goog-api-key": apiKey },
        timeoutMs: request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
        body: {
          systemInstruction: { parts: [{ text: request.system }] },
          contents: [{ role: "user", parts: [{ text: request.user }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: request.maxOutputTokens,
            ...(withThinking && thinking ? { thinkingConfig: thinking } : {}),
          },
        },
      });

    let response = await send(Boolean(thinking));

    // Si le modèle refuse ce réglage, on rejoue SANS lui : ce détail de réglage ne
    // doit jamais faire échouer une traduction.
    if (!response.ok && response.status === 400 && /think/i.test(response.error ?? "")) {
      response = await send(false);
    }

    const latency = elapsedMs(startedAt);

    if (!response.ok) {
      const detail =
        typeof response.payload?.error?.message === "string"
          ? ` ${response.payload.error.message}`
          : "";
      return failedResult(`Gemini : ${response.error}${detail}`, latency);
    }

    const parts = response.payload?.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .map((part) => (typeof part.text === "string" ? part.text : ""))
      .join("")
      .trim();

    if (text.length === 0) return failedResult("Gemini : réponse vide du modèle.", latency);

    return successResult({
      text,
      tokensIn: safeTokenCount(response.payload?.usageMetadata?.promptTokenCount),
      // Jetons de sortie + raisonnement : tous deux factures.
      tokensOut: billableOutputTokens(response.payload?.usageMetadata),
      latencyMs: latency,
    });
  },

  async completeVision(request): Promise<ProviderCallResult> {
    const apiKey = geminiAdapter.apiKey();
    if (!apiKey) {
      return skippedResult("Gemini n'est pas configuré : définissez GEMINI_API_KEY sur le serveur.");
    }

    const startedAt = Date.now();

    /*
     * RAISONNEMENT : sur Gemini 3.x il est actif par défaut et ses jetons sont
     * pris sur `maxOutputTokens`. Mesuré en réel : 288 jetons sur 300 partis en
     * raisonnement, JSON coupé après 8 jetons (`MAX_TOKENS`). Comme pour le texte,
     * on le coupe, et on rejoue sans ce réglage si le modèle le refuse (400).
     */
    const thinking = thinkingConfigFor(request.model);
    const sendVision = (withThinking: boolean) =>
      requestProviderJson<GeminiPayload>({
        url: `${ENDPOINT}/${encodeURIComponent(request.model)}:generateContent`,
        method: "POST",
        headers: { "x-goog-api-key": apiKey },
        timeoutMs: request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
        body: {
          systemInstruction: { parts: [{ text: request.system }] },
          contents: [
            {
              role: "user",
              parts: [
                { text: request.user },
                { inlineData: { mimeType: request.mimeType, data: request.dataBase64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: request.maxOutputTokens,
            ...(withThinking && thinking ? { thinkingConfig: thinking } : {}),
          },
        },
      });

    let response = await sendVision(Boolean(thinking));
    if (!response.ok && response.status === 400 && /think/i.test(response.error ?? "")) {
      response = await sendVision(false);
    }

    const latency = elapsedMs(startedAt);
    if (!response.ok) {
      const detail =
        typeof response.payload?.error?.message === "string"
          ? ` ${response.payload.error.message}`
          : "";
      return failedResult(`Gemini (image) : ${response.error}${detail}`, latency);
    }

    const read = readText(response.payload);
    if (read.length === 0) {
      return failedResult("Gemini : aucune lecture d'image exploitable.", latency);
    }

    return successResult({
      text: read,
      tokensIn: safeTokenCount(response.payload?.usageMetadata?.promptTokenCount),
      tokensOut: billableOutputTokens(response.payload?.usageMetadata),
      latencyMs: latency,
    });
  },

  async completeImage(request): Promise<ProviderCallResult> {
    const apiKey = geminiAdapter.apiKey();
    if (!apiKey) {
      return skippedResult("Gemini n'est pas configuré : définissez GEMINI_API_KEY sur le serveur.");
    }

    const startedAt = Date.now();

    /*
     * DEUX FORMES D'API, essayées DANS CET ORDRE — parce que les modèles ont changé :
     *   1. `gemini-*-image` (recommandé aujourd'hui) : `generateContent` avec
     *      `responseModalities: ["IMAGE"]` ;
     *   2. `imagen-*` (modèles plus anciens) : `:predict`.
     *
     * On garde les deux afin de ne dépendre d'aucun nom de modèle précis. Un
     * fournisseur qui change d'API ne doit pas casser la plateforme.
     */
    const viaGenerateContent = await requestProviderJson<GeminiImageEditPayload>({
      url: `${ENDPOINT}/${encodeURIComponent(request.model)}:generateContent`,
      method: "POST",
      headers: { "x-goog-api-key": apiKey },
      timeoutMs: request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
      body: {
        contents: [{ role: "user", parts: [{ text: request.prompt }] }],
        generationConfig: { responseModalities: ["IMAGE"] },
      },
    });

    const inline = (viaGenerateContent.payload?.candidates?.[0]?.content?.parts ?? []).find(
      (part) => typeof part.inlineData?.data === "string" && part.inlineData.data.length > 0,
    );

    if (viaGenerateContent.ok && typeof inline?.inlineData?.data === "string") {
      return successResult({
        text: "",
        tokensIn: safeTokenCount(viaGenerateContent.payload?.usageMetadata?.promptTokenCount),
        tokensOut: safeTokenCount(viaGenerateContent.payload?.usageMetadata?.candidatesTokenCount),
        images: 1,
        latencyMs: elapsedMs(startedAt),
        image: {
          mimeType:
            typeof inline.inlineData.mimeType === "string" ? inline.inlineData.mimeType : "image/png",
          dataBase64: inline.inlineData.data,
        },
      });
    }

    // Repli Imagen : même intention, autre API.
    const viaPredict = await requestProviderJson<GeminiImagePayload>({
      url: `${ENDPOINT}/${encodeURIComponent(request.model)}:predict`,
      method: "POST",
      headers: { "x-goog-api-key": apiKey },
      timeoutMs: request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
      body: { instances: [{ prompt: request.prompt }], parameters: { sampleCount: 1 } },
    });

    const latency = elapsedMs(startedAt);

    if (!viaPredict.ok) {
      const detail =
        typeof viaPredict.payload?.error?.message === "string"
          ? ` ${viaPredict.payload.error.message}`
          : typeof viaGenerateContent.payload?.error?.message === "string"
            ? ` ${viaGenerateContent.payload.error.message}`
            : "";
      return failedResult(`Gemini (visuel) : aucun modèle d'image utilisable sur cette clé.${detail}`, latency);
    }

    const prediction = viaPredict.payload?.predictions?.[0];
    const dataBase64 =
      typeof prediction?.bytesBase64Encoded === "string" ? prediction.bytesBase64Encoded : "";

    if (dataBase64.length === 0) {
      return failedResult("Gemini : aucune image n'a été produite.", latency);
    }

    return successResult({
      text: "",
      tokensIn: null,
      tokensOut: null,
      images: 1,
      latencyMs: latency,
      image: {
        mimeType: typeof prediction?.mimeType === "string" ? prediction.mimeType : "image/png",
        dataBase64,
      },
    });
  },

  async completeEmbedding(request): Promise<{
    ok: boolean;
    status: "ok" | "failed" | "skipped";
    reason: string;
    vectors: number[][];
    dimensions: number;
    tokensIn: number | null;
    latencyMs: number | null;
  }> {
    const apiKey = geminiAdapter.apiKey();
    if (!apiKey) {
      return {
        ok: false,
        status: "skipped",
        reason: "Gemini n'est pas configuré : définissez GEMINI_API_KEY sur le serveur.",
        vectors: [],
        dimensions: 0,
        tokensIn: null,
        latencyMs: null,
      };
    }

    const startedAt = Date.now();
    const response = await requestProviderJson<GeminiEmbeddingPayload>({
      url: `${ENDPOINT}/${encodeURIComponent(request.model)}:batchEmbedContents`,
      method: "POST",
      headers: { "x-goog-api-key": apiKey },
      timeoutMs: request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
      body: {
        requests: request.texts.map((text) => ({
          model: `models/${request.model}`,
          content: { parts: [{ text }] },
        })),
      },
    });

    const latency = elapsedMs(startedAt);
    const empty = { vectors: [], dimensions: 0, tokensIn: null as number | null, latencyMs: latency };

    if (!response.ok) {
      const detail =
        typeof response.payload?.error?.message === "string"
          ? ` ${response.payload.error.message}`
          : "";
      return {
        ok: false,
        status: "failed",
        reason: `Gemini (vecteurs) : ${response.error}${detail}`,
        ...empty,
      };
    }

    const vectors = (response.payload?.embeddings ?? [])
      .map((entry) =>
        Array.isArray(entry.values) ? entry.values.map((value) => Number(value)) : [],
      )
      .filter((vector) => vector.length > 0 && vector.every((value) => Number.isFinite(value)));

    // Un vecteur manquant décale les correspondances : on refuse tout.
    if (vectors.length !== request.texts.length) {
      return {
        ok: false,
        status: "failed",
        reason: `Gemini : ${vectors.length} vecteur(s) pour ${request.texts.length} texte(s) — réponse inexploitable.`,
        ...empty,
      };
    }

    return {
      ok: true,
      status: "ok",
      reason: "",
      vectors,
      dimensions: vectors[0]?.length ?? 0,
      tokensIn: null,
      latencyMs: latency,
    };
  },

  async completeImageEdit(request): Promise<ProviderCallResult> {
    const apiKey = geminiAdapter.apiKey();
    if (!apiKey) {
      return skippedResult("Gemini n'est pas configuré : définissez GEMINI_API_KEY sur le serveur.");
    }

    const startedAt = Date.now();
    const response = await requestProviderJson<GeminiImageEditPayload>({
      url: `${ENDPOINT}/${encodeURIComponent(request.model)}:generateContent`,
      method: "POST",
      headers: { "x-goog-api-key": apiKey },
      timeoutMs: request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
      body: {
        contents: [
          {
            role: "user",
            parts: [
              { text: request.prompt },
              { inlineData: { mimeType: request.mimeType, data: request.dataBase64 } },
            ],
          },
        ],
        // On demande une IMAGE en retour, pas une description de l'image.
        generationConfig: { responseModalities: ["IMAGE"] },
      },
    });

    const latency = elapsedMs(startedAt);
    if (!response.ok) {
      const detail =
        typeof response.payload?.error?.message === "string"
          ? ` ${response.payload.error.message}`
          : "";
      return failedResult(`Gemini (retouche) : ${response.error}${detail}`, latency);
    }

    const parts = response.payload?.candidates?.[0]?.content?.parts ?? [];
    const imagePart = parts.find((part) => typeof part.inlineData?.data === "string");

    if (typeof imagePart?.inlineData?.data !== "string" || imagePart.inlineData.data.length === 0) {
      return failedResult(
        "Gemini : aucune image retouchée n'a été produite (vérifiez que le modèle d'édition est bien activé).",
        latency,
      );
    }

    return successResult({
      text: "",
      tokensIn: safeTokenCount(response.payload?.usageMetadata?.promptTokenCount),
      tokensOut: billableOutputTokens(response.payload?.usageMetadata),
      images: 1,
      latencyMs: latency,
      image: {
        mimeType:
          typeof imagePart.inlineData.mimeType === "string"
            ? imagePart.inlineData.mimeType
            : "image/png",
        dataBase64: imagePart.inlineData.data,
      },
    });
  },
};

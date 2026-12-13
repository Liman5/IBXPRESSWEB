/**
 * IBXpress – IBX AI Core : adaptateur OpenAI (SERVEUR UNIQUEMENT).
 *
 * Trois usages, trois endpoints : texte (`chat/completions`), LECTURE d'image
 * (meme endpoint, image en data-URL base64) et GENERATION d'image
 * (`images/generations`).
 *
 * La cle reste ici : `OPENAI_API_KEY`, jamais prefixee NEXT_PUBLIC_, jamais
 * envoyee au navigateur ni au telephone.
 */

import { AI_CAPABILITIES, AI_LIMITS, AI_PROVIDERS, AI_PROVIDER_ENV } from "../constants";
import { completeChatCompletions } from "./openaiCompatible";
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

const CHAT_ENDPOINT = "https://api.openai.com/v1/chat/completions";
const IMAGE_ENDPOINT = "https://api.openai.com/v1/images/generations";
const IMAGE_EDIT_ENDPOINT = "https://api.openai.com/v1/images/edits";
const EMBED_ENDPOINT = "https://api.openai.com/v1/embeddings";
const DEFAULT_TEXT_MODEL = "gpt-4o-mini";
const DEFAULT_VISION_MODEL = "gpt-4o-mini";
const DEFAULT_IMAGE_MODEL = "gpt-image-1";
const DEFAULT_EMBED_MODEL = "text-embedding-3-small";

interface VisionPayload {
  choices?: { message?: { content?: unknown } }[];
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  error?: { message?: unknown };
}

interface ImagePayload {
  data?: { b64_json?: unknown }[];
  error?: { message?: unknown };
}

interface EmbeddingPayload {
  data?: { embedding?: unknown }[];
  usage?: { prompt_tokens?: unknown };
  error?: { message?: unknown };
}

export const openaiAdapter: AiProviderAdapter = {
  name: AI_PROVIDERS.OPENAI,
  label: "OpenAI",
  capabilities: [
    AI_CAPABILITIES.TEXT,
    AI_CAPABILITIES.VISION,
    AI_CAPABILITIES.IMAGE,
    AI_CAPABILITIES.EMBED,
  ],
  requiredEnvKeys: [AI_PROVIDER_ENV.openai.apiKey],
  defaultModels: {
    [AI_CAPABILITIES.TEXT]: DEFAULT_TEXT_MODEL,
    [AI_CAPABILITIES.VISION]: DEFAULT_VISION_MODEL,
    [AI_CAPABILITIES.IMAGE]: DEFAULT_IMAGE_MODEL,
    [AI_CAPABILITIES.EMBED]: DEFAULT_EMBED_MODEL,
  },

  apiKey(): string | null {
    return readEnv(AI_PROVIDER_ENV.openai.apiKey);
  },

  async completeText(request) {
    const apiKey = openaiAdapter.apiKey();
    if (!apiKey) {
      return skippedResult("OpenAI n'est pas configuré : définissez OPENAI_API_KEY sur le serveur.");
    }

    return completeChatCompletions({
      url: CHAT_ENDPOINT,
      apiKey,
      signal: request.signal,
      onDelta: request.onDelta,
      model: request.model,
      system: request.system,
      user: request.user,
      maxOutputTokens: request.maxOutputTokens,
      timeoutMs: request.timeoutMs,
      providerLabel: "OpenAI",
    });
  },

  async completeVision(request): Promise<ProviderCallResult> {
    const apiKey = openaiAdapter.apiKey();
    if (!apiKey) {
      return skippedResult("OpenAI n'est pas configuré : définissez OPENAI_API_KEY sur le serveur.");
    }

    const startedAt = Date.now();
    const response = await requestProviderJson<VisionPayload>({
      url: CHAT_ENDPOINT,
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      timeoutMs: request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
      body: {
        model: request.model,
        temperature: 0,
        max_tokens: request.maxOutputTokens,
        messages: [
          { role: "system", content: request.system },
          {
            role: "user",
            content: [
              { type: "text", text: request.user },
              {
                type: "image_url",
                image_url: { url: `data:${request.mimeType};base64,${request.dataBase64}` },
              },
            ],
          },
        ],
      },
    });

    const latency = elapsedMs(startedAt);
    if (!response.ok) {
      const detail =
        typeof response.payload?.error?.message === "string"
          ? ` ${response.payload.error.message}`
          : "";
      return failedResult(`OpenAI (image) : ${response.error}${detail}`, latency);
    }

    const content = response.payload?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content.trim().length === 0) {
      return failedResult("OpenAI : aucune lecture d'image exploitable.", latency);
    }

    return successResult({
      text: content,
      tokensIn: safeTokenCount(response.payload?.usage?.prompt_tokens),
      tokensOut: safeTokenCount(response.payload?.usage?.completion_tokens),
      latencyMs: latency,
    });
  },

  async completeImage(request): Promise<ProviderCallResult> {
    const apiKey = openaiAdapter.apiKey();
    if (!apiKey) {
      return skippedResult("OpenAI n'est pas configuré : définissez OPENAI_API_KEY sur le serveur.");
    }

    const startedAt = Date.now();
    const response = await requestProviderJson<ImagePayload>({
      url: IMAGE_ENDPOINT,
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      timeoutMs: request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
      body: { model: request.model, prompt: request.prompt, n: 1, size: "1024x1024", ...(request.transparent ? {background:"transparent",output_format:"png"}:{}) },
    });

    const latency = elapsedMs(startedAt);
    if (!response.ok) {
      const detail =
        typeof response.payload?.error?.message === "string"
          ? ` ${response.payload.error.message}`
          : "";
      return failedResult(`OpenAI (visuel) : ${response.error}${detail}`, latency);
    }

    const encoded = response.payload?.data?.[0]?.b64_json;
    if (typeof encoded !== "string" || encoded.length === 0) {
      // Modèle qui ne renvoie qu'une URL : on le DIT au lieu de fabriquer un lien.
      return failedResult(
        "OpenAI : le modèle n'a pas renvoyé l'image en base64 (choisissez un modèle compatible, ex. gpt-image-1).",
        latency,
      );
    }

    return successResult({
      text: "",
      tokensIn: null,
      tokensOut: null,
      images: 1,
      latencyMs: latency,
      image: { mimeType: "image/png", dataBase64: encoded },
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
    const apiKey = openaiAdapter.apiKey();
    if (!apiKey) {
      return {
        ok: false,
        status: "skipped",
        reason: "OpenAI n'est pas configuré : définissez OPENAI_API_KEY sur le serveur.",
        vectors: [],
        dimensions: 0,
        tokensIn: null,
        latencyMs: null,
      };
    }

    const startedAt = Date.now();
    const response = await requestProviderJson<EmbeddingPayload>({
      url: EMBED_ENDPOINT,
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      timeoutMs: request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
      body: { model: request.model, input: [...request.texts] },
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
        reason: `OpenAI (vecteurs) : ${response.error}${detail}`,
        ...empty,
      };
    }

    const vectors = (response.payload?.data ?? [])
      .map((entry) =>
        Array.isArray(entry.embedding) ? entry.embedding.map((value) => Number(value)) : [],
      )
      .filter((vector) => vector.length > 0 && vector.every((value) => Number.isFinite(value)));

    // Un vecteur manquant DÉCALERAIT les correspondances : on refuse tout plutôt
    // que d'indexer un produit avec le vecteur d'un autre.
    if (vectors.length !== request.texts.length) {
      return {
        ok: false,
        status: "failed",
        reason: `OpenAI : ${vectors.length} vecteur(s) pour ${request.texts.length} texte(s) — réponse inexploitable.`,
        ...empty,
      };
    }

    return {
      ok: true,
      status: "ok",
      reason: "",
      vectors,
      dimensions: vectors[0]?.length ?? 0,
      tokensIn: safeTokenCount(response.payload?.usage?.prompt_tokens),
      latencyMs: latency,
    };
  },

  async completeImageEdit(request): Promise<ProviderCallResult> {
    const apiKey = openaiAdapter.apiKey();
    if (!apiKey) {
      return skippedResult("OpenAI n'est pas configuré : définissez OPENAI_API_KEY sur le serveur.");
    }

    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
    );

    try {
      // Multipart obligatoire pour `/images/edits` : le fichier voyage avec la
      // consigne. On n'utilise donc pas l'helper JSON ici.
      const bytes = Uint8Array.from(Buffer.from(request.dataBase64, "base64"));
      const form = new FormData();
      form.append("model", request.model);
      form.append("prompt", request.prompt);
      form.append("n", "1");
      form.append("size", "1024x1024");
      form.append("image", new Blob([bytes], { type: request.mimeType }), "photo.png");

      const response = await fetch(IMAGE_EDIT_ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => null)) as ImagePayload | null;
      const latency = elapsedMs(startedAt);

      if (!response.ok) {
        const detail =
          typeof payload?.error?.message === "string" ? ` ${payload.error.message}` : "";
        return failedResult(`OpenAI (retouche) : le fournisseur a refusé la demande (${response.status}).${detail}`, latency);
      }

      const encoded = payload?.data?.[0]?.b64_json;
      if (typeof encoded !== "string" || encoded.length === 0) {
        return failedResult(
          "OpenAI : aucune image retouchée en base64 (choisissez un modèle d'édition compatible, ex. gpt-image-1).",
          latency,
        );
      }

      return successResult({
        text: "",
        tokensIn: null,
        tokensOut: null,
        images: 1,
        latencyMs: latency,
        image: { mimeType: "image/png", dataBase64: encoded },
      });
    } catch (error) {
      const aborted = error instanceof Error && error.name === "AbortError";
      return failedResult(
        aborted
          ? "OpenAI n'a pas répondu dans le délai imparti pour la retouche."
          : "OpenAI est injoignable (réseau ou configuration).",
        elapsedMs(startedAt),
      );
    } finally {
      clearTimeout(timer);
    }
  },
};


/**
 * IBXpress – IBX AI Core : appel « chat completions » compatible OpenAI.
 *
 * Deux fournisseurs de la plateforme parlent ce dialecte (DeepSeek et OpenAI) :
 * le partager evite deux implementations qui divergeraient. Le format etant
 * normalise, un modele peut etre corrige ou remplace sans toucher aux agents.
 */

import { eventData } from "./sse";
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
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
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
  if (request.onDelta && !request.imageDataUrl) return streamText(request, startedAt);

  const response = await requestProviderJson<ChatCompletionsPayload>({
    url: request.url,
    method: "POST",
    headers: { Authorization: `Bearer ${request.apiKey}` },
    timeoutMs: request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS,
    signal:request.signal,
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

async function streamText(request: ChatCompletionsRequest, startedAt: number): Promise<ProviderCallResult> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  request.signal?.addEventListener("abort", abort, {once:true});
  if (request.signal?.aborted) abort();
  const timer = setTimeout(abort, request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS);
  let text = "";
  let usage: ChatCompletionsPayload["usage"];
  try {
    const response = await fetch(request.url, {
      method:"POST",redirect:"error",signal:controller.signal,
      headers:{Authorization:"Bearer "+request.apiKey,"Content-Type":"application/json",Accept:"text/event-stream"},
      body:JSON.stringify({...request.extraBody,model:request.model,messages:[{role:"system",content:request.system},{role:"user",content:request.user}],max_tokens:request.maxOutputTokens,temperature:0,stream:true,stream_options:{include_usage:true}}),
    });
    if(!response.ok || !response.body) return failedResult(request.providerLabel+" : flux indisponible ("+response.status+").",elapsedMs(startedAt));
    let completed=false;
    for await(const data of eventData(response.body)){
      if(data==="[DONE]"){completed=true;break;}
      const event=JSON.parse(data) as {choices?:{delta?:{content?:unknown};finish_reason?:string}[];usage?:ChatCompletionsPayload["usage"];error?:unknown};
      if(event.error) throw new Error("Erreur du flux.");
      const chunk=event.choices?.[0]?.delta?.content;
      usage=event.usage??usage;
      if(typeof chunk==="string" && chunk){
        text+=chunk;
        if(text.length>24_000) throw new Error("Réponse trop longue.");
        request.onDelta?.(chunk);
      }
    }
    if(!completed || !text.trim()) return failedResult("Réponse interrompue ou vide.",elapsedMs(startedAt));
    return successResult({text,tokensIn:safeTokenCount(usage?.prompt_tokens),tokensOut:safeTokenCount(usage?.completion_tokens),latencyMs:elapsedMs(startedAt)});
  }catch{
    return failedResult(controller.signal.aborted?"Génération interrompue.":"Le flux du fournisseur a été interrompu.",elapsedMs(startedAt));
  }finally{
    clearTimeout(timer);
    request.signal?.removeEventListener("abort",abort);
  }
}

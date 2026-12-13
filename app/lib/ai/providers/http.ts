/**
 * IBXpress – IBX AI Core : appel HTTP vers un fournisseur (SERVEUR UNIQUEMENT).
 *
 * REGLES
 *   * les cles d'API ne sortent JAMAIS de ce module et ne sont jamais journalisees ;
 *   * un delai maximal est impose : une requete utilisateur ne peut pas rester
 *     suspendue parce qu'un fournisseur ne repond pas ;
 *   * AUCUNE exception n'est propagee : un echec reseau devient un resultat
 *     `failed` avec un motif lisible, jamais une erreur qui casse l'application.
 */

import { AI_LIMITS } from "../constants";

export interface ProviderHttpResult<T> {
  ok: boolean;
  status: number;
  payload: T | null;
  /** Motif lisible en cas d'echec (jamais vide quand `ok` est faux). */
  error: string;
}

export interface ProviderHttpRequest {
  url: string;
  method?: "POST" | "GET";
  headers: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * Envoie une requete JSON et renvoie la reponse analysee.
 * Ne leve jamais : tout probleme devient `{ ok: false, error }`.
 */
export async function requestProviderJson<T = unknown>(
  request: ProviderHttpRequest,
): Promise<ProviderHttpResult<T>> {
  const timeoutMs = request.timeoutMs ?? AI_LIMITS.CALL_TIMEOUT_MS;

  /** Une tentative complète (délai maximal compris). */
  async function attempt(): Promise<ProviderHttpResult<T>> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    request.signal?.addEventListener("abort",abort,{once:true});
    if(request.signal?.aborted)abort();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(request.url, {
        method: request.method ?? "POST",
        headers: { "Content-Type": "application/json", ...request.headers },
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
        signal: controller.signal,
      });

      const rawText = await response.text().catch(() => "");
      let payload: T | null = null;
      if (rawText.length > 0) {
        try {
          payload = JSON.parse(rawText) as T;
        } catch {
          payload = null;
        }
      }

      if (!response.ok) {
        return {
          ok: false,
          status: response.status,
          payload,
          error: `Le fournisseur a refusé la demande (${response.status}).`,
        };
      }

      return { ok: true, status: response.status, payload, error: "" };
    } catch (error) {
      const aborted = error instanceof Error && error.name === "AbortError";
      return {
        ok: false,
        status: 0,
        payload: null,
        error: aborted
          ? `Le fournisseur n'a pas répondu dans le délai de ${Math.round(timeoutMs / 1000)} s.`
          : "Le fournisseur est injoignable (réseau ou configuration).",
      };
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener("abort",abort);
    }
  }

  /*
   * SURCHARGE PASSAGÈRE (429, 5xx) : constatée en vrai chez Google
   * (« this model is currently experiencing high demand. Spikes in demand are
   * usually temporary »). UNE nouvelle tentative courte absorbe ces pics, et elle
   * ne coûte rien : un 503 refusé n'est pas facturé.
   *
   * Une erreur définitive (400, 404, clé invalide…) n'est JAMAIS réessayée : elle
   * remonte immédiatement, avec son motif réel.
   */
  const TRANSIENT_STATUS = new Set([429, 500, 502, 503, 504]);
  const MAX_ATTEMPTS = 2;

  let result = await attempt();

  for (let attemptIndex = 2; attemptIndex <= MAX_ATTEMPTS; attemptIndex += 1) {
    if (request.signal?.aborted || result.ok || !TRANSIENT_STATUS.has(result.status)) return result;
    await new Promise((resolve) => setTimeout(resolve, 600 * (attemptIndex - 1)));
    result = await attempt();
  }

  return result;
}

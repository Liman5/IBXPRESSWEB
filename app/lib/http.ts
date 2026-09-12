/**
 * IBXpress – Helpers HTTP pour les Route Handlers (côté serveur uniquement).
 */

export class HttpError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.details = details;
  }
}

export function jsonOk(data: unknown, status = 200): Response {
  return Response.json({ ok: true, data }, { status });
}

export function jsonError(status: number, message: string, details?: unknown): Response {
  return Response.json(
    { ok: false, error: message, ...(details ? { details } : {}) },
    { status },
  );
}

/** Convertit une exception en réponse JSON. Ne fuit jamais de détail interne. */
export function handleApiError(error: unknown): Response {
  if (error instanceof HttpError) {
    return jsonError(error.status, error.message, error.details);
  }
  console.error("[delivery-api] erreur inattendue:", error);
  return jsonError(500, "Une erreur interne est survenue.");
}

/** Lit le corps JSON de la requête (objet attendu). */
export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new HttpError(400, "Corps de requête invalide.");
    }
    return body as Record<string, unknown>;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "Corps de requête JSON invalide.");
  }
}

/** Extrait un identifiant depuis l'URL de la requête (?id=...). */
export function getQueryParam(request: Request, name: string): string | null {
  const value = new URL(request.url).searchParams.get(name);
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

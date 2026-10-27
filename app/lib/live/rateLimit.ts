/**
 * IBXpress – Live shopping : limitation de débit PARTAGÉE (serveur).
 *
 * POURQUOI PAS EN MÉMOIRE
 *   Un compteur en mémoire vit dans UN processus. Sur Vercel (ou plusieurs
 *   conteneurs), chaque instance a le sien : la limite réelle est multipliée
 *   par le nombre d'instances. Les compteurs sont donc en base, incrémentés
 *   atomiquement par `public.consume_rate_limit` (migration 90).
 *
 * DÉFAILLANCE ASSUMÉE (fail-open) : si la fonction SQL est absente ou si la
 * base répond une erreur, la requête est LAISSÉE PASSER. Une panne technique du
 * compteur ne doit pas bloquer un vendeur légitime. Les protections métier
 * restent, elles, toujours actives (compte obligatoire pour écrire, 1 message
 * par seconde vérifié dans `live_messages`, propriété vérifiée en base).
 */

import type { ServiceClient } from "../delivery/missionService";

/** Adresse du client, telle que vue par le serveur (proxy compris). */
export function clientIpFromRequest(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  const first = forwarded.split(",")[0]?.trim();
  if (first) return first;
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/** Clé de compteur normalisée (jamais de caractère de contrôle, longueur bornée). */
export function rateLimitKey(scope: string, identifier: string): string {
  const cleanScope =
    String(scope)
      .toLowerCase()
      .replace(/[^a-z0-9:_-]/g, "")
      .slice(0, 40) || "default";

  const cleanId = String(identifier ?? "")
    .trim()
    .replace(/[\u0000-\u001f]/g, "")
    .slice(0, 120);

  return `${cleanScope}:${cleanId || "unknown"}`;
}

/**
 * Consomme un jeton pour `key`. `true` = action autorisée.
 * `windowMs` est converti en secondes (minimum 1).
 */
export async function consumeRateLimit(
  supabase: ServiceClient,
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));

  try {
    const { data, error } = await supabase.rpc("consume_rate_limit", {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });

    if (error) {
      if (/could not find the function|does not exist|schema cache/i.test(error.message)) {
        console.warn(
          "[live] compteur de débit indisponible (migration 90 non appliquée) : requête laissée passer.",
        );
      } else {
        console.error("[live] compteur de débit en erreur :", error.message);
      }
      return true;
    }

    return data === true;
  } catch (error) {
    console.error(
      "[live] compteur de débit injoignable :",
      error instanceof Error ? error.message : error,
    );
    return true;
  }
}

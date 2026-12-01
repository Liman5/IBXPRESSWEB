/**
 * IBXpress – IBX AI : notifications de l'assistant.
 *
 * Réutilise le moteur de notifications EXISTANT (`notifyEvent`) : aucune cloche
 * parallèle, aucune table dédiée. Trois règles tenues ici :
 *   1. on notifie APRÈS la réussite réelle de l'opération, jamais avant ;
 *   2. aucun doublon : un seul envoi par (utilisateur, type) et par 24 h ;
 *   3. une notification ne fait JAMAIS échouer l'opération métier.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { notifyEvent } from "../notifications/service";

export type IbxAiNotificationKind =
  | "purchase"
  | "credits_exhausted"
  | "quota_reached"
  | "expiring";

const EVENT_KEY: Record<IbxAiNotificationKind, string> = {
  purchase: "ibxai.purchase",
  credits_exhausted: "ibxai.credits_exhausted",
  quota_reached: "ibxai.quota_reached",
  expiring: "ibxai.expiring",
};

/** Fenêtre anti-doublon (mémoire du processus). */
const WINDOW_MS = 24 * 60 * 60 * 1000;
const lastSentAt = new Map<string, number>();

function audienceForRole(role: string): "buyer" | "seller" | "driver" | "admin" {
  if (role === "admin") return "admin";
  if (role === "seller") return "seller";
  if (role === "delivery_driver") return "driver";
  return "buyer";
}

/**
 * Vrai si l'envoi est autorisé (et réserve la fenêtre). Exporté pour les tests :
 * deux appels dans les 24 h renvoient `false` la seconde fois.
 *
 * Note : on teste l'ABSENCE d'entrée au lieu de comparer à 0 — une sentinelle
 * numérique rendrait la toute première notification dépendante de l'horloge.
 */
export function shouldNotifyIbxAi(
  userId: string,
  kind: IbxAiNotificationKind,
  now: number = Date.now(),
): boolean {
  const key = `${userId}:${kind}`;
  const previous = lastSentAt.get(key);
  if (previous !== undefined && now - previous < WINDOW_MS) return false;
  lastSentAt.set(key, now);
  return true;
}

/** Remise à zéro de l'anti-doublon (tests). */
export function resetIbxAiNotificationState(): void {
  lastSentAt.clear();
}

/**
 * Envoie la notification IBX AI. Ne lève jamais : le résultat est ignoré, mais
 * l'erreur éventuelle est tracée pour les journaux serveur.
 */
export async function notifyIbxAi(
  supabase: SupabaseClient,
  input: { userId: string; kind: IbxAiNotificationKind; role?: string },
): Promise<void> {
  if (!input.userId) return;
  if (!shouldNotifyIbxAi(input.userId, input.kind)) return;

  try {
    const result = await notifyEvent(supabase as never, {
      eventKey: EVENT_KEY[input.kind],
      recipients: [
        { userId: input.userId, audience: audienceForRole(String(input.role ?? "buyer")) },
      ],
      params: {},
    });

    if (result.error) {
      console.warn(`[ibx-ai] notification ${input.kind} non envoyée : ${result.error}`);
    }
  } catch (error) {
    console.warn(
      `[ibx-ai] notification ${input.kind} impossible :`,
      error instanceof Error ? error.message : error,
    );
  }
}

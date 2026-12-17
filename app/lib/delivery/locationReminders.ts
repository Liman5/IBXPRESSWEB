/**
 * IBXpress – Livraison : RAPPELS de localisation pendant une mission active.
 *
 * RÈGLE PRODUIT : sans position, la course ne peut pas être suivie. Le livreur
 * reçoit donc **au maximum 5 rappels espacés de 5 minutes** tant que sa
 * localisation reste indisponible. Sa mission en cours reste payée comme prévu ;
 * en revanche il ne peut pas accepter de nouvelles missions (règle §16 déjà
 * appliquée par `locationPolicy` + `declareLocationUnavailable`).
 *
 * POURQUOI PAS UN CRON : le plan Vercel n'exécute les crons qu'une fois par jour.
 * L'envoi est donc déclenché par l'application du livreur elle-même (elle
 * interroge ses missions en continu) : `sendLocationReminders` est idempotent
 * (journal `delivery_events`), donc appeler la route plus souvent ne duplique
 * jamais un rappel.
 */

import { notifyUser } from "../notifications/service";
import { DELIVERY_CONFIG } from "./config";
import { DELIVERY_EVENT_TYPES } from "./constants";
import type { ServiceClient } from "./missionService";
import type { DbRow } from "./mappers";

export const LOCATION_REMINDER_POLICY = {
  /** Nombre maximal de rappels par mission. */
  maxCount: 5,
  /** Espacement minimal entre deux rappels (minutes). */
  intervalMinutes: 5,
} as const;

export interface LocationReminderState {
  missionId: string;
  /** Rappels déjà envoyés. */
  sentCount: number;
  maxCount: number;
  /** Date du prochain rappel possible (null = plus aucun rappel). */
  nextAt: string | null;
}

function nextAllowedAt(lastAt: string | null): Date | null {
  if (!lastAt) return new Date(0);
  const parsed = Date.parse(lastAt);
  if (Number.isNaN(parsed)) return new Date(0);
  return new Date(parsed + LOCATION_REMINDER_POLICY.intervalMinutes * 60 * 1000);
}

/**
 * Envoie les rappels dus, pour les missions actives fournies.
 * Best-effort : un échec de notification n'interrompt jamais la réponse.
 */
export async function sendLocationReminders(
  supabase: ServiceClient,
  params: { driverUserId: string; missionIds: string[] },
): Promise<LocationReminderState[]> {
  const states: LocationReminderState[] = [];
  if (params.missionIds.length === 0) return states;

  const { data, error } = await supabase
    .from("delivery_events")
    .select("delivery_id, created_at")
    .in("delivery_id", params.missionIds)
    .eq("event_type", DELIVERY_EVENT_TYPES.LOCATION_REMINDER)
    .order("created_at", { ascending: true });

  if (error) {
    console.warn("[delivery-api] rappels de localisation indisponibles :", error.message);
    return states;
  }

  const byMission = new Map<string, string[]>();
  for (const row of (data ?? []) as DbRow[]) {
    const missionId = String(row.delivery_id);
    const list = byMission.get(missionId) ?? [];
    list.push(String(row.created_at));
    byMission.set(missionId, list);
  }

  const now = Date.now();

  for (const missionId of params.missionIds) {
    const sent = byMission.get(missionId) ?? [];
    const sentCount = sent.length;

    if (sentCount >= LOCATION_REMINDER_POLICY.maxCount) {
      states.push({ missionId, sentCount, maxCount: LOCATION_REMINDER_POLICY.maxCount, nextAt: null });
      continue;
    }

    const allowedAt = nextAllowedAt(sent.length > 0 ? sent[sent.length - 1] : null);
    if (allowedAt !== null && allowedAt.getTime() > now) {
      states.push({
        missionId,
        sentCount,
        maxCount: LOCATION_REMINDER_POLICY.maxCount,
        nextAt: allowedAt.toISOString(),
      });
      continue;
    }

    const { data: inserted, error: insertError } = await supabase.from("delivery_events").insert({
      delivery_id: missionId,
      event_type: DELIVERY_EVENT_TYPES.LOCATION_REMINDER,
      actor_type: "system",
      source: "api",
      metadata: {
        attempt: sentCount + 1,
        maxAttempts: LOCATION_REMINDER_POLICY.maxCount,
        intervalMinutes: LOCATION_REMINDER_POLICY.intervalMinutes,
      },
    }).select("delivery_id").maybeSingle();
    if (!insertError && !inserted) continue;
    if (insertError) {
      console.warn("[delivery-api] rappel de localisation non journalisé :", insertError.message);
      continue;
    }

    await notifyUser(supabase, {
      eventKey: "delivery.location_required",
      userId: params.driverUserId,
      audience: "driver",
      params: {
        attempt: sentCount + 1,
        maxAttempts: LOCATION_REMINDER_POLICY.maxCount,
        deepLink: "/driver",
      },
    }).catch((notifyError: unknown) => {
      console.warn(
        "[delivery-api] rappel de localisation non notifié :",
        notifyError instanceof Error ? notifyError.message : "erreur inconnue",
      );
    });

    states.push({
      missionId,
      sentCount: sentCount + 1,
      maxCount: LOCATION_REMINDER_POLICY.maxCount,
      nextAt:
        sentCount + 1 >= LOCATION_REMINDER_POLICY.maxCount
          ? null
          : new Date(now + LOCATION_REMINDER_POLICY.intervalMinutes * 60 * 1000).toISOString(),
    });
  }

  return states;
}

/** Message affiché au livreur : ce qui se passe, et ce qui n'arrive PAS. */
export function describeLocationBlock(): string {
  return (
    "Sans localisation, la course ne peut pas être suivie : vous ne pouvez pas accepter " +
    "de nouvelles missions tant que la position est désactivée. " +
    "La mission en cours reste payée comme prévu."
  );
}

/** Seuil de suivi perdu, exposé pour l'interface (aucune valeur en dur ailleurs). */
export const LOCATION_LOST_AFTER_SECONDS = DELIVERY_CONFIG.location.unavailableAfterSeconds;

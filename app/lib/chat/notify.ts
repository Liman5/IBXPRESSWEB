/**
 * IBXpress – Chat : notifications réelles (SERVEUR UNIQUEMENT).
 *
 * Une notification est écrite dans la table `public.notifications` — la même que
 * celle de la livraison, donc la cloche de l'en-tête et la page `/notifications`
 * la comptent sans aucun code supplémentaire.
 *
 * DEUX RÈGLES POUR NE PAS NOYER LES GENS :
 *   1. on ne notifie pas quelqu'un qui vient de lire le fil (il l'a sous les
 *      yeux — voir `ACTIVE_READ_WINDOW_MS`) ;
 *   2. les messages non lus d'un même fil sont REGROUPÉS : au lieu d'empiler
 *      « nouveau message » dix fois, la même notification est mise à jour.
 *
 * Aucune erreur ici ne doit empêcher l'envoi d'un message : tout est encapsulé.
 */

import type { ServiceClient } from "../delivery/missionService";

/** Fenêtre pendant laquelle une lecture récente vaut « la personne regarde ». */
export const ACTIVE_READ_WINDOW_MS = 120_000;

export interface ChatNotificationInput {
  /** Destinataire (identifiant du profil). */
  userId: string;
  audience: "buyer" | "seller";
  type: "chat_message" | "chat_invoice" | "chat_order";
  title: string;
  body: string;
  conversationId: string;
  invoiceId?: string | null;
  orderId?: string | null;
  /** Regrouper avec une notification non lue du même fil plutôt qu'empiler. */
  coalesce?: boolean;
  /**
   * Nombre RÉEL de messages non lus du destinataire dans ce fil.
   * Stocké dans `payload.groupCount` : la cloche ne peut pas dériver du vrai compte.
   */
  unreadCount?: number;
}

export function logChatNotificationFailure(action: string, reason: unknown): void {
  const message = reason instanceof Error ? reason.message : String(reason);
  console.warn(`[chat] notification ${action} impossible : ${message}`);
}

/**
 * Écrit (ou met à jour) la notification d'un événement de chat.
 * Ne lève jamais : une notification ratée ne doit pas faire échouer un message.
 */
export async function notifyChat(
  supabase: ServiceClient,
  input: ChatNotificationInput,
): Promise<void> {
  try {
    const payload = {
      conversationId: input.conversationId,
      invoiceId: input.invoiceId ?? null,
      orderId: input.orderId ?? null,
      // Lien direct vers le fil, utilisable par la cloche comme par le mobile.
      path: `/messages?c=${input.conversationId}`,
      /* Compte RÉEL des messages non lus : la source de vérité reste `messages`. */
      groupCount: Math.max(1, Math.trunc(input.unreadCount ?? 1)),
    };

    if (input.coalesce) {
      const { data: existing } = await supabase
        .from("notifications")
        .select("id")
        .eq("user_id", input.userId)
        .eq("notification_type", input.type)
        .eq("channel", "in_app")
        .is("read_at", null)
        .contains("payload", { conversationId: input.conversationId })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const existingId = existing ? String((existing as { id: unknown }).id) : null;

      if (existingId) {
        const { error } = await supabase
          .from("notifications")
          .update({
            title: input.title,
            body: input.body,
            payload,
            // La notification regroupée remonte en tête de liste.
            created_at: new Date().toISOString(),
            status: "sent",
          })
          .eq("id", existingId);

        if (error) logChatNotificationFailure("regroupée", error.message);
        return;
      }
    }

    const { error } = await supabase.from("notifications").insert({
      user_id: input.userId,
      audience: input.audience,
      notification_type: input.type,
      // Canal interne uniquement : aucun envoi externe n'est simulé ici.
      channel: "in_app",
      status: "sent",
      title: input.title,
      body: input.body,
      payload,
      sent_at: new Date().toISOString(),
    });

    if (error) logChatNotificationFailure("créée", error.message);
  } catch (error) {
    logChatNotificationFailure("créée", error);
  }
}

/**
 * Indique si le destinataire est probablement en train de lire le fil.
 * Lecture très récente = inutile de sonner.
 */
export function isRecipientActive(
  lastReadAt: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!lastReadAt) return false;
  const read = new Date(lastReadAt);
  if (Number.isNaN(read.getTime())) return false;
  return now.getTime() - read.getTime() < ACTIVE_READ_WINDOW_MS;
}

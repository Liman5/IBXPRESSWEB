/**
 * IBXpress – IBX AI : RETOUR SUR UNE RÉPONSE (aimer / ne pas aimer).
 *
 * Le message doit appartenir à une conversation de la personne connectée :
 * l'identité vient TOUJOURS de la session, jamais du corps de la requête.
 * Un seul vote par message et par personne : rejouer met à jour le vote.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../http";

export type FeedbackRating = "up" | "down";

export interface FeedbackResult {
  messageId: string;
  rating: FeedbackRating;
  updated: boolean;
}

/** Vérifie que le message appartient bien à une conversation de cet utilisateur. */
async function assertOwnedMessage(
  supabase: SupabaseClient,
  userId: string,
  messageId: string,
): Promise<{ conversationId: string | null }> {
  const { data, error } = await supabase
    .from("ibx_ai_messages")
    .select("id, conversation_id, ibx_ai_conversations!inner(user_id)")
    .eq("id", messageId)
    .maybeSingle();

  if (error) {
    if (error.code === "42P01") {
      throw new HttpError(503, "Les conversations IBX AI ne sont pas encore activées sur ce serveur.");
    }
    throw new HttpError(500, "Vérification du message impossible.");
  }
  if (!data) throw new HttpError(404, "Message introuvable.");

  const owner = (data as { ibx_ai_conversations?: { user_id?: string } }).ibx_ai_conversations
    ?.user_id;
  if (String(owner ?? "") !== userId) {
    throw new HttpError(404, "Message introuvable.");
  }

  return { conversationId: ((data as { conversation_id?: string }).conversation_id ?? null) as string | null };
}

/** Enregistre (ou met à jour) le vote d'une personne sur un message. */
export async function saveFeedback(
  supabase: SupabaseClient,
  userId: string,
  messageId: string,
  rating: FeedbackRating,
): Promise<FeedbackResult> {
  const { conversationId } = await assertOwnedMessage(supabase, userId, messageId);

  const { data: existing } = await supabase
    .from("ibx_ai_message_feedback")
    .select("id, rating")
    .eq("message_id", messageId)
    .eq("user_id", userId)
    .maybeSingle();

  if (existing?.id) {
    const updated = String((existing as { rating?: string }).rating ?? "") !== rating;
    if (updated) {
      await supabase
        .from("ibx_ai_message_feedback")
        .update({ rating, updated_at: new Date().toISOString() })
        .eq("id", String((existing as { id: string }).id));
    }
    return { messageId, rating, updated };
  }

  const { error } = await supabase.from("ibx_ai_message_feedback").insert({
    message_id: messageId,
    user_id: userId,
    conversation_id: conversationId,
    rating,
  });

  if (error) {
    /* Table absente : on ne casse pas l'interface pour un vote. */
    if (error.code === "42P01") {
      throw new HttpError(
        503,
        "Les retours sur les réponses ne sont pas encore activés sur ce serveur (migration 128).",
        { code: "feedback_not_installed" },
      );
    }
    throw new HttpError(500, "Enregistrement du retour impossible.");
  }

  return { messageId, rating, updated: false };
}

/** Votes déjà exprimés dans une conversation (pour l'affichage des icônes). */
export async function listFeedback(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
): Promise<Record<string, FeedbackRating>> {
  const { data, error } = await supabase
    .from("ibx_ai_message_feedback")
    .select("message_id, rating")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId);

  if (error) return {};

  const map: Record<string, FeedbackRating> = {};
  for (const row of (data ?? []) as Array<Record<string, unknown>>) {
    const messageId = String(row.message_id ?? "");
    const rating = String(row.rating ?? "");
    if (messageId && (rating === "up" || rating === "down")) map[messageId] = rating;
  }
  return map;
}

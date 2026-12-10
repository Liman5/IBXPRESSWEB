/**
 * IBXpress – Live : notification d'un commentaire sur une PRÉSENTATION produit.
 *
 * Écrit dans la MÊME table `public.notifications` que le chat et la livraison :
 * la cloche et la page `/notifications` la comptent sans code supplémentaire.
 *
 * DISCRÉTION : la notification ne contient QUE des identifiants techniques
 * (produit, commentaire) et un texte générique. Aucun extrait du commentaire,
 * aucune donnée personnelle de l'auteur ne sont exposés.
 *
 * Best-effort : une notification ratée ne doit jamais faire échouer le
 * commentaire (l'utilisateur voit son message publié).
 */

import type { ServiceClient } from "../delivery/missionService";

export interface PresentationCommentInput {
  sellerId: string;
  productId: string;
  commentId: string;
  authorId: string;
}

export async function notifySellerNewPresentationComment(
  supabase: ServiceClient,
  input: PresentationCommentInput,
): Promise<void> {
  try {
    /* Le destinataire est un COMPTE : on résout le vendeur → son `user_id`. */
    const { data: seller } = await supabase
      .from("seller_profiles")
      .select("user_id")
      .eq("id", input.sellerId)
      .maybeSingle();

    const userId = seller ? String((seller as Record<string, unknown>).user_id ?? "") : "";
    if (!userId) return;

    /* Un vendeur qui commente son propre produit ne se notifie pas lui-même. */
    if (userId === input.authorId) return;

    const { error } = await supabase.from("notifications").insert({
      user_id: userId,
      audience: "seller",
      notification_type: "live_presentation_comment",
      /* Canal interne uniquement : aucun envoi externe n'est simulé ici. */
      channel: "in_app",
      status: "sent",
      title: "Nouveau commentaire sur une présentation",
      body: "Un client a commenté une de vos présentations produit.",
      /* `event_id` unique : la contrainte de la table empêche tout doublon. */
      event_id: `lpc:${input.commentId}`,
      payload: {
        productId: input.productId,
        commentId: input.commentId,
        /* Lien direct utilisable par la cloche et par le mobile. */
        path: `/live?p=${input.productId}`,
      },
    });

    if (error) {
      console.warn(`[live] notification commentaire impossible : ${error.message}`);
    }
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : String(reason);
    console.warn(`[live] notification commentaire impossible : ${message}`);
  }
}

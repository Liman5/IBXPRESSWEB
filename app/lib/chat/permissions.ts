/**
 * IBXpress – Chat : DROITS SUR UN MESSAGE (module PUR, testable).
 *
 * RÈGLES MÉTIER (décidées par le propriétaire du produit) :
 *   - COPIER / RÉPONDRE / TRADUIRE : quiconque voit le message ;
 *   - MODIFIER : l'auteur, TANT QUE l'autre ne l'a pas lu (après lecture, le
 *     message est un engagement : il ne se réécrit plus) ;
 *   - SUPPRIMER : le VENDEUR uniquement, et seulement ses propres messages.
 *     Un client ne supprime jamais — l'historique de la conversation reste
 *     prouvable en cas de litige.
 *
 * Le serveur applique exactement cette règle avant d'écrire : l'interface ne
 * fait qu'afficher les options autorisées, elle n'est jamais l'autorité.
 */

export interface MessageRightsInput {
  /** Auteur du message (`null` = message système). */
  senderId: string | null;
  /** Personne connectée qui regarde le fil. */
  viewerId: string | null;
  /** Rôle de l'auteur : `seller` = vendeur, `buyer` = client, `system`. */
  senderRole?: string | null;
  /** Message déjà supprimé (suppression logique). */
  deletedAt?: string | null;
  /** Type du message : une facture ou une image ne se « modifie » pas. */
  type?: string | null;
  /** L'interlocuteur a-t-il lu ce message ? (alors plus de modification) */
  readByCounterpart?: boolean;
}

export interface MessageRights {
  canCopy: boolean;
  canReply: boolean;
  canTranslate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export function messageRights(input: MessageRightsInput): MessageRights {
  const isAuthor =
    typeof input.senderId === "string" &&
    typeof input.viewerId === "string" &&
    input.senderId.length > 0 &&
    input.senderId === input.viewerId;

  const deleted = Boolean(input.deletedAt);
  /** Seul un texte peut être réécrit : une facture garde sa valeur d'origine. */
  const editableType = (input.type ?? "text") === "text";
  const unread = input.readByCounterpart !== true;

  return {
    canCopy: true,
    canReply: !deleted,
    canTranslate: !deleted,
    canEdit: isAuthor && !deleted && editableType && unread,
    /* Suppression réservée au vendeur : le client ne supprime jamais. */
    canDelete: isAuthor && !deleted && (input.senderRole ?? "") === "seller",
  };
}

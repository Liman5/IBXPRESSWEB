/**
 * IBXpress – Chat : DROITS SUR UN MESSAGE (module PUR, testable).
 *
 * Qui peut quoi ?
 *   - COPIER / RÉPONDRE / TRADUIRE : quiconque voit le message ;
 *   - MODIFIER / SUPPRIMER : UNIQUEMENT son auteur, et seulement un texte
 *     encore vivant (`deleted_at` absent).
 *
 * Le serveur applique exactement cette règle avant d'écrire : l'interface ne
 * fait qu'afficher les options autorisées — elle n'est jamais l'autorité.
 */

export interface MessageRightsInput {
  /** Auteur du message (`null` = message système). */
  senderId: string | null;
  /** Personne connectée qui regarde le fil. */
  viewerId: string | null;
  /** Message déjà supprimé (suppression logique). */
  deletedAt?: string | null;
  /** Type du message : une facture ou une image ne se « modifie » pas. */
  type?: string | null;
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

  return {
    canCopy: true,
    canReply: !deleted,
    canTranslate: !deleted,
    canEdit: isAuthor && !deleted && editableType,
    canDelete: isAuthor && !deleted,
  };
}

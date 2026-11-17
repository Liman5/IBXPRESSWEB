/**
 * IBXpress – Motifs d'annulation d'une commande (module PUR).
 *
 * POURQUOI UNE LISTE : un motif libre ne dit rien au client. Le vendeur choisit
 * un motif LISIBLE (« Rupture de stock », « Article endommagé »…), et « Autre »
 * lui permet de préciser. Le texte retenu est enregistré tel quel (traçabilité)
 * et communiqué au client avec le remboursement.
 *
 * Aucune base, aucun réseau : couvert par tests/orders/cancelReasons.test.ts.
 */

export interface CancelReasonOption {
  code: string;
  label: string;
  /** « Autre » exige une précision écrite par le vendeur. */
  requiresDetail: boolean;
}

export const ORDER_CANCEL_OTHER = "other";
export const CANCEL_REASON_MAX_LENGTH = 300;
export const CANCEL_REASON_MIN_DETAIL = 3;

export const ORDER_CANCEL_REASONS: readonly CancelReasonOption[] = [
  { code: "stock", label: "Rupture de stock", requiresDetail: false },
  { code: "damaged", label: "Article endommagé ou défectueux", requiresDetail: false },
  { code: "address", label: "Adresse de livraison introuvable", requiresDetail: false },
  { code: "delay", label: "Délai de livraison impossible à tenir", requiresDetail: false },
  { code: "price", label: "Erreur de prix", requiresDetail: false },
  { code: "unreachable", label: "Client injoignable", requiresDetail: false },
  { code: ORDER_CANCEL_OTHER, label: "Autre (préciser)", requiresDetail: true },
] as const;

/** Option correspondant à un code, ou `null`. */
export function findCancelReason(code: string | null | undefined): CancelReasonOption | null {
  if (typeof code !== "string" || code.length === 0) return null;
  return ORDER_CANCEL_REASONS.find((entry) => entry.code === code) ?? null;
}

/**
 * Motif réellement enregistré (texte lisible), ou `null` si rien d'exploitable.
 *
 * Un code inconnu retombe sur le texte libre : les anciens écrans qui
 * n'envoyaient qu'un motif restent acceptés.
 */
export function resolveCancelReason(
  code: string | null | undefined,
  detail: string | null | undefined,
): string | null {
  const cleanDetail =
    typeof detail === "string" ? detail.trim().slice(0, CANCEL_REASON_MAX_LENGTH) : "";
  const option = findCancelReason(code);

  if (!option) return cleanDetail.length > 0 ? cleanDetail : null;
  if (option.requiresDetail) return cleanDetail.length > 0 ? cleanDetail : null;

  return option.label;
}

/** Le choix est-il exploitable ? (« Autre » exige une précision lisible.) */
export function isCancelReasonReady(
  code: string | null | undefined,
  detail: string | null | undefined,
): boolean {
  const option = findCancelReason(code);
  const cleanDetail = typeof detail === "string" ? detail.trim() : "";

  if (!option) return cleanDetail.length >= CANCEL_REASON_MIN_DETAIL;
  if (option.requiresDetail) return cleanDetail.length >= CANCEL_REASON_MIN_DETAIL;

  return true;
}

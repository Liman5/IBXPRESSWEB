/**
 * IBXpress – Règles de PAIEMENT d'une commande (PUR, sans base de données).
 *
 * Deux décisions y sont centralisées parce qu'elles touchent l'argent :
 *
 *   1. une commande peut-elle être RÉGLÉE avec le solde IBX ?
 *      (voir aussi `isSettleableOrder` côté portefeuille)
 *   2. une commande peut-elle être CLÔTURÉE comme impayée par l'administration ?
 *      — c'est une reconnaissance de perte : elle exige un motif écrit, et elle
 *      ne doit jamais pouvoir transformer une vente encaissée en perte.
 */

/** Longueur minimale du motif de clôture : une perte doit rester explicable. */
export const WRITE_OFF_MIN_REASON_LENGTH = 10;

/** États de paiement qui signifient « déjà réglé » : jamais clôturables. */
export const SETTLED_PAYMENT_STATUSES: readonly string[] = ["paid", "cod_collected"];

/** États de paiement relevant du circuit PAIEMENT À LA LIVRAISON. */
export const COD_PAYMENT_STATUSES: readonly string[] = ["cod_pending", "cod_incident"];

/** État posé par une clôture administrative. */
export const WRITE_OFF_PAYMENT_STATUS = "written_off";

/** Commande proposée à une clôture (vue d'administration). */
export interface WriteOffCandidateView {
  id: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  totalAmount: number;
  currency: string;
  createdAt: string | null;
}

export function normalizePaymentStatus(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/** La commande est-elle déjà réglée (en ligne ou par le livreur) ? */
export function isSettledPayment(paymentStatus: unknown): boolean {
  return SETTLED_PAYMENT_STATUSES.includes(normalizePaymentStatus(paymentStatus));
}

/**
 * La commande relève-t-elle du paiement à la livraison ?
 *
 * Dans ce cas elle ne se clôture pas comme « impayée » : son encaissement doit
 * d'abord être déclaré, ou l'incident traité.
 */
export function isCashOnDeliveryPayment(paymentStatus: unknown): boolean {
  return COD_PAYMENT_STATUSES.includes(normalizePaymentStatus(paymentStatus));
}

/** La commande a-t-elle déjà été clôturée comme impayée ? */
export function isWrittenOff(paymentStatus: unknown): boolean {
  return normalizePaymentStatus(paymentStatus) === WRITE_OFF_PAYMENT_STATUS;
}

/**
 * Cette commande peut-elle être clôturée comme IMPAYÉE ?
 *
 *   * déjà réglée → NON (on ne transforme pas une vente en perte) ;
 *   * paiement à la livraison → NON (circuit propre à dénouer) ;
 *   * déjà clôturée → NON (déjà fait, l'opération est idempotente) ;
 *   * annulée → NON (il n'y a plus rien à régler) ;
 *   * sinon (`unpaid`, `declared`, état inconnu) → OUI.
 */
export function isWriteOffCandidate(order: {
  paymentStatus?: unknown;
  status?: unknown;
}): boolean {
  const status = typeof order.status === "string" ? order.status.trim().toLowerCase() : "";
  if (status === "cancelled") return false;
  if (isSettledPayment(order.paymentStatus)) return false;
  if (isCashOnDeliveryPayment(order.paymentStatus)) return false;
  if (isWrittenOff(order.paymentStatus)) return false;
  return true;
}

/** Le motif saisi est-il exploitable ? (message d'aide inclus) */
export function validateWriteOffReason(reason: unknown): {
  ok: boolean;
  reason: string;
  error: string;
} {
  const value = typeof reason === "string" ? reason.trim() : "";
  if (value.length < WRITE_OFF_MIN_REASON_LENGTH) {
    return {
      ok: false,
      reason: value,
      error:
        `Motif requis : décrivez la raison en ${WRITE_OFF_MIN_REASON_LENGTH} caractères minimum. `
        + "Cette décision retire sa recette au vendeur : elle doit rester explicable.",
    };
  }
  return { ok: true, reason: value, error: "" };
}

/** Libellé d'état de paiement, tel qu'il doit apparaître au client et à l'admin. */
export function paymentStatusLabel(paymentStatus: unknown): string {
  switch (normalizePaymentStatus(paymentStatus)) {
    case "unpaid":
      return "Non réglée";
    case "declared":
      return "Paiement annoncé";
    case "paid":
      return "Réglée";
    case "cod_pending":
      return "Frais à encaisser à la livraison";
    case "cod_collected":
      return "Frais encaissés à la livraison";
    case "refunded":
      return "Remboursée";
    case WRITE_OFF_PAYMENT_STATUS:
      return "Clôturée comme impayée";
    default:
      return "État inconnu";
  }
}

/**
 * IBXpress – Livraison : cohérence entre le mode PAYÉ et le mode EXÉCUTÉ (E4).
 *
 * Module PUR : aucune base, aucun réseau — testable directement.
 *
 * RÈGLE : le mode de référence est celui du CLIENT (`order_deliveries.mode`).
 * Le vendeur peut exécuter autrement, mais seulement :
 *   * en donnant un MOTIF suffisamment explicite ;
 *   * avec une trace (`delivery_events`) et une annonce au client.
 */
import {
  DELIVERY_MODE_LABELS,
  DELIVERY_MODES,
  MIN_MODE_OVERRIDE_REASON,
  type DeliveryMode,
} from "./constants";

export interface ModeConsistencyInput {
  /** Mode choisi et payé par le client (`null` = commande sans choix, legacy). */
  clientMode: string | null;
  /** Mode que le vendeur veut exécuter. */
  requestedMode: string;
  /** Motif saisi par le vendeur (facultatif). */
  reason: string | null;
}

export interface ModeConsistencyResult {
  /** Le mode exécuté diffère-t-il de celui payé ? */
  modeChanged: boolean;
  /** Un motif est-il exigé (et pas encore fourni) ? */
  needsReason: boolean;
  /** Motif normalisé (chaîne vide si absent). */
  reason: string;
  /** Message client, prêt à afficher (vide si aucun écart). */
  message: string;
}

export function modeLabel(mode: string | null): string {
  if (!mode) return "";
  return (DELIVERY_MODE_LABELS as Record<string, string>)[mode] ?? mode;
}

/**
 * Décide si le mode demandé est conforme au mode payé.
 * `needsReason: true` ⇒ le serveur doit REFUSER la création (409).
 */
export function checkModeConsistency(input: ModeConsistencyInput): ModeConsistencyResult {
  const reason = (input.reason ?? "").trim();
  const modeChanged = input.clientMode !== null && input.clientMode !== input.requestedMode;

  if (!modeChanged) {
    return { modeChanged: false, needsReason: false, reason: "", message: "" };
  }

  const needsReason = reason.length < MIN_MODE_OVERRIDE_REASON;

  return {
    modeChanged: true,
    needsReason,
    reason,
    message:
      `La livraison sera assurée par « ${modeLabel(input.requestedMode)} » `
      + `au lieu de « ${modeLabel(input.clientMode)} ». Motif : ${reason || "—"}`,
  };
}

/** Message d'erreur (serveur → vendeur) quand le motif manque. */
export function describeMissingModeReason(clientMode: string, requestedMode: string): string {
  void requestedMode;
  return (
    `Le client a choisi « ${modeLabel(clientMode)} ». Pour exécuter la livraison autrement, `
    + "indiquez un motif : il sera communiqué au client."
  );
}

/** Type utilitaire : le mode demandé est-il un mode connu ? */
export function isKnownMode(mode: string, known: readonly string[]): boolean {
  return known.includes(mode as DeliveryMode);
}

/**
 * E6 — Le client a-t-il choisi le RETRAIT CHEZ LE VENDEUR ?
 *
 * Dans ce cas AUCUNE expédition ne doit exister : la remise est prouvée par un
 * code de retrait sur la commande, sans livreur. Ce n'est pas un « mode
 * d'exécution différent » (donc pas un simple motif à fournir) : c'est une autre
 * nature de réception.
 */
export function isPickupMode(mode: string | null): boolean {
  return mode === DELIVERY_MODES.SELLER_PICKUP;
}

/** Message serveur → vendeur (409) quand une expédition est tentée sur un retrait. */
export function describePickupOnlyOrder(): string {
  return (
    "Le client a choisi de retirer sa commande chez vous : aucune expédition ne doit être créée. "
    + "Marquez la commande « prête pour retrait » pour lui remettre le code de retrait."
  );
}


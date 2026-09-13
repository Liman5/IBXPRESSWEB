/**
 * IBXpress – Livraison : machine d'état stricte (§17).
 *
 * REGLE : aucun acteur (acheteur, vendeur, livreur, admin) ne peut passer
 * d'un état à un autre sans que la transition figure dans le tableau
 * DELIVERY_TRANSITIONS ci-dessous. Toute transition est donc vérifiable et
 * testable, et le journal d'événements (§27) enregistre l'état précédent.
 *
 * Ce module est PUR (aucun accès réseau ni base de données) : il est utilisé
 * côté serveur (API) et vérifié par tests/delivery/stateMachine.test.ts.
 */

import { DELIVERY_STATUS, TERMINAL_DELIVERY_STATUSES, type DeliveryStatus } from "./constants";

const S = DELIVERY_STATUS;

/**
 * Transitions autorisées. Clé = état courant, valeur = états atteignables.
 *
 * Notes de conception :
 * - `pickup_verification` ne mène à `picked_up` QUE via un code de collecte
 *   valide (voir TRANSITIONS_REQUIRING_VERIFICATION et §13).
 * - `delivery_verification` ne mène à `delivered` QUE via un code de livraison
 *   valide et à usage unique (§18).
 * - Un retour en arrière (ex : `driver_assigned` → `waiting_for_driver`) est
 *   autorisé pour la réattribution après refus ou abandon d'un livreur.
 * - `incident` et `suspended` exigent une décision du support pour reprendre
 *   le cycle nominal : la transition reste listée mais n'est déclenchable que
 *   par un administrateur (contrôle d'autorisation côté serveur, §33).
 */
export const DELIVERY_TRANSITIONS: Record<DeliveryStatus, readonly DeliveryStatus[]> = {
  created: [S.WAITING_FOR_DRIVER, S.CANCELLED],

  waiting_for_driver: [S.DRIVER_ASSIGNED, S.SUSPENDED, S.CANCELLED, S.FAILED],

  driver_assigned: [S.DRIVER_ACCEPTED, S.WAITING_FOR_DRIVER, S.REASSIGNMENT_REQUIRED, S.CANCELLED, S.FAILED],

  /**
   * Le livreur peut se rendre directement chez le vendeur (l'état « en route »
   * est un suivi optionnel) puis arriver : aucune étape de VÉRIFICATION n'est
   * sautée pour autant (le code de collecte reste obligatoire, §13).
   */
  driver_accepted: [
    S.DRIVER_EN_ROUTE_TO_PICKUP,
    S.DRIVER_ARRIVED_PICKUP,
    S.WAITING_FOR_DRIVER,
    S.REASSIGNMENT_REQUIRED,
    S.INCIDENT,
    S.FAILED,
  ],

  driver_en_route_to_pickup: [S.DRIVER_ARRIVED_PICKUP, S.REASSIGNMENT_REQUIRED, S.INCIDENT, S.FAILED],

  driver_arrived_pickup: [S.PICKUP_VERIFICATION, S.REASSIGNMENT_REQUIRED, S.INCIDENT, S.FAILED],

  pickup_verification: [S.PICKED_UP, S.DRIVER_ARRIVED_PICKUP, S.REASSIGNMENT_REQUIRED, S.INCIDENT, S.FAILED],

  /**
   * §6/§20.5 – le livreur affecté ne peut plus assurer la collecte. La mission
   * repart dans le pool (`waiting_for_driver`) ; l'affectation précédente reste
   * dans `delivery_offers` (aucun `driver_id` écrasé sans trace).
   * L'état ne peut PAS mener directement à `picked_up` : le colis n'a jamais été
   * remis, aucune preuve de collecte n'existe.
   */
  reassignment_required: [S.WAITING_FOR_DRIVER, S.INCIDENT, S.CANCELLED, S.FAILED],

  picked_up: [S.IN_TRANSIT, S.RETURN_REQUIRED, S.INCIDENT, S.FAILED],

  in_transit: [S.DRIVER_ARRIVED_DELIVERY, S.RETURN_REQUIRED, S.INCIDENT, S.FAILED],

  driver_arrived_delivery: [S.DELIVERY_VERIFICATION, S.RETURN_REQUIRED, S.INCIDENT, S.FAILED],

  delivery_verification: [
    S.DELIVERED,
    S.DRIVER_ARRIVED_DELIVERY,
    S.RETURN_REQUIRED,
    S.INCIDENT,
    S.FAILED,
  ],

  delivered: [S.DISPUTED],

  cancelled: [],

  failed: [S.RETURN_REQUIRED, S.CANCELLED, S.INCIDENT],

  return_required: [S.RETURN_ASSIGNED, S.CANCELLED],

  return_assigned: [S.RETURN_PICKUP, S.CANCELLED, S.FAILED],

  return_pickup: [S.RETURN_IN_TRANSIT, S.INCIDENT, S.FAILED],

  return_in_transit: [S.RETURNED_TO_SELLER, S.INCIDENT, S.FAILED],

  returned_to_seller: [S.DISPUTED],

  disputed: [S.CANCELLED, S.FAILED, S.RETURNED_TO_SELLER],

  incident: [S.WAITING_FOR_DRIVER, S.DRIVER_EN_ROUTE_TO_PICKUP, S.RETURN_REQUIRED, S.FAILED, S.CANCELLED],

  suspended: [S.WAITING_FOR_DRIVER, S.CANCELLED, S.FAILED],
};

/** Erreur levée lorsqu'une transition interdite est tentée. */
export class DeliveryTransitionError extends Error {
  readonly from: DeliveryStatus;
  readonly to: DeliveryStatus;

  constructor(from: DeliveryStatus, to: DeliveryStatus, message?: string) {
    super(message ?? `Transition de livraison interdite : ${from} → ${to}`);
    this.name = "DeliveryTransitionError";
    this.from = from;
    this.to = to;
  }
}

/** Vérifie qu'une valeur quelconque est un statut de livraison connu. */
export function isDeliveryStatus(value: unknown): value is DeliveryStatus {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(DELIVERY_TRANSITIONS, value);
}

/** La transition from → to est-elle autorisée ? */
export function canTransition(from: DeliveryStatus, to: DeliveryStatus): boolean {
  const allowed = DELIVERY_TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

/** Idem mais lève une DeliveryTransitionError si la transition est interdite. */
export function assertTransition(from: DeliveryStatus, to: DeliveryStatus): void {
  if (!canTransition(from, to)) throw new DeliveryTransitionError(from, to);
}

/** État final (aucune sortie possible) ? */
export function isTerminalStatus(status: DeliveryStatus): boolean {
  return TERMINAL_DELIVERY_STATUSES.includes(status);
}

/** États atteignables depuis un statut donné. */
export function nextStatuses(status: DeliveryStatus): readonly DeliveryStatus[] {
  return DELIVERY_TRANSITIONS[status] ?? [];
}

/* ───────────────── Transitions exigeant une vérification (§13 et §18) ────── */

export type DeliveryVerificationKind = "pickup_code" | "delivery_code";

/**
 * Passages qui ne peuvent PAS être validés par un simple clic :
 * il faut un code à usage unique (collecte ou livraison).
 */
export const TRANSITIONS_REQUIRING_VERIFICATION: ReadonlyArray<{
  from: DeliveryStatus;
  to: DeliveryStatus;
  requires: DeliveryVerificationKind;
}> = [
  { from: S.PICKUP_VERIFICATION, to: S.PICKED_UP, requires: "pickup_code" },
  { from: S.DELIVERY_VERIFICATION, to: S.DELIVERED, requires: "delivery_code" },
];

/** Renvoie le type de vérification exigé pour la transition, sinon null. */
export function transitionRequiresVerification(
  from: DeliveryStatus,
  to: DeliveryStatus,
): DeliveryVerificationKind | null {
  const match = TRANSITIONS_REQUIRING_VERIFICATION.find((t) => t.from === from && t.to === to);
  return match ? match.requires : null;
}

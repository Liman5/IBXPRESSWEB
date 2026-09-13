/**
 * IBXpress – Livraison : autorisations sur les missions (§33).
 *
 * REGLE : le serveur ne se contente pas de vérifier « qui appelle » ; il vérifie
 * aussi que CET acteur a le droit de déclencher CETTE action sur CETTE mission
 * dans CET état. Toute décision est centralisée ici et testable.
 *
 * Aucun acteur ne peut forcer un état : la machine d'état (stateMachine.ts)
 * reste la seconde barrière.
 *
 * Module PUR, couvert par tests/delivery/missionPermissions.test.ts.
 */

import { DELIVERY_STATUS, type DeliveryStatus } from "./constants";
import { canTransition } from "./stateMachine";

const S = DELIVERY_STATUS;

/** Acteurs possibles d'une action sur une mission (§27). */
export const MISSION_ACTORS = {
  BUYER: "buyer",
  SELLER: "seller",
  DRIVER: "driver",
  ADMIN: "admin",
  SYSTEM: "system",
} as const;

export type MissionActor = (typeof MISSION_ACTORS)[keyof typeof MISSION_ACTORS];

/** Actions disponibles en Phase 3 (les actions livreur arrivent en Phase 4+). */
export const MISSION_ACTIONS = {
  CONFIRM: "confirm",
  CANCEL: "cancel",
  VALIDATE_QUOTE: "validate_quote",
  /**
   * §6/§20.5 – libération d'une affectation : le livreur affecté ne peut plus
   * assurer la collecte, la mission repart dans le pool.
   */
  RELEASE: "release",
} as const;

export type MissionAction = (typeof MISSION_ACTIONS)[keyof typeof MISSION_ACTIONS];

export interface MissionActionContext {
  status: DeliveryStatus;
  requiresQuote: boolean;
  deliveryFee: number | null;
  quoteAmount?: number | null;
  /** Statut cible (utilisé pour les actions qui changent d'état). */
  targetStatus: DeliveryStatus;
}

export interface MissionActionDecision {
  allowed: boolean;
  /** Motif lisible, destiné à l'API (jamais technique). */
  reason?: string;
}

const ALLOWED: MissionActionDecision = { allowed: true };

function denied(reason: string): MissionActionDecision {
  return { allowed: false, reason };
}

/** Qui peut annuler une mission et jusqu'à quel état ? */
const CANCEL_ALLOWED_STATUSES: Record<MissionActor, readonly DeliveryStatus[]> = {
  buyer: [S.CREATED, S.WAITING_FOR_DRIVER],
  seller: [S.CREATED, S.WAITING_FOR_DRIVER, S.DRIVER_ASSIGNED],
  admin: [S.CREATED, S.WAITING_FOR_DRIVER, S.DRIVER_ASSIGNED, S.DRIVER_ACCEPTED],
  driver: [],
  system: [S.CREATED, S.WAITING_FOR_DRIVER, S.DRIVER_ASSIGNED, S.DRIVER_ACCEPTED],
};

/**
 * §6/§20.5 – états pendant lesquels une affectation peut encore être libérée.
 * Le colis N'A PAS encore été remis au livreur : la réattribution est possible.
 */
const RELEASABLE_STATUSES: readonly DeliveryStatus[] = [
  S.DRIVER_ASSIGNED,
  S.DRIVER_ACCEPTED,
  S.DRIVER_EN_ROUTE_TO_PICKUP,
  S.DRIVER_ARRIVED_PICKUP,
  S.PICKUP_VERIFICATION,
];

/**
 * Décide si `actor` peut exécuter `action` sur la mission décrite par `context`.
 * L'ordre des contrôles est volontairement : droits → état → règles métier.
 */
export function canPerformMissionAction(
  actor: MissionActor,
  action: MissionAction,
  context: MissionActionContext,
): MissionActionDecision {
  const staff = actor === MISSION_ACTORS.SELLER || actor === MISSION_ACTORS.ADMIN;

  switch (action) {
    case MISSION_ACTIONS.CONFIRM: {
      if (!staff) {
        return denied("Seul le vendeur ou IBXpress peut confirmer une expédition.");
      }
      if (!canTransition(context.status, context.targetStatus)) {
        return denied(`Transition interdite : ${context.status} → ${context.targetStatus}.`);
      }
      // §3, modèle 5 : une livraison sur devis non validé n'est pas expédiable.
      if (context.requiresQuote && context.deliveryFee === null) {
        return denied(
          "Le tarif de livraison n'est pas validé : la commande n'est pas encore expédiable.",
        );
      }
      return ALLOWED;
    }

    case MISSION_ACTIONS.CANCEL: {
      const allowedStatuses = CANCEL_ALLOWED_STATUSES[actor];
      if (!allowedStatuses || allowedStatuses.length === 0) {
        return denied("Cet acteur ne peut pas annuler une mission.");
      }
      if (!allowedStatuses.includes(context.status)) {
        return denied(`Annulation impossible depuis le statut ${context.status}.`);
      }
      if (!canTransition(context.status, S.CANCELLED)) {
        return denied(`Transition interdite : ${context.status} → cancelled.`);
      }
      return ALLOWED;
    }

    case MISSION_ACTIONS.VALIDATE_QUOTE: {
      if (!staff) {
        return denied("Seul le vendeur ou IBXpress peut valider un tarif de livraison.");
      }
      if (context.status !== S.CREATED) {
        return denied("Le tarif ne peut être validé qu'avant la confirmation de l'expédition.");
      }
      const amount = context.quoteAmount ?? null;
      if (amount === null || !Number.isFinite(amount) || amount <= 0) {
        return denied("Le montant du devis doit être supérieur à 0.");
      }
      return ALLOWED;
    }

    case MISSION_ACTIONS.RELEASE: {
      // Seul le livreur affecté (ou IBXpress pour débloquer) peut libérer.
      if (actor !== MISSION_ACTORS.DRIVER && actor !== MISSION_ACTORS.ADMIN) {
        return denied("Seul le livreur affecté ou IBXpress peut libérer cette mission.");
      }
      // Après la collecte, le colis est chez le livreur : c'est un retour (§16).
      if (!RELEASABLE_STATUSES.includes(context.status)) {
        return denied(
          "Le colis a déjà été collecté : déclarez un incident ou un retour au lieu d'une réattribution.",
        );
      }
      if (!canTransition(context.status, S.REASSIGNMENT_REQUIRED)) {
        return denied(`Transition interdite : ${context.status} → reassignment_required.`);
      }
      return ALLOWED;
    }

    default:
      return denied("Action inconnue.");
  }
}

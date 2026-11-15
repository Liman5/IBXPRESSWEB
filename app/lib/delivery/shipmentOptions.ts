/**
 * IBXpress – Livraison : les QUATRE façons d'exécuter une livraison (E5).
 *
 * Module PUR : aucune base, aucun réseau.
 *
 * Le CLIENT choisit une méthode de réception et un prix (E4). Le VENDEUR choisit
 * ensuite **comment** il exécute — c'est ce que décrit ce module :
 *
 *   1. réseau de livreurs IBXpress  → mode `ibxpress_driver`
 *   2. mon équipe                   → mode `seller_driver` + membre assigné
 *   3. je livre moi-même            → mode `seller_driver`, AUCUN membre d'équipe,
 *                                     marqueur `seller_self_delivery`
 *   4. transporteur externe         → ⛔ indisponible (intégration non prête)
 *
 * Aucune de ces options ne modifie le prix : seul le mode d'exécution change, et
 * un écart avec le choix du client reste soumis à motif + journal (E4).
 */
import { DELIVERY_MODES, type DeliveryMode } from "./constants";

export const SHIPMENT_EXECUTIONS = {
  NETWORK: "network",
  TEAM: "team",
  SELF: "self",
  EXTERNAL: "external",
} as const;

export type ShipmentExecution = (typeof SHIPMENT_EXECUTIONS)[keyof typeof SHIPMENT_EXECUTIONS];

export interface ShipmentExecutionOption {
  value: ShipmentExecution;
  label: string;
  hint: string;
  /** L'option peut-elle être utilisée aujourd'hui ? */
  available: boolean;
  /** Mode réellement enregistré (null pour une option indisponible). */
  mode: DeliveryMode | null;
  /** Le vendeur est-il lui-même l'exécutant ? */
  selfDelivery: boolean;
  /** Message affiché quand l'option n'est pas disponible. */
  unavailableReason: string | null;
}

const NETWORK = DELIVERY_MODES.IBXPRESS_DRIVER;
const TEAM = DELIVERY_MODES.SELLER_DRIVER;

export const SHIPMENT_EXECUTION_OPTIONS: readonly ShipmentExecutionOption[] = [
  {
    value: SHIPMENT_EXECUTIONS.NETWORK,
    label: "Réseau de livreurs IBXpress",
    hint: "Votre colis est proposé aux livreurs éligibles ; le premier qui accepte le livre.",
    available: true,
    mode: NETWORK,
    selfDelivery: false,
    unavailableReason: null,
  },
  {
    value: SHIPMENT_EXECUTIONS.TEAM,
    label: "Mon équipe",
    hint: "Vous confiez la course à un membre de votre équipe de livraison.",
    available: true,
    mode: TEAM,
    selfDelivery: false,
    unavailableReason: null,
  },
  {
    value: SHIPMENT_EXECUTIONS.SELF,
    label: "Je livre moi-même",
    hint: "Vous effectuez la livraison personnellement. Aucun membre d'équipe n'est créé.",
    available: true,
    mode: TEAM,
    selfDelivery: true,
    unavailableReason: null,
  },
  {
    value: SHIPMENT_EXECUTIONS.EXTERNAL,
    label: "Transporteur externe",
    hint: "Service partenaire (à venir).",
    available: false,
    mode: null,
    selfDelivery: false,
    unavailableReason: "Indisponible pour le moment",
  },
];

/** Option correspondant à une valeur (jamais null pour une valeur connue). */
export function executionOption(value: string): ShipmentExecutionOption | null {
  return SHIPMENT_EXECUTION_OPTIONS.find((option) => option.value === value) ?? null;
}

/**
 * Traduit un choix d'écran en mode réellement envoyé au serveur.
 * `null` = option indisponible : rien ne doit être créé.
 */
export function executionToMode(value: string): { mode: DeliveryMode; selfDelivery: boolean } | null {
  const option = executionOption(value);
  if (!option || !option.available || !option.mode) return null;
  return { mode: option.mode, selfDelivery: option.selfDelivery };
}

/**
 * Retrouve l'option d'écran à partir de ce qui est enregistré sur la mission.
 * Utile pour réafficher l'état réel (et pour les tests de cohérence).
 */
export function executionFromMission(mode: string, selfDelivery: boolean): ShipmentExecution {
  if (mode === DELIVERY_MODES.EXTERNAL_CARRIER) return SHIPMENT_EXECUTIONS.EXTERNAL;
  if (mode === DELIVERY_MODES.IBXPRESS_DRIVER) return SHIPMENT_EXECUTIONS.NETWORK;
  return selfDelivery ? SHIPMENT_EXECUTIONS.SELF : SHIPMENT_EXECUTIONS.TEAM;
}

/** Une option est-elle sélectionnable ? */
export function isExecutionAvailable(value: string): boolean {
  return executionOption(value)?.available === true;
}

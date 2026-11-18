/**
 * IBXpress – Livraison : constantes du domaine.
 *
 * Les valeurs stockees en base (PostgreSQL) et les valeurs utilisees par le
 * domaine TypeScript sont STRICTEMENT identiques (snake_case minuscule) :
 * il n'existe aucune table de conversion, donc aucun risque de decalage.
 * La correspondance avec les etats du cahier des charges (ex : CREATED) est
 * documentee dans DELIVERY_STATUS_SPEC_CODES.
 *
 * Aucun montant n'est declare ici : les montants vivent en base
 * (driver_levels, delivery_rates) et dans la configuration centralisee
 * (voir ./config.ts et ./driverLevels.ts).
 */

/* ────────────────────────────── Modes de livraison ───────────────────────── */

export const DELIVERY_MODES = {
  IBXPRESS_DRIVER: "ibxpress_driver",
  SELLER_DRIVER: "seller_driver",
  EXTERNAL_CARRIER: "external_carrier",
  PICKUP_POINT: "pickup_point",
  SELLER_PICKUP: "seller_pickup",
  /**
   * « Contacter le vendeur pour le prix » (spec §3, §15) : le vendeur ne donne
   * aucun tarif à l'avance — le client discute avec lui (chat) et reçoit un
   * devis. Aucun prix n'est inventé, aucune expédition n'est créée.
   */
  CONTACT_SELLER: "contact_seller",
} as const;

export type DeliveryMode = (typeof DELIVERY_MODES)[keyof typeof DELIVERY_MODES];

export const DELIVERY_MODE_LIST: readonly DeliveryMode[] = [
  DELIVERY_MODES.IBXPRESS_DRIVER,
  DELIVERY_MODES.SELLER_DRIVER,
  DELIVERY_MODES.EXTERNAL_CARRIER,
  DELIVERY_MODES.PICKUP_POINT,
  DELIVERY_MODES.SELLER_PICKUP,
  DELIVERY_MODES.CONTACT_SELLER,
];

export const DELIVERY_MODE_LABELS: Record<DeliveryMode, string> = {
  ibxpress_driver: "Réseau de livreurs IBXpress",
  seller_driver: "Livraison par l'équipe du vendeur",
  external_carrier: "Transporteur externe",
  pickup_point: "Point relais",
  seller_pickup: "Retrait chez le vendeur",
  contact_seller: "Contacter le vendeur pour le prix",
};

/** Modes pour lesquels une mission de livraison (et donc un suivi) est créée. */
export const MODES_REQUIRING_MISSION: readonly DeliveryMode[] = [
  DELIVERY_MODES.IBXPRESS_DRIVER,
  DELIVERY_MODES.SELLER_DRIVER,
  DELIVERY_MODES.EXTERNAL_CARRIER,
  DELIVERY_MODES.PICKUP_POINT,
];

/**
 * Mods acceptés à la CRÉATION d'une mission.
 * - `seller_pickup` (retrait chez le vendeur) ne crée pas d'expédition.
 * - `pickup_point` (point relais) est ouvert depuis la Phase 13 : le point
 *   relais est rattaché ensuite (`POST /api/delivery/missions/{id}/relay`).
 */
export const MISSION_MODES: readonly DeliveryMode[] = [
  DELIVERY_MODES.IBXPRESS_DRIVER,
  DELIVERY_MODES.SELLER_DRIVER,
  DELIVERY_MODES.EXTERNAL_CARRIER,
  DELIVERY_MODES.PICKUP_POINT,
];

/* ─────────────────────────── Statuts de livraison (§17) ──────────────────── */

export const DELIVERY_STATUS = {
  CREATED: "created",
  WAITING_FOR_DRIVER: "waiting_for_driver",
  DRIVER_ASSIGNED: "driver_assigned",
  DRIVER_ACCEPTED: "driver_accepted",
  DRIVER_EN_ROUTE_TO_PICKUP: "driver_en_route_to_pickup",
  DRIVER_ARRIVED_PICKUP: "driver_arrived_pickup",
  PICKUP_VERIFICATION: "pickup_verification",
  /**
   * §6/§20.5 – le livreur affecté ne peut pas assurer la collecte (indisponible,
   * abandon, empêchement). La mission repart dans le pool : la nouvelle
   * affectation est enregistrée dans `delivery_offers`, l'ancienne reste dans
   * l'historique (aucun écrasement de `driver_id` sans trace).
   */
  REASSIGNMENT_REQUIRED: "reassignment_required",
  PICKED_UP: "picked_up",
  IN_TRANSIT: "in_transit",
  DRIVER_ARRIVED_DELIVERY: "driver_arrived_delivery",
  DELIVERY_VERIFICATION: "delivery_verification",
  DELIVERED: "delivered",
  CANCELLED: "cancelled",
  FAILED: "failed",
  RETURN_REQUIRED: "return_required",
  RETURN_ASSIGNED: "return_assigned",
  RETURN_PICKUP: "return_pickup",
  RETURN_IN_TRANSIT: "return_in_transit",
  RETURNED_TO_SELLER: "returned_to_seller",
  DISPUTED: "disputed",
  INCIDENT: "incident",
  SUSPENDED: "suspended",
} as const;

export type DeliveryStatus = (typeof DELIVERY_STATUS)[keyof typeof DELIVERY_STATUS];

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  created: "Créée",
  waiting_for_driver: "Recherche d'un livreur",
  driver_assigned: "Livreur assigné",
  driver_accepted: "Mission acceptée",
  driver_en_route_to_pickup: "En route vers le vendeur",
  driver_arrived_pickup: "Livreur arrivé chez le vendeur",
  pickup_verification: "Vérification du code de collecte",
  picked_up: "Colis récupéré",
  in_transit: "En transit",
  driver_arrived_delivery: "Livreur arrivé chez le client",
  delivery_verification: "Vérification du code de livraison",
  delivered: "Livré",
  cancelled: "Annulée",
  failed: "Échouée",
  return_required: "Retour demandé",
  return_assigned: "Retour assigné",
  return_pickup: "Retour en cours de collecte",
  return_in_transit: "Retour en transit",
  returned_to_seller: "Retourné au vendeur",
  disputed: "En litige",
  incident: "Incident",
  reassignment_required: "Réattribution nécessaire",
  suspended: "Suspendue",
};

/** Noms fonctionnels du cahier des charges (§17) – traçabilité/documentation. */
export const DELIVERY_STATUS_SPEC_CODES: Record<DeliveryStatus, string> = {
  created: "CREATED",
  waiting_for_driver: "WAITING_FOR_DRIVER",
  driver_assigned: "DRIVER_ASSIGNED",
  driver_accepted: "DRIVER_ACCEPTED",
  driver_en_route_to_pickup: "DRIVER_EN_ROUTE_TO_PICKUP",
  driver_arrived_pickup: "DRIVER_ARRIVED_PICKUP",
  pickup_verification: "PICKUP_VERIFICATION",
  picked_up: "PICKED_UP",
  in_transit: "IN_TRANSIT",
  driver_arrived_delivery: "DRIVER_ARRIVED_DELIVERY",
  delivery_verification: "DELIVERY_VERIFICATION",
  delivered: "DELIVERED",
  cancelled: "CANCELLED",
  failed: "FAILED",
  return_required: "RETURN_REQUIRED",
  return_assigned: "RETURN_ASSIGNED",
  return_pickup: "RETURN_PICKUP",
  return_in_transit: "RETURN_IN_TRANSIT",
  returned_to_seller: "RETURNED_TO_SELLER",
  disputed: "DISPUTED",
  incident: "INCIDENT",
  reassignment_required: "REASSIGNMENT_REQUIRED",
  suspended: "SUSPENDED",
};

/**
 * États dans lesquels une mission est « vivante » pour le livreur affecté.
 * `reassignment_required` en est exclu : le livreur n'est plus responsable de
 * cette mission tant qu'elle n'a pas été réaffectée.
 */
export const ACTIVE_DELIVERY_STATUSES: readonly DeliveryStatus[] = [
  DELIVERY_STATUS.DRIVER_ASSIGNED,
  DELIVERY_STATUS.DRIVER_ACCEPTED,
  DELIVERY_STATUS.DRIVER_EN_ROUTE_TO_PICKUP,
  DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP,
  DELIVERY_STATUS.PICKUP_VERIFICATION,
  DELIVERY_STATUS.PICKED_UP,
  DELIVERY_STATUS.IN_TRANSIT,
  DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY,
  DELIVERY_STATUS.DELIVERY_VERIFICATION,
];

/** États finaux : plus aucune transition n'est autorisée. */
export const TERMINAL_DELIVERY_STATUSES: readonly DeliveryStatus[] = [
  DELIVERY_STATUS.DELIVERED,
  DELIVERY_STATUS.CANCELLED,
  DELIVERY_STATUS.RETURNED_TO_SELLER,
];

/* ─────────────────────── Modèles de tarification (§3) ────────────────────── */

export const DELIVERY_RATE_MODELS = {
  PROVIDER: "provider",
  SELLER_FLAT: "seller_flat",
  ZONE: "zone",
  DISTANCE: "distance",
  QUOTE: "quote",
} as const;

export type DeliveryRateModel = (typeof DELIVERY_RATE_MODELS)[keyof typeof DELIVERY_RATE_MODELS];

export const DELIVERY_RATE_MODEL_LABELS: Record<DeliveryRateModel, string> = {
  provider: "Tarif du partenaire de livraison",
  seller_flat: "Tarif fixe défini par le vendeur",
  zone: "Tarif par zone",
  distance: "Tarif à la distance (base + km + poids)",
  quote: "Livraison sur devis",
};

/* ─────────────────────────── Statuts de livreur (§8) ─────────────────────── */
/**
 * E4 — Longueur minimale du motif exigé quand le vendeur exécute la livraison
 * autrement que selon le mode choisi (et payé) par le client. Un changement sans
 * motif serait invisible pour l'acheteur : il est refusé.
 */
export const MIN_MODE_OVERRIDE_REASON = 10;
export const DRIVER_STATUS = {
  PENDING: "pending",
  UNDER_REVIEW: "under_review",
  APPROVED: "approved",
  REJECTED: "rejected",
  SUSPENDED: "suspended",
  EXPIRED: "expired",
} as const;

export type DriverStatus = (typeof DRIVER_STATUS)[keyof typeof DRIVER_STATUS];

export const DRIVER_STATUS_LABELS: Record<DriverStatus, string> = {
  pending: "En attente de soumission",
  under_review: "En cours d'examen",
  approved: "Approuvé",
  rejected: "Rejeté",
  suspended: "Suspendu",
  expired: "Documents expirés",
};

/** Seul un livreur approuvé peut recevoir et accepter une mission. */
export const DRIVER_ACCEPTABLE_STATUS: readonly DriverStatus[] = [DRIVER_STATUS.APPROVED];

/* ──────────────────────────── Zones & couverture ─────────────────────────── */

export const COVERAGE_LEVELS = {
  LOCAL: "local",
  NATIONAL: "national",
  INTERNATIONAL: "international",
} as const;

export type CoverageLevel = (typeof COVERAGE_LEVELS)[keyof typeof COVERAGE_LEVELS];

export const COVERAGE_LEVEL_LABELS: Record<CoverageLevel, string> = {
  local: "Livraison locale",
  national: "Livraison nationale",
  international: "Livraison régionale / internationale",
};

/* ─────────────────── Types d'événements du journal (§27) ─────────────────── */

export const DELIVERY_EVENT_TYPES = {
  ORDER_CREATED: "ORDER_CREATED",
  DELIVERY_CREATED: "DELIVERY_CREATED",
  DRIVER_ASSIGNED: "DRIVER_ASSIGNED",
  DRIVER_ACCEPTED: "DRIVER_ACCEPTED",
  DRIVER_REJECTED: "DRIVER_REJECTED",
  /**
   * §6/§20.5 – le livreur affecté ne peut plus assurer la collecte : la mission
   * repart dans le pool. L'affectation précédente reste dans `delivery_offers`.
   */
  REASSIGNMENT_REQUIRED: "REASSIGNMENT_REQUIRED",
  /** La mission est remise à disposition des livreurs (après réattribution). */
  MISSION_REQUEUED: "MISSION_REQUEUED",
  DRIVER_EN_ROUTE: "DRIVER_EN_ROUTE",
  DRIVER_ARRIVED_PICKUP: "DRIVER_ARRIVED_PICKUP",
  PICKUP_CODE_FAILED: "PICKUP_CODE_FAILED",
  PICKUP_CONFIRMED: "PICKUP_CONFIRMED",
  /** Code de collecte émis ou réémis (§13). */
  PICKUP_CODE_ISSUED: "PICKUP_CODE_ISSUED",
  /** Code de livraison émis (§18). */
  DELIVERY_CODE_ISSUED: "DELIVERY_CODE_ISSUED",
  PACKAGE_PICKED_UP: "PACKAGE_PICKED_UP",
  LOCATION_UPDATED: "LOCATION_UPDATED",
  LOCATION_UNAVAILABLE: "LOCATION_UNAVAILABLE",
  /**
   * Rappel envoyé au livreur qui n'a pas réactivé sa localisation pendant une
   * mission active (5 rappels maximum, un toutes les 5 minutes).
   */
  LOCATION_REMINDER: "LOCATION_REMINDER",
  DRIVER_ARRIVED_DELIVERY: "DRIVER_ARRIVED_DELIVERY",
  DELIVERY_CODE_FAILED: "DELIVERY_CODE_FAILED",
  DELIVERY_CODE_VERIFIED: "DELIVERY_CODE_VERIFIED",
  DELIVERED: "DELIVERED",
  /** §7 : distance/durée estimées au moment de la création de la mission. */
  DISTANCE_ESTIMATED: "DISTANCE_ESTIMATED",
  /** §21 : cycle de rémunération du livreur. */
  DRIVER_EARNING_PENDING: "DRIVER_EARNING_PENDING",
  DRIVER_EARNING_AVAILABLE: "DRIVER_EARNING_AVAILABLE",
  DRIVER_EARNING_PAID: "DRIVER_EARNING_PAID",
  DRIVER_EARNING_WITHHELD: "DRIVER_EARNING_WITHHELD",
  DELIVERY_FAILED: "DELIVERY_FAILED",
  RETURN_REQUIRED: "RETURN_REQUIRED",
  RETURNED_TO_SELLER: "RETURNED_TO_SELLER",
  INCIDENT_CREATED: "INCIDENT_CREATED",
  INCIDENT_RESOLVED: "INCIDENT_RESOLVED",
  DISPUTE_OPENED: "DISPUTE_OPENED",
  DISPUTE_RESOLVED: "DISPUTE_RESOLVED",
  STATUS_CHANGED: "STATUS_CHANGED",
  /** Confirmation d'expédition (§1 : « commande payée/confirmée »). */
  DELIVERY_CONFIRMED: "DELIVERY_CONFIRMED",
  /** Annulation d'une mission avant collecte. */
  DELIVERY_CANCELLED: "DELIVERY_CANCELLED",
  /** Devis demandé / validé (§3, modèle 5). */
  QUOTE_REQUESTED: "QUOTE_REQUESTED",
  QUOTE_VALIDATED: "QUOTE_VALIDATED",
  /**
   * E4 — l'expédition ne suit pas le mode payé par le client.
   *
   * Le mode de référence est celui de `order_deliveries` (ce que le client a
   * choisi et payé). Un changement reste possible côté vendeur, mais il est
   * TRACÉ ici et ANNONCÉ au client (message dans le fil + notification).
   */
  MODE_OVERRIDDEN: "MODE_OVERRIDDEN",
  /**
   * E5 — le vendeur exécute lui-même la livraison (aucun membre d'équipe).
   * Distinct d'une assignation d'équipe : l'audit doit pouvoir répondre à
   * « qui a conduit ce colis ? » sans ambiguïté.
   */
  SELLER_SELF_ASSIGNED: "SELLER_SELF_ASSIGNED",
  LOCATION_PURGED: "LOCATION_PURGED",
} as const;

export type DeliveryEventType = (typeof DELIVERY_EVENT_TYPES)[keyof typeof DELIVERY_EVENT_TYPES];

/** Acteurs possibles d'un événement (journal immuable, §27). */
export const DELIVERY_ACTOR_TYPES = {
  BUYER: "buyer",
  SELLER: "seller",
  DRIVER: "driver",
  ADMIN: "admin",
  SYSTEM: "system",
  PROVIDER: "provider",
} as const;

export type DeliveryActorType = (typeof DELIVERY_ACTOR_TYPES)[keyof typeof DELIVERY_ACTOR_TYPES];

/** Sources techniques d'un événement (d'où vient l'information). */
export const DELIVERY_EVENT_SOURCES = {
  API: "api",
  WEBHOOK: "webhook",
  CRON: "cron",
  ADMIN_CONSOLE: "admin_console",
  DATABASE_TRIGGER: "database_trigger",
} as const;

export type DeliveryEventSource =
  (typeof DELIVERY_EVENT_SOURCES)[keyof typeof DELIVERY_EVENT_SOURCES];


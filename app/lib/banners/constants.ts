/**
 * IBXpress – Régie publicitaire : constantes partagées (écrans + serveur + tests).
 *
 * Aucune valeur ici n'est un chiffre « métier » décidé en dur : les PRIX vivent
 * dans la base (`banner_settings` / `banner_placements`), pilotés par
 * l'administration. Ce fichier ne décrit que le VOCABULAIRE du système : les
 * états, les objectifs, les boutons d'action, et les valeurs de repli quand la
 * migration 82 n'est pas encore appliquée.
 */

/** Devise de référence de la régie (celle du registre). */
export const BANNER_CURRENCY = "XOF";

export interface BannerDefaults {
  basePrice24h: number;
  offeredDays: number[];
  maxDays: number;
  autoApprove: boolean;
  capacityMode: string;
  allowFutureBooking: boolean;
  sandboxEnabled: boolean;
  discount7dPercent: number;
}

/** Valeurs de repli si la table de réglages est absente (migration 82 non passée). */
export const BANNER_DEFAULTS: BannerDefaults = {
  basePrice24h: 500,
  offeredDays: [1, 2, 3, 4, 5, 7],
  maxDays: 7,
  autoApprove: true,
  capacityMode: "queue",
  allowFutureBooking: true,
  sandboxEnabled: true,
  discount7dPercent: 0,
};

/**
 * États d'une campagne. L'ordre suit le parcours réel : création → paiement →
 * validation → programmation → diffusion → fin.
 */
export const BANNER_STATUSES = [
  "draft",
  "pending_payment",
  "paid",
  "pending_review",
  "scheduled",
  "active",
  "paused",
  "expired",
  "rejected",
  "cancelled",
] as const;

export type BannerStatus = (typeof BANNER_STATUSES)[number];

export const BANNER_STATUS_LABELS: Record<string, string> = {
  draft: "Brouillon",
  pending_payment: "Paiement en attente",
  paid: "Payée",
  pending_review: "En attente de validation",
  scheduled: "Programmée",
  active: "En diffusion",
  paused: "En pause",
  expired: "Terminée",
  rejected: "Refusée",
  cancelled: "Annulée",
};

/** Classes Tailwind des pastilles de statut (jamais de couleur « au hasard »). */
export const BANNER_STATUS_STYLES: Record<string, string> = {
  draft: "bg-gray-100 text-gray-600",
  pending_payment: "bg-amber-100 text-amber-700",
  paid: "bg-sky-100 text-sky-700",
  pending_review: "bg-amber-100 text-amber-700",
  scheduled: "bg-indigo-100 text-indigo-700",
  active: "bg-green-100 text-green-700",
  paused: "bg-orange-100 text-orange-700",
  expired: "bg-gray-200 text-gray-600",
  rejected: "bg-red-100 text-red-700",
  cancelled: "bg-red-50 text-red-600",
};

/** Ce qui est promu. */
export const BANNER_OBJECTIVES = ["product", "shop", "url"] as const;
export type BannerObjective = (typeof BANNER_OBJECTIVES)[number];

export const BANNER_OBJECTIVE_LABELS: Record<string, string> = {
  product: "Un produit",
  shop: "Ma boutique",
  url: "Une adresse personnalisée",
};

/** Bouton d'action affiché sur la bannière. */
export const BANNER_CTAS = ["buy_now", "view_product", "view_shop", "discover", "learn_more"] as const;
export type BannerCta = (typeof BANNER_CTAS)[number];

export const BANNER_CTA_LABELS: Record<string, string> = {
  buy_now: "Acheter maintenant",
  view_product: "Voir le produit",
  view_shop: "Voir la boutique",
  discover: "Découvrir",
  learn_more: "En savoir plus",
};

/** Modes de rotation d'un emplacement. */
export const BANNER_ROTATION_MODES = ["round_robin", "weighted", "random"] as const;
export type BannerRotationMode = (typeof BANNER_ROTATION_MODES)[number];

export const BANNER_ROTATION_LABELS: Record<string, string> = {
  round_robin: "Rotation équitable (chacun son tour)",
  weighted: "Rotation pondérée (selon la priorité)",
  random: "Aléatoire",
};

/** Types d'événements de diffusion (source unique des statistiques). */
export const BANNER_EVENT_KINDS = ["impression", "click", "product_view", "order"] as const;

/** États pour lesquels une campagne occupe une place « en attente » (file). */
export const BANNER_QUEUED_STATUSES: readonly string[] = ["paid", "pending_review", "scheduled"];

/** États qui consomment une place de diffusion sur un emplacement. */
export const BANNER_OCCUPYING_STATUSES: readonly string[] = ["active", "paused"];

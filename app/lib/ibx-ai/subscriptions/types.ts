/**
 * IBXpress – IBX AI : plans et abonnements (types partagés serveur).
 *
 * Aucun crédit, aucun paiement, aucun appel IA ici : uniquement les DROITS
 * d'accès (quel plan, quel statut, quelles fonctionnalités prévues).
 *
 * Les noms de colonnes SQL sont en `snake_case` ; les interfaces exposées à
 * l'interface sont en `camelCase` (convention du projet pour les services).
 */

/** Fonctionnalités qu'un plan peut ouvrir (une clé absente vaut FALSE). */
export const IBX_AI_FEATURES = [
  "chat",
  "search",
  "product_draft",
  "product_publish",
  "chat_send",
  "invoices",
  "image_edit",
  "image_generate",
  "advanced_model",
] as const;

export type IbxAiFeature = (typeof IBX_AI_FEATURES)[number];

export type IbxAiEntitlements = Record<IbxAiFeature, boolean>;

/** États d'abonnement autorisés en base (contrainte CHECK de la migration 118). */
export const IBX_AI_SUBSCRIPTION_STATUSES = [
  "active",
  "past_due",
  "cancelled",
  "expired",
  "paused",
] as const;

export type IbxAiSubscriptionStatus = (typeof IBX_AI_SUBSCRIPTION_STATUSES)[number];

/** États considérés comme « vivants » (un seul par personne, index unique). */
export const IBX_AI_LIVE_STATUSES: readonly IbxAiSubscriptionStatus[] = [
  "active",
  "past_due",
  "paused",
];

export function isIbxAiSubscriptionStatus(value: unknown): value is IbxAiSubscriptionStatus {
  return (
    typeof value === "string" &&
    (IBX_AI_SUBSCRIPTION_STATUSES as readonly string[]).includes(value)
  );
}

/** Origine d'une activation : décidée par le serveur, jamais par le client. */
export const IBX_AI_SUBSCRIPTION_SOURCES = [
  "auto_free",
  "admin",
  "promotion",
  "wallet",
  "psp",
] as const;

export type IbxAiSubscriptionSource = (typeof IBX_AI_SUBSCRIPTION_SOURCES)[number];

export interface IbxAiPlan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  /** Prix mensuel en FCFA (0 = gratuit, null = non proposé). */
  priceXofMonth: number | null;
  priceXofYear: number | null;
  /** Quotas PRÉVUS pour la future phase crédits (aucun débit aujourd'hui). */
  monthlyCredits: number;
  dailyRequestLimit: number;
  graceDays: number;
  /** Durée de validité lors d'un achat (0 = sans échéance, plan gratuit). */
  durationDays: number;
  features: IbxAiEntitlements;
  displayOrder: number;
  isActive: boolean;
  isDefaultFree: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface IbxAiSubscription {
  id: string;
  userId: string;
  planId: string;
  status: IbxAiSubscriptionStatus;
  startedAt: string | null;
  currentPeriodEnd: string | null;
  nextRenewalAt: string | null;
  graceUntil: string | null;
  cancelledAt: string | null;
  endedAt: string | null;
  source: IbxAiSubscriptionSource;
  activatedBy: string | null;
  notes: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** État d'accès effectif, calculé côté serveur (jamais depuis le client). */
export interface IbxAiAccessState {
  plan: IbxAiPlan | null;
  subscription: IbxAiSubscription | null;
  /** Statut effectif (échéance et grâce prises en compte). */
  status: IbxAiSubscriptionStatus | "none";
  /** Droits réellement applicables MAINTENANT. */
  hasAccess: boolean;
  /** Vrai pendant la période de grâce (accès conservé, échéance dépassée). */
  inGrace: boolean;
  endsAt: string | null;
  isFreePlan: boolean;
  entitlements: IbxAiEntitlements;
}

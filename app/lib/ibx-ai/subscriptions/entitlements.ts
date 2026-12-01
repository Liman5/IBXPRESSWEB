/**
 * IBXpress – IBX AI : calcul des DROITS d'accès (module PUR, testable).
 *
 * Aucune dépendance à Supabase ni au réseau : ce fichier décide uniquement
 * « ce plan ouvre-t-il quoi, et à partir de quand un abonnement ne donne plus
 * accès ». Il est couvert par `tests/ibx-ai/subscriptions.test.ts`.
 */

import {
  IBX_AI_FEATURES,
  type IbxAiAccessState,
  type IbxAiEntitlements,
  type IbxAiFeature,
  type IbxAiPlan,
  type IbxAiSubscription,
  type IbxAiSubscriptionStatus,
} from "./types";

/** Aucun droit ouvert : base de départ sûre. */
export const EMPTY_ENTITLEMENTS: IbxAiEntitlements = Object.freeze(
  Object.fromEntries(IBX_AI_FEATURES.map((feature) => [feature, false])) as IbxAiEntitlements,
);

/**
 * Normalise un JSONB `features` en droits booléens.
 * Seules les clés connues sont lues ; tout le reste vaut `false` (jamais `true`
 * par accident, même si la base contenait autre chose).
 */
export function normalizeEntitlements(raw: unknown): IbxAiEntitlements {
  const source = (raw ?? {}) as Record<string, unknown>;
  const result = { ...EMPTY_ENTITLEMENTS };
  for (const feature of IBX_AI_FEATURES) {
    result[feature] = source[feature] === true;
  }
  return result;
}

/** Droits d'un plan (null → aucun droit). */
export function entitlementsForPlan(plan: IbxAiPlan | null | undefined): IbxAiEntitlements {
  if (!plan) return { ...EMPTY_ENTITLEMENTS };
  return normalizeEntitlements(plan.features);
}

/** Le plan est-il actif ET le compte a-t-il le droit demandé ? */
export function hasFeature(
  plan: IbxAiPlan | null | undefined,
  feature: IbxAiFeature,
): boolean {
  if (!plan || plan.isActive !== true) return false;
  return entitlementsForPlan(plan)[feature] === true;
}

function toTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) ? stamp : null;
}

/**
 * Statut EFFECTIF d'un abonnement à un instant donné.
 *
 * Règles (celles annoncées à l'utilisateur) :
 *   * `cancelled`, `expired`, `paused` → rendus tels quels (aucun accès) ;
 *   * sans échéance (`current_period_end` NULL, cas du plan gratuit) → `active` ;
 *   * échéance future → `active` ;
 *   * échéance dépassée mais dans la grâce du PLAN → `past_due` (accès conservé) ;
 *   * au-delà → `expired` (accès coupé, historique conservé).
 */
export function effectiveStatus(
  subscription: IbxAiSubscription | null,
  plan: IbxAiPlan | null,
  now: Date = new Date(),
): IbxAiSubscriptionStatus | "none" {
  if (!subscription) return "none";
  if (
    subscription.status === "cancelled" ||
    subscription.status === "expired" ||
    subscription.status === "paused"
  ) {
    return subscription.status;
  }

  const end = toTime(subscription.currentPeriodEnd);
  if (end === null) return "active";

  const stamp = now.getTime();
  if (stamp <= end) return "active";

  const graceDays = Math.max(0, Math.min(90, Number(plan?.graceDays ?? 0)));
  const graceLimit = end + graceDays * 24 * 60 * 60 * 1000;
  if (graceDays > 0 && stamp <= graceLimit) return "past_due";

  return "expired";
}

/** Vrai pendant la grâce (échéance passée, accès encore autorisé). */
export function isInGrace(
  subscription: IbxAiSubscription | null,
  plan: IbxAiPlan | null,
  now: Date = new Date(),
): boolean {
  return effectiveStatus(subscription, plan, now) === "past_due";
}

/**
 * État d'accès complet : plan, statut effectif, droits, échéance.
 *
 * `hasAccess` est FAUX dès que le plan est inactif, absent, ou le statut
 * `cancelled`/`expired`/`paused`. C'est la seule valeur que les futures routes
 * devront consulter pour autoriser une fonctionnalité payante.
 */
export function resolveAccess(
  plan: IbxAiPlan | null,
  subscription: IbxAiSubscription | null,
  now: Date = new Date(),
): IbxAiAccessState {
  const status = effectiveStatus(subscription, plan, now);
  const planActive = Boolean(plan && plan.isActive === true);
  const hasAccess = planActive && (status === "active" || status === "past_due");

  return {
    plan: planActive ? plan : null,
    subscription,
    status,
    hasAccess,
    inGrace: status === "past_due",
    endsAt: subscription?.currentPeriodEnd ?? null,
    isFreePlan: Boolean(plan && (plan.priceXofMonth ?? 0) === 0),
    entitlements: hasAccess ? entitlementsForPlan(plan) : { ...EMPTY_ENTITLEMENTS },
  };
}

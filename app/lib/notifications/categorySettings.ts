/**
 * IBXpress – Notifications : réglages ADMINISTRATEUR par catégorie × canal (E11).
 *
 * Module PUR (aucune base, aucun réseau) : testable et infalsifiable.
 *
 * POURQUOI : les préférences PERSONNELLES existaient (`notification_preferences`),
 * mais l'administration n'avait aucun contrôle GLOBAL par catégorie : impossible
 * de couper les e-mails marketing, ou les push de recommandations, pour tout le
 * monde, sans désactiver les événements un par un.
 *
 * RÈGLES :
 *   * `payment` et `security` sont PROTÉGÉES : la cloche et la push ne peuvent
 *     pas être coupées (on ne cache jamais un paiement ou une alerte de sécurité) ;
 *   * l'administration ne peut que RESTREINDRE : un canal coupé globalement ne
 *     peut pas être réactivé par une préférence utilisateur ;
 *   * une catégorie dont TOUS les canaux seraient coupés est refusée (sauf
 *     marketing, où c'est un choix légitime) ;
 *   * ces réglages sont distincts des préférences personnelles.
 */

import type { NotificationCategory, NotificationChannel } from "./catalog";

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  commerce: "Commandes (achats, préparation, livraison)",
  delivery: "Livraison (missions, suivi)",
  payment: "Paiements",
  communication: "Messagerie",
  followed_sellers: "Boutiques suivies",
  product_alerts: "Alertes produits (stock, prix)",
  recommendations: "Recommandations",
  promotions: "Promotions & campagnes",
  security: "Sécurité du compte",
  account_kyc: "Compte & vérification vendeur",
  system: "Système (maintenance, annonces)",
  support: "Support",
};

/** Catégories dont on ne peut pas couper la cloche ni la push. */
export const PROTECTED_CATEGORIES: readonly NotificationCategory[] = ["payment", "security"];

export interface CategoryChannelSetting {
  in_app: boolean;
  push: boolean;
  email: boolean;
}

export type CategorySettingsMap = Partial<Record<NotificationCategory, CategoryChannelSetting>>;

/**
 * Valeurs par défaut : la cloche est toujours active ; la push est active pour
 * tout ce qui est utile ; l'e-mail est réservé aux événements qui le justifient
 * (paiement, sécurité, compte) — inutile d'inonder les boîtes mail.
 */
export const CATEGORY_CHANNEL_DEFAULTS: Record<NotificationCategory, CategoryChannelSetting> = {
  commerce: { in_app: true, push: true, email: false },
  delivery: { in_app: true, push: true, email: false },
  payment: { in_app: true, push: true, email: true },
  communication: { in_app: true, push: true, email: false },
  followed_sellers: { in_app: true, push: true, email: false },
  product_alerts: { in_app: true, push: true, email: false },
  recommendations: { in_app: true, push: false, email: false },
  promotions: { in_app: true, push: true, email: false },
  security: { in_app: true, push: true, email: true },
  account_kyc: { in_app: true, push: true, email: true },
  system: { in_app: true, push: true, email: false },
  support: { in_app: true, push: true, email: false },
};

const BOOLEAN_KEYS: readonly (keyof CategoryChannelSetting)[] = ["in_app", "push", "email"];

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Une catégorie protégée garde au minimum la cloche et la push. */
export function isProtectedCategory(category: string): boolean {
  return (PROTECTED_CATEGORIES as readonly string[]).includes(category);
}

/** Réglage effectif d'une catégorie (défauts + surcharge admin normalisée). */
export function resolveCategorySetting(
  category: NotificationCategory,
  settings: CategorySettingsMap | null | undefined,
): CategoryChannelSetting {
  const base = CATEGORY_CHANNEL_DEFAULTS[category];
  const override = settings?.[category];
  const merged: CategoryChannelSetting = {
    in_app: asBool(override?.in_app, base.in_app),
    push: asBool(override?.push, base.push),
    email: asBool(override?.email, base.email),
  };

  /* Protection : ces canaux ne peuvent pas être coupés sur paiement/sécurité. */
  if (isProtectedCategory(category)) {
    merged.in_app = true;
    merged.push = true;
  }
  return merged;
}

/**
 * Applique le réglage GLOBAL de la catégorie à une liste de canaux.
 * Retourne les canaux autorisés (l'ordre d'origine est conservé).
 */
export function applyCategoryGate(
  category: NotificationCategory,
  channels: readonly NotificationChannel[],
  settings: CategorySettingsMap | null | undefined,
): NotificationChannel[] {
  const setting = resolveCategorySetting(category, settings);
  return channels.filter((channel) => {
    if (channel === "in_app") return setting.in_app;
    if (channel === "push") return setting.push;
    if (channel === "email") return setting.email;
    /* SMS : jamais activé globalement ici (aucun prestataire branché). */
    return true;
  });
}

export interface CategoryPatchResult {
  ok: boolean;
  errors: string[];
  value: CategoryChannelSetting | null;
}

/**
 * Valide une modification envoyée par l'administration.
 * `current` = réglage effectif actuel (défauts inclus).
 */
export function validateCategoryPatch(
  category: string,
  patch: Record<string, unknown>,
  current: CategoryChannelSetting,
): CategoryPatchResult {
  if (!(category in CATEGORY_CHANNEL_DEFAULTS)) {
    return { ok: false, errors: ["Catégorie inconnue."], value: null };
  }

  const next: CategoryChannelSetting = {
    in_app: asBool(patch.in_app, current.in_app),
    push: asBool(patch.push, current.push),
    email: asBool(patch.email, current.email),
  };

  const errors: string[] = [];

  if (isProtectedCategory(category)) {
    if (!next.in_app) errors.push("La cloche ne peut pas être coupée sur cette catégorie protégée.");
    if (!next.push) errors.push("La push ne peut pas être coupée sur cette catégorie protégée.");
  }

  /* Tout couper n'a de sens que pour le marketing : ailleurs, l'utilisateur
   * perdrait une information qu'il attend. */
  const allOff = BOOLEAN_KEYS.every((key) => next[key] === false);
  const marketingLike = category === "promotions" || category === "recommendations";
  if (allOff && !marketingLike) {
    errors.push(
      "Au moins un canal doit rester actif (coupez la catégorie événement par événement si nécessaire).",
    );
  }

  if (errors.length > 0) return { ok: false, errors, value: null };
  return { ok: true, errors: [], value: next };
}

/** Réglages complets (12 catégories), prêts pour l'écran d'administration. */
export function listCategorySettings(settings: CategorySettingsMap | null | undefined): Array<{
  category: NotificationCategory;
  label: string;
  protected: boolean;
  setting: CategoryChannelSetting;
}> {
  return (Object.keys(CATEGORY_CHANNEL_DEFAULTS) as NotificationCategory[]).map((category) => ({
    category,
    label: NOTIFICATION_CATEGORY_LABELS[category],
    protected: isProtectedCategory(category),
    setting: resolveCategorySetting(category, settings),
  }));
}


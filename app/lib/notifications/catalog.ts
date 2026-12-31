/**
 * IBXpress – Notifications : CATALOGUE DES ÉVÉNEMENTS (module PUR).
 *
 * Source de vérité des règles PAR DÉFAUT. Aucune dépendance à Next, Supabase ou
 * au réseau : ce fichier est donc testable et ne peut pas être contourné par
 * une route API.
 *
 * Distinction essentielle (voir docs/NOTIFICATIONS_ARCHITECTURE.md §4) :
 *   - `critical`      : NON modifiable (ni admin, ni utilisateur) — codé ici ;
 *   - `transactional` : l'admin ajuste la conservation/cloche, jamais le métier ;
 *   - `marketing`     : largement configurable, soumis aux quotas.
 */

export type NotificationCategory =
  | "commerce"
  | "delivery"
  | "payment"
  | "communication"
  | "followed_sellers"
  | "product_alerts"
  | "recommendations"
  | "promotions"
  | "security"
  | "account_kyc"
  | "system"
  | "support";

export type NotificationPriority = "critical" | "high" | "normal" | "low";

export type NotificationRuleLevel = "critical" | "transactional" | "marketing";

export type NotificationChannel = "in_app" | "push" | "email" | "sms";

export type NotificationAudience = "buyer" | "seller" | "driver" | "admin";

export interface NotificationEventSpec {
  /** Identifiant STABLE et immuable (jamais renommé, seulement ajouté). */
  key: string;
  category: NotificationCategory;
  level: NotificationRuleLevel;
  priority: NotificationPriority;
  /** Canaux par défaut (l'e-mail n'est inclus que s'il est réellement utile). */
  channels: readonly NotificationChannel[];
  /** Conservation par défaut, en jours (voir les planchers dans guards.ts). */
  retentionDays: number;
  /** Préfixe de regroupement (ex. `product-follow`) — absent = pas de regroupement. */
  groupKey?: string;
  /** true = AUCUNE image dans la notification (paiement, sécurité, chat). */
  noImage?: boolean;
  audiences: readonly NotificationAudience[];
}

/** Planchers/plafonds de conservation par niveau (appliqués par guards.ts). */
export const RETENTION_FLOOR_DAYS: Record<NotificationRuleLevel, number> = {
  critical: 365,
  transactional: 30,
  marketing: 1,
};

export const RETENTION_CEILING_DAYS = 3650;

const BUYER_SELLER = ["buyer", "seller"] as const;
const BUYER = ["buyer"] as const;
const SELLER = ["seller"] as const;
const DRIVER = ["driver"] as const;
const BOTH_AND_ADMIN = ["buyer", "seller", "admin"] as const;

/**
 * CATALOGUE. Ajouter un événement = ajouter une entrée ici (et éventuellement
 * un texte dans `render.ts`). Aucune autre modification n'est nécessaire.
 */
export const NOTIFICATION_EVENTS: readonly NotificationEventSpec[] = [
  ...["commercial.approval","commercial.credit","commercial.withdrawal"].map((key):NotificationEventSpec=>({key,category:key==="commercial.withdrawal"?"payment":"commerce",level:"transactional",priority:"normal",channels:["in_app","push"],retentionDays:90,audiences:BUYER,noImage:key==="commercial.withdrawal"})),
  ...["delivery.incident_decided", "delivery.return_created", "delivery.return_on_way", "delivery.return_completed"].map((key): NotificationEventSpec => ({
    key, category: "delivery", level: "transactional", priority: "high",
    channels: ["in_app", "push"], retentionDays: 90, noImage: true,
    audiences: ["buyer", "seller", "driver", "admin"],
  })),
  {
    key: "trust.update", category: "support", level: "transactional", priority: "high",
    channels: ["in_app"], retentionDays: 90, noImage: true,
    audiences: ["buyer", "seller", "driver", "admin"],
  },
  {
    key: "trust.mediation", category: "support", level: "transactional", priority: "high",
    channels: ["in_app", "push"], retentionDays: 90, noImage: true,
    audiences: ["buyer", "seller", "driver", "admin"],
  },
  {key:"ads.moderated",category:"commerce",level:"transactional",priority:"normal",channels:["in_app","push"],retentionDays:90,audiences:SELLER},
  /* ── Commandes ─────────────────────────────────────────────────────────── */
  {
    key: "order.created",
    category: "commerce",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: BUYER_SELLER,
  },
  {
    key: "order.accepted",
    category: "commerce",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: BUYER,
  },
  {
    key: "order.rejected",
    category: "commerce",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: BUYER,
  },
  {
    key: "order.cancelled",
    category: "commerce",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: BUYER_SELLER,
  },
  {
    key: "order.ready",
    category: "commerce",
    level: "transactional",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: BUYER,
  },
  /*
   * E10 — RETRAIT CHEZ LE VENDEUR : deux étapes qui n'existaient dans AUCUN
   * événement. `order.ready` ne convenait pas (« colis prêt à être expédié »
   * n'a aucun sens pour un retrait), et le client n'était jamais prévenu de la
   * remise effective.
   */
  {
    key: "order.ready_for_pickup",
    category: "commerce",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: BUYER,
  },
  {
    key: "order.picked_up",
    category: "commerce",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: BUYER_SELLER,
  },
  /*
   * E10 — MISSION ACCEPTÉE PAR UN LIVREUR : le vendeur n'avait aucun signal
   * entre « expédition créée » et « livrée ». Un livreur peut mettre une heure
   * à accepter : le vendeur doit le savoir pour préparer son colis.
   */
  {
    key: "delivery.mission_accepted",
    category: "delivery",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 90,
    groupKey: "delivery-mission",
    audiences: SELLER,
  },
  {
    key: "order.shipped",
    category: "commerce",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: BUYER_SELLER,
  },
  {
    key: "order.in_transit",
    category: "delivery",
    level: "transactional",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 90,
    audiences: BUYER,
  },
  {
    key: "order.delivered",
    category: "commerce",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: BUYER_SELLER,
  },
  {
    key: "order.dispute_opened",
    category: "commerce",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 365,
    audiences: BOTH_AND_ADMIN,
  },
  {
    key: "order.dispute_updated",
    category: "commerce",
    level: "transactional",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 365,
    audiences: BOTH_AND_ADMIN,
  },
] as const;

/* ── Paiements & remboursements (CRITIQUE) ────────────────────────────────── */
const CRITICAL_CHANNELS = ["in_app", "push", "email"] as const;

export const PAYMENT_EVENTS: readonly NotificationEventSpec[] = [
  {
    key: "payment.pending",
    category: "payment",
    level: "critical",
    priority: "critical",
    channels: ["in_app", "push"],
    retentionDays: 365,
    audiences: BUYER,
    noImage: true,
  },
  {
    key: "payment.completed",
    category: "payment",
    level: "critical",
    priority: "critical",
    channels: CRITICAL_CHANNELS,
    retentionDays: 365,
    audiences: BUYER_SELLER,
    noImage: true,
  },
  {
    key: "payment.failed",
    category: "payment",
    level: "critical",
    priority: "critical",
    channels: CRITICAL_CHANNELS,
    retentionDays: 365,
    audiences: BUYER,
    noImage: true,
  },
  {
    key: "payment.refunded",
    category: "payment",
    level: "critical",
    priority: "critical",
    channels: CRITICAL_CHANNELS,
    retentionDays: 365,
    audiences: BUYER,
    noImage: true,
  },
  {
    key: "payout.sent",
    category: "payment",
    level: "critical",
    priority: "critical",
    channels: ["in_app", "push"],
    retentionDays: 365,
    audiences: SELLER,
    noImage: true,
  },
] as const;

/* ── Compte, sécurité, KYC (CRITIQUE) ─────────────────────────────────────── */
export const SECURITY_EVENTS: readonly NotificationEventSpec[] = [
  {
    key: "security.new_login",
    category: "security",
    level: "critical",
    priority: "critical",
    channels: ["in_app", "push", "email"],
    retentionDays: 365,
    audiences: ["buyer", "seller", "driver", "admin"],
    noImage: true,
  },
  {
    key: "security.password_changed",
    category: "security",
    level: "critical",
    priority: "critical",
    channels: ["in_app", "push", "email"],
    retentionDays: 365,
    audiences: ["buyer", "seller", "driver", "admin"],
    noImage: true,
  },
  {
    key: "account.suspended",
    category: "security",
    level: "critical",
    priority: "critical",
    channels: ["in_app", "push", "email"],
    retentionDays: 365,
    audiences: ["buyer", "seller", "driver"],
    noImage: true,
  },
  {
    key: "account.reactivated",
    category: "security",
    level: "critical",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 365,
    audiences: ["buyer", "seller", "driver"],
    noImage: true,
  },
  {
    key: "kyc.approved",
    category: "account_kyc",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push", "email"],
    retentionDays: 365,
    audiences: ["buyer", "seller", "driver"],
    noImage: true,
  },
  {
    key: "kyc.rejected",
    category: "account_kyc",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push", "email"],
    retentionDays: 365,
    audiences: ["buyer", "seller", "driver"],
    noImage: true,
  },
] as const;

/* ── Livraison (identifiants internes existants) ──────────────────────────── */
const DELIVERY_EVENTS: readonly NotificationEventSpec[] = (
  [
    ["driver_found", "Livraison : livreur trouvé", "high"],
    ["package_picked_up", "Livraison : colis retiré", "normal"],
    ["driver_nearby", "Livraison : livreur à proximité", "high"],
    ["delivered", "Livraison : colis livré", "high"],
    ["return_notice", "Livraison : retour", "high"],
    ["incident_notice", "Livraison : incident", "high"],
    ["run","Nouvelle tournée","high"],
    ["urgent","Proposition urgente","high"],
    ["partnership","Invitation professionnelle","normal"],
    ["direct_offer","Livraison : proposition directe","high"],
    ["pickup_approach","Livraison : approche du vendeur","high"],
    ["seller_handoff","Livreur arrivé chez le vendeur","high"],
    ["buyer_handoff","Livreur arrivé chez le client","high"],
    ["pickup_ready","Livraison : collecte sur place","high"],
    ["new_mission", "Livraison : nouvelle mission", "high"],
    ["location_required", "Livraison : localisation requise", "high"],
    ["earning_available", "Livraison : rémunération disponible", "normal"],
  ] as const
).map(([suffix, _label, priority]) => ({
  key: `delivery.${suffix}`,
  category: "delivery" as const,
  level: "transactional" as const,
  priority: priority as NotificationPriority,
  channels: ["in_app", "push"] as const,
  retentionDays: 90,
  audiences: ["buyer", "seller", "driver"] as const,
}));

/* ── Communication ────────────────────────────────────────────────────────── */
export const COMMUNICATION_EVENTS: readonly NotificationEventSpec[] = [
  {
    key: "chat.message_received",
    category: "communication",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 30,
    groupKey: "chat",
    audiences: ["buyer", "seller", "driver"],
    noImage: true,
  },
  {
    key: "chat.order_message",
    category: "communication",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 90,
    groupKey: "chat",
    audiences: BUYER_SELLER,
    noImage: true,
  },
  {
    key: "support.reply",
    category: "support",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: ["buyer", "seller", "driver"],
    noImage: true,
  },
  {
    key: "ticket.created",
    category: "support",
    level: "transactional",
    priority: "normal",
    channels: ["in_app"],
    retentionDays: 180,
    audiences: BOTH_AND_ADMIN,
  },
  {
    key: "ticket.updated",
    category: "support",
    level: "transactional",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: BOTH_AND_ADMIN,
  },
] as const;


/* ── Vendeurs suivis, produit, découverte (marketing ciblé) ───────────────── */
export const DISCOVERY_EVENTS: readonly NotificationEventSpec[] = [
  {
    key: "product.new_from_followed_seller",
    category: "followed_sellers",
    level: "marketing",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 7,
    groupKey: "product-follow",
    audiences: BUYER,
  },
  {
    key: "product.back_in_stock",
    category: "product_alerts",
    level: "marketing",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 7,
    groupKey: "product-alert",
    audiences: BUYER,
  },
  {
    key: "product.price_dropped",
    category: "product_alerts",
    level: "marketing",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 7,
    groupKey: "product-alert",
    audiences: BUYER,
  },
  {
    key: "seller.new_follower",
    category: "followed_sellers",
    level: "marketing",
    priority: "low",
    channels: ["in_app"],
    retentionDays: 30,
    audiences: SELLER,
    noImage: true,
  },
  {
    key: "live.started",
    category: "followed_sellers",
    level: "marketing",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 2,
    groupKey: "live",
    audiences: BUYER,
  },
  {
    key: "recommendation.digest",
    category: "recommendations",
    level: "marketing",
    priority: "low",
    channels: ["in_app", "push"],
    retentionDays: 7,
    groupKey: "digest",
    audiences: BUYER,
  },
  {
    key: "promo.started",
    category: "promotions",
    level: "marketing",
    priority: "low",
    channels: ["in_app", "push"],
    retentionDays: 7,
    groupKey: "promo",
    audiences: BUYER,
  },
  {
    key: "campaign.offer",
    category: "promotions",
    level: "marketing",
    priority: "low",
    channels: ["in_app", "push"],
    retentionDays: 7,
    groupKey: "promo",
    audiences: BUYER,
  },
  {
    key: "system.maintenance",
    category: "system",
    level: "marketing",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 30,
    audiences: ["buyer", "seller", "driver", "admin"],
    noImage: true,
  },
  {
    key: "system.announcement",
    category: "system",
    level: "marketing",
    priority: "low",
    channels: ["in_app", "push"],
    retentionDays: 7,
    groupKey: "announcement",
    audiences: ["buyer", "seller", "driver", "admin"],
  },
] as const;

/* ─────────────────────────────────────────────────────────────────────────────
 * IBX AI — assistante : achat de forfait, crédits, quota, expiration.
 * Aucune donnée sensible (jamais de montant, jamais de contenu de conversation).
 * ───────────────────────────────────────────────────────────────────────────── */
export const IBX_AI_EVENTS: readonly NotificationEventSpec[] = [
  {
    key: "ibxai.purchase",
    category: "payment",
    level: "transactional",
    priority: "high",
    channels: ["in_app", "push"],
    retentionDays: 180,
    audiences: ["buyer", "seller", "driver", "admin"],
    noImage: true,
  },
  {
    key: "ibxai.credits_exhausted",
    category: "system",
    level: "transactional",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 60,
    groupKey: "ibxai-usage",
    audiences: ["buyer", "seller", "driver", "admin"],
    noImage: true,
  },
  {
    key: "ibxai.quota_reached",
    category: "system",
    level: "transactional",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 60,
    groupKey: "ibxai-usage",
    audiences: ["buyer", "seller", "driver", "admin"],
    noImage: true,
  },
  {
    key: "ibxai.expiring",
    category: "system",
    level: "transactional",
    priority: "normal",
    channels: ["in_app", "push"],
    retentionDays: 60,
    groupKey: "ibxai-usage",
    audiences: ["buyer", "seller", "driver", "admin"],
    noImage: true,
  },
];

/** Catalogue COMPLET (commandes + paiement + sécurité + livraison + IA + découverte). */
export const ALL_NOTIFICATION_EVENTS: readonly NotificationEventSpec[] = [
  ...NOTIFICATION_EVENTS,
  ...PAYMENT_EVENTS,
  ...SECURITY_EVENTS,
  ...DELIVERY_EVENTS,
  ...COMMUNICATION_EVENTS,
  ...IBX_AI_EVENTS,
  ...DISCOVERY_EVENTS,
] as const;

const BY_KEY = new Map<string, NotificationEventSpec>(
  ALL_NOTIFICATION_EVENTS.map((event) => [event.key, event]),
);

/** Événement par clé (immuable), ou `null` si la clé est inconnue. */
export function findNotificationEvent(key: string): NotificationEventSpec | null {
  return BY_KEY.get(key) ?? null;
}

/** Toutes les clés connues (utile aux tests et à l'administration). */
export function listNotificationEventKeys(): string[] {
  return [...BY_KEY.keys()];
}

/** Un niveau de règle est-il protégé (non modifiable par l'administration) ? */
export function isCriticalLevel(level: NotificationRuleLevel): boolean {
  return level === "critical";
}

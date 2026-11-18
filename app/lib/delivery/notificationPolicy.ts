/**
 * IBXpress – Livraison : politique de notification (§35, §34).
 *
 * Module PUR : il transforme un ÉVÉNEMENT du journal immuable en notifications
 * concrètes (destinataire, canal, texte). Aucune dépendance à Next, Supabase ou
 * au réseau : tout est testable.
 *
 * RÈGLES :
 *  - la source est `delivery_events` : on ne duplique jamais la logique métier ;
 *  - l'acheteur, le vendeur et le livreur reçoivent chacun ce qui le concerne ;
 *  - aucun canal n'est « envoyé » s'il n'est pas configuré (voir ./channels) ;
 *  - une préférence désactivée produit un statut `skipped`, jamais un envoi.
 */

export const NOTIFICATION_CHANNELS = {
  IN_APP: "in_app",
  EMAIL: "email",
  SMS: "sms",
  PUSH: "push",
} as const;

export type NotificationChannel =
  (typeof NOTIFICATION_CHANNELS)[keyof typeof NOTIFICATION_CHANNELS];

export const NOTIFICATION_CHANNEL_LABELS: Record<NotificationChannel, string> = {
  in_app: "Application (cloche)",
  email: "E-mail",
  sms: "SMS",
  push: "Notification push",
};

export const NOTIFICATION_CHANNEL_VALUES: readonly NotificationChannel[] = [
  NOTIFICATION_CHANNELS.IN_APP,
  NOTIFICATION_CHANNELS.EMAIL,
  NOTIFICATION_CHANNELS.SMS,
  NOTIFICATION_CHANNELS.PUSH,
];

export const NOTIFICATION_STATUS = {
  PENDING: "pending",
  SENT: "sent",
  FAILED: "failed",
  SKIPPED: "skipped",
} as const;

export type NotificationStatus =
  (typeof NOTIFICATION_STATUS)[keyof typeof NOTIFICATION_STATUS];

export const NOTIFICATION_STATUS_LABELS: Record<NotificationStatus, string> = {
  pending: "À envoyer",
  sent: "Envoyée",
  failed: "Échec",
  skipped: "Non envoyée",
};

/** Public visé par une notification (§35). */
export const NOTIFICATION_AUDIENCES = {
  BUYER: "buyer",
  SELLER: "seller",
  DRIVER: "driver",
  ADMIN: "admin",
} as const;

export type NotificationAudience =
  (typeof NOTIFICATION_AUDIENCES)[keyof typeof NOTIFICATION_AUDIENCES];

/** Types de notification (§35). */
export const NOTIFICATION_TYPES = {
  ORDER_CONFIRMED: "order_confirmed",
  DRIVER_FOUND: "driver_found",
  PACKAGE_PICKED_UP: "package_picked_up",
  DRIVER_NEARBY: "driver_nearby",
  DELIVERED: "delivered",
  RETURN_NOTICE: "return_notice",
  INCIDENT_NOTICE: "incident_notice",
  NEW_ORDER: "new_order",
  DRIVER_ASSIGNED: "driver_assigned",
  DRIVER_ARRIVED: "driver_arrived",
  NEW_MISSION: "new_mission",
  MISSION_ACCEPTED: "mission_accepted",
  LOCATION_REQUIRED: "location_required",
  NEW_INSTRUCTION: "new_instruction",
  EARNING_AVAILABLE: "earning_available",
  EARNING_PENDING: "earning_pending",
} as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[keyof typeof NOTIFICATION_TYPES];

export interface NotificationJob {
  audience: NotificationAudience;
  notificationType: NotificationType;
  title: string;
  body: string;
  /** Canaux ciblés dans l'ordre de préférence. */
  channels: readonly NotificationChannel[];
  /** Priorité d'affichage (les notifications critiques d'abord). */
  priority: "high" | "normal";
  /** Type d'événement source (traçabilité + idempotence). */
  sourceEvent: string;
}

/** Canaux par défaut : l'application est toujours incluse. */
export function defaultChannels(hasEmail: boolean, hasPhone: boolean): NotificationChannel[] {
  const channels: NotificationChannel[] = [NOTIFICATION_CHANNELS.IN_APP];
  if (hasEmail) channels.push(NOTIFICATION_CHANNELS.EMAIL);
  if (hasPhone) channels.push(NOTIFICATION_CHANNELS.SMS);
  return channels;
}

/** Événements qui ne doivent JAMAIS générer de notification (bruit technique). */
export const SILENT_EVENT_TYPES: readonly string[] = [
  "LOCATION_UPDATED",
  "STATUS_CHANGED",
  "DISTANCE_ESTIMATED",
  "DRIVER_EN_ROUTE",
  "PICKUP_CONFIRMED",
];

export function isSilentEvent(eventType: string): boolean {
  return SILENT_EVENT_TYPES.includes(eventType);
}

export function isNotificationChannel(value: unknown): value is NotificationChannel {
  return (
    typeof value === "string" &&
    (NOTIFICATION_CHANNEL_VALUES as readonly string[]).includes(value)
  );
}

/** Clé stable d'une notification : audience + type + canal. */
export function notificationKey(job: {
  audience: NotificationAudience;
  notificationType: string;
  channel: string;
}): string {
  return `${job.audience}:${job.notificationType}:${job.channel}`;
}

/* ────────────── Événement du journal → notifications (§35) ──────────────── */

export interface BuildJobsInput {
  eventType: string;
  metadata?: Record<string, unknown>;
  hasEmail?: boolean;
  hasPhone?: boolean;
}

function job(
  audience: NotificationAudience,
  notificationType: NotificationType,
  title: string,
  body: string,
  channels: readonly NotificationChannel[],
  priority: "high" | "normal",
  sourceEvent: string,
): NotificationJob {
  return { audience, notificationType, title, body, channels, priority, sourceEvent };
}

/**
 * Traduit un événement du journal en notifications concrètes.
 * Un tableau vide signifie « rien à notifier » — ce n'est PAS une erreur.
 */
export function buildNotificationJobs(input: BuildJobsInput): NotificationJob[] {
  const eventType = input.eventType ?? "";
  const channels = defaultChannels(input.hasEmail !== false, input.hasPhone === true);

  if (isSilentEvent(eventType)) return [];

  switch (eventType) {
    case "DELIVERY_CONFIRMED":
      return [
        job(
          "buyer",
          NOTIFICATION_TYPES.ORDER_CONFIRMED,
          "Commande confirmée",
          "Votre commande est confirmée : nous recherchons un livreur.",
          channels,
          "normal",
          eventType,
        ),
        job(
          "seller",
          NOTIFICATION_TYPES.NEW_ORDER,
          "Nouvelle commande à expédier",
          "Une commande confirmée attend la préparation de son expédition.",
          channels,
          "high",
          eventType,
        ),
      ];

    case "DRIVER_ASSIGNED":
      return [
        job(
          "buyer",
          NOTIFICATION_TYPES.DRIVER_FOUND,
          "Un livreur a été trouvé",
          "Un livreur IBXpress prend en charge votre colis.",
          channels,
          "normal",
          eventType,
        ),
        job(
          "seller",
          NOTIFICATION_TYPES.DRIVER_ASSIGNED,
          "Livreur assigné",
          "Un livreur a été assigné à votre expédition.",
          channels,
          "normal",
          eventType,
        ),
      ];

    case "DRIVER_ACCEPTED":
      return [
        job(
          "buyer",
          NOTIFICATION_TYPES.DRIVER_FOUND,
          "Mission acceptée par le livreur",
          "Le livreur se dirige vers le point de collecte.",
          channels,
          "normal",
          eventType,
        ),
      ];

    case "PACKAGE_PICKED_UP":
      return [
        job(
          "buyer",
          NOTIFICATION_TYPES.PACKAGE_PICKED_UP,
          "Colis récupéré",
          "Votre colis a été récupéré et prend la route.",
          channels,
          "normal",
          eventType,
        ),
        job(
          "seller",
          NOTIFICATION_TYPES.PACKAGE_PICKED_UP,
          "Colis récupéré",
          "Le livreur a récupéré le colis.",
          channels,
          "normal",
          eventType,
        ),
      ];

    case "DRIVER_ARRIVED_DELIVERY":
      return [
        job(
          "buyer",
          NOTIFICATION_TYPES.DRIVER_NEARBY,
          "Le livreur est arrivé",
          "Votre livreur est arrivé : présentez votre code de livraison.",
          channels,
          "high",
          eventType,
        ),
        job(
          "seller",
          NOTIFICATION_TYPES.DRIVER_ARRIVED,
          "Livreur arrivé chez le client",
          "Le livreur est arrivé au point de livraison.",
          channels,
          "normal",
          eventType,
        ),
      ];

    case "DELIVERED":
      return [
        job(
          "buyer",
          NOTIFICATION_TYPES.DELIVERED,
          "Colis livré",
          "Votre commande a été livrée. Merci d'avoir utilisé IBXpress.",
          channels,
          "high",
          eventType,
        ),
        job(
          "seller",
          NOTIFICATION_TYPES.DELIVERED,
          "Colis livré — mission terminée",
          "La livraison de cette expédition est confirmée. Elle est conservée dans votre historique.",
          channels,
          "high",
          eventType,
        ),
        /* Le livreur doit savoir que sa course est terminée et payée. */
        job(
          "driver",
          NOTIFICATION_TYPES.DELIVERED,
          "Mission effectuée avec succès",
          "Colis livré au client. Votre rémunération est déposée dans votre portefeuille : vous pouvez accepter d'autres missions.",
          channels,
          "high",
          eventType,
        ),
      ];

    case "DRIVER_EARNING_AVAILABLE":
      return [
        job(
          "driver",
          NOTIFICATION_TYPES.EARNING_AVAILABLE,
          "Rémunération disponible",
          "Une rémunération est disponible : le versement dépend du prestataire de paiement IBXpress.",
          channels,
          "normal",
          eventType,
        ),
      ];

    case "DRIVER_EARNING_PENDING":
      return [
        job(
          "driver",
          NOTIFICATION_TYPES.EARNING_PENDING,
          "Rémunération enregistrée",
          "Livraison confirmée : votre rémunération est enregistrée et deviendra disponible après le délai de sécurité.",
          channels,
          "normal",
          eventType,
        ),
      ];

    case "RETURN_REQUIRED":
      return [
        job(
          "seller",
          NOTIFICATION_TYPES.RETURN_NOTICE,
          "Retour demandé",
          "Un retour est enregistré pour cette expédition : suivez son traitement dans votre espace.",
          channels,
          "high",
          eventType,
        ),
        job(
          "buyer",
          NOTIFICATION_TYPES.RETURN_NOTICE,
          "Retour en cours",
          "Un retour a été enregistré pour votre commande.",
          channels,
          "normal",
          eventType,
        ),
      ];

    case "RETURNED_TO_SELLER":
      return [
        job(
          "seller",
          NOTIFICATION_TYPES.RETURN_NOTICE,
          "Colis retourné",
          "Le colis vous a été retourné.",
          channels,
          "high",
          eventType,
        ),
      ];

    case "INCIDENT_CREATED":
      return [
        job(
          "buyer",
          NOTIFICATION_TYPES.INCIDENT_NOTICE,
          "Incident déclaré",
          "Un incident a été déclaré sur cette livraison. Le support IBXpress l'examine.",
          channels,
          "high",
          eventType,
        ),
        job(
          "seller",
          NOTIFICATION_TYPES.INCIDENT_NOTICE,
          "Incident déclaré",
          "Un incident a été déclaré sur une de vos expéditions.",
          channels,
          "high",
          eventType,
        ),
        job(
          "driver",
          NOTIFICATION_TYPES.INCIDENT_NOTICE,
          "Incident déclaré",
          "Un incident a été déclaré sur cette mission.",
          channels,
          "high",
          eventType,
        ),
      ];

    case "INCIDENT_RESOLVED":
      return [
        job(
          "buyer",
          NOTIFICATION_TYPES.INCIDENT_NOTICE,
          "Incident traité",
          "Le support IBXpress a enregistré une décision sur l'incident déclaré.",
          channels,
          "normal",
          eventType,
        ),
        job(
          "seller",
          NOTIFICATION_TYPES.INCIDENT_NOTICE,
          "Incident traité",
          "Le support IBXpress a enregistré une décision sur l'incident déclaré.",
          channels,
          "normal",
          eventType,
        ),
      ];

    case "MISSION_ASSIGNED_TO_DRIVER":
      return [
        job(
          "driver",
          NOTIFICATION_TYPES.NEW_MISSION,
          "Nouvelle mission",
          "Une mission vous est proposée : consultez vos missions disponibles.",
          channels,
          "high",
          eventType,
        ),
      ];

    case "LOCATION_UNAVAILABLE":
      return [
        job(
          "driver",
          NOTIFICATION_TYPES.LOCATION_REQUIRED,
          "Localisation requise",
          "La localisation est requise pour cette mission. Rétablissez-la pour continuer à recevoir des missions.",
          channels,
          "high",
          eventType,
        ),
      ];

    default:
      return [];
  }
}

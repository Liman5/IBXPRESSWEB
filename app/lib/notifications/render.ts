/**
 * IBXpress – Notifications : RENDU DES TEXTES (module PUR).
 *
 * Table de modèles plutôt qu'un `switch` géant : ajouter un événement = ajouter
 * une ligne. Règles de sécurité appliquées ICI :
 *   - jamais le contenu d'un message de chat ;
 *   - jamais de montant ni de données bancaires pour un paiement ;
 *   - jamais d'image pour paiement / sécurité / chat (`noImage` du catalogue) ;
 *   - uniquement des URL https et des liens internes (aucune URL présignée).
 */

import { findNotificationEvent } from "./catalog";

/** Image de secours si le visuel produit n'est plus disponible. */
export const FALLBACK_IMAGE_URL = "https://ibxpressweb.vercel.app/icons/ibxpress-192.png";

export interface NotificationContent {
  title: string;
  body: string;
  deepLink: string | null;
  imageUrl: string | null;
  /** true = texte générique (événement sans modèle dédié). */
  generic: boolean;
}

interface Template {
  title: string;
  body: string;
  /** Autorise l'image produit (les autres événements n'en ont jamais). */
  image?: boolean;
}

/**
 * Modèles de texte. `{{productName}}`, `{{sellerName}}`, `{{count}}` sont
 * remplacés par les paramètres de l'événement.
 */
export const NOTIFICATION_TEMPLATES: Record<string, Template> = {
  "delivery.incident_decided": {
    title: "Décision sur votre signalement",
    body: "L’assistance a traité votre signalement. Ouvrez le suivi de la livraison.",
  },
  "delivery.return_created": {
    title: "Retour enregistré",
    body: "Un retour a été enregistré. Consultez le suivi pour connaître la prochaine étape.",
  },
  "delivery.return_on_way": {
    title: "Le colis revient vers vous",
    body: "Le livreur a lancé le retour. Confirmez sa réception seulement quand vous avez le colis en main.",
  },
  "delivery.return_completed": {
    title: "Retour enregistré comme terminé",
    body: "Le colis a été marqué comme retourné au vendeur. Consultez le suivi pour la suite.",
  },
  /* Commandes */
  "order.created": {
    title: "Nouvelle commande reçue",
    body: "Un client a acheté vos produits : préparez la livraison.",
  },
  "order.accepted": { image:true,title: "Commande acceptée", body: "Le vendeur a accepté votre commande et la prépare." },
  "order.rejected": { title: "Commande refusée", body: "Le vendeur n'a pas pu accepter votre commande." },
  "order.cancelled": { title: "Commande annulée", body: "La commande a été annulée." },
  "order.ready": { image:true,title: "Colis prêt", body: "Votre commande est prête à être livrée." },
  "order.shipped": {
    title: "Commande en livraison",
    body: "Votre commande est en cours de livraison. Suivez-la dans l'application.",
    image: true,
  },
  "order.in_transit": { image:true,title: "Commande en route", body: "Votre colis est en cours de livraison." },
  "order.delivered": { title: "Commande livrée", body: "Votre commande a été livrée. Merci de votre confiance.", image: true },
  "order.dispute_opened": { title: "Litige enregistré", body: "Un litige a été ouvert. Le support IBXpress l'examine." },
  "order.dispute_updated": { title: "Litige mis à jour", body: "Le litige de cette commande a été mis à jour." },
  "trust.update": { title: "Suivi de votre dossier", body: "Ouvrez votre espace sécurisé pour consulter les détails." },
  "trust.mediation": { title: "Médiation IBXpress", body: "Une nouvelle activité vous concerne dans un dossier de médiation." },
  /* E10 — retrait chez le vendeur + mission acceptée */
  "order.ready_for_pickup": {
    title: "Commande prête à retirer",
    body: "Votre commande vous attend chez le vendeur : présentez-vous avec le code de retrait.",
  },
  "order.picked_up": {
    title: "Commande récupérée",
    body: "La remise a été confirmée. Merci de votre confiance.",
  },
  "delivery.mission_accepted": {
    title: "Un livreur a accepté la mission",
    body: "Votre colis peut être préparé : le livreur vient le récupérer.",
  },
  "delivery.run":{title:"Nouvelle tournée",body:"Plusieurs colis au même départ. Consultez les étapes et la rémunération."},
  "delivery.urgent":{title:"Proposition urgente",body:"Un partenaire sollicite une livraison. Vous pouvez accepter ou refuser."},
  "delivery.partnership": {title:"Invitation professionnelle",body:"Un vendeur souhaite collaborer avec vous. Retrouvez sa demande dans Mes partenaires."},
  "delivery.direct_offer": {title:"Proposition directe",body:"Un vendeur vous propose une livraison. Consultez le trajet avant de répondre."},
  "delivery.driver_nearby": {title:"Votre livreur approche",body:"Préparez-vous à recevoir votre colis."},
  "delivery.pickup_approach": {title:"Votre livreur approche",body:"Préparez le colis pour la collecte."},
  "delivery.seller_handoff": {title:"Le livreur est arrivé",body:"Après avoir remis le colis, générez votre code de collecte."},
  "delivery.buyer_handoff": {title:"Le livreur est arrivé",body:"Après avoir reçu le colis, générez votre code de livraison."},
  "delivery.pickup_ready": {title:"Point de collecte à proximité",body:"Confirmez votre arrivée chez le vendeur pour recevoir le code du vendeur."},
  "delivery.new_mission": {
    title: "Nouvelle livraison disponible",
    body: "Une mission attend un livreur. Ouvrez vos missions pour la voir et l'accepter.",
  },
  "delivery.location_required": {
    title: "Activez votre localisation",
    body: "Votre localisation est désactivée : la course ne peut pas être suivie. Réactivez-la pour continuer et pouvoir accepter d'autres missions.",
  },

  /* Paiement : statut uniquement */
  "payment.pending": { title: "Paiement en attente", body: "Votre paiement est en cours de vérification." },
  "payment.completed": { title: "Paiement confirmé", body: "Votre paiement a été confirmé." },
  "payment.failed": { title: "Paiement refusé", body: "Le paiement n'a pas abouti. Aucune somme n'a été débitée." },
  "payment.refunded": { title: "Remboursement effectué", body: "Le remboursement de cette commande a été effectué." },
  /* IBX AI — achat, crédits, quota, expiration (aucun montant dans le texte) */
  "ibxai.purchase": {
    title: "Forfait IBX AI activé",
    body: "Votre nouveau forfait IBX AI est actif et vos crédits sont disponibles. Bonne continuation sur IBXpress.",
  },
  "ibxai.credits_exhausted": {
    title: "Crédits IBX AI épuisés",
    body: "Vos crédits IBX AI sont épuisés. Ils seront renouvelés à votre prochaine échéance, ou vous pouvez choisir un forfait pour continuer dès maintenant.",
  },
  "ibxai.quota_reached": {
    title: "Limite quotidienne IBX AI atteinte",
    body: "Vous avez atteint votre limite quotidienne de demandes IBX AI. Le compteur repart automatiquement à zéro ; votre solde total reste intact.",
  },
  "ibxai.expiring": {
    title: "Forfait IBX AI bientôt terminé",
    body: "Votre forfait IBX AI arrive à échéance. Renouvelez-le pour continuer à utiliser l'assistant IBX AI.",
  },
  "payout.sent": { title: "Rémunération envoyée", body: "Votre rémunération a été envoyée." },

  /* Sécurité / KYC */
  "security.new_login": { title: "Nouvelle connexion", body: "Une connexion a été détectée sur votre compte. Si ce n'est pas vous, changez votre mot de passe." },
  "security.password_changed": { title: "Mot de passe modifié", body: "Le mot de passe de votre compte vient d'être modifié." },
  "account.suspended": { title: "Compte suspendu", body: "Votre compte a été suspendu. Consultez votre espace pour les démarches." },
  "account.reactivated": { title: "Compte réactivé", body: "Votre compte est de nouveau actif." },
  "kyc.approved": { title: "🎉 Félicitations !", body: "{{shopApprovedOrDefault}}" },
  "kyc.rejected": { title: "Vérification refusée", body: "Votre vérification n'a pas été acceptée. Vous pouvez soumettre de nouveaux documents." },

  /* Chat : JAMAIS le contenu du message */
  "chat.message_received": { title: "{{sellerNameOrDefault}}", body: "{{previewOrDefault}}" },
  "chat.order_message": { title: "{{sellerNameOrDefault}}", body: "{{previewOrDefault}}" },
  "support.reply": { title: "Réponse du support", body: "Le support IBXpress a répondu à votre demande." },
  "ticket.created": { title: "Demande enregistrée", body: "Votre demande a été enregistrée." },
  "ticket.updated": { title: "Demande mise à jour", body: "Le suivi de votre demande a été mis à jour." },

  /* Découverte / marketing */
  "product.new_from_followed_seller": {
    title: "Nouveau produit",
    body: "{{productOrSeller}}",
    image: true,
  },
  "product.back_in_stock": { title: "De retour en stock", body: "{{productName}} est de nouveau disponible.", image: true },
  "product.price_dropped": { title: "Baisse de prix", body: "{{productName}} a baissé de prix.", image: true },
  "seller.new_follower": { title: "Nouvel abonné", body: "Un client s'est abonné à votre boutique." },
  "live.started": { title: "Live en cours", body: "{{sellerNameOrDefault}} est en direct.", image: true },
  "promo.started": { title: "Promotion en cours", body: "Une promotion est disponible sur IBXpress.", image: true },
  "ads.moderated": {title:"Décision IBXpress Ads",body:"{{decision}}"},
  "campaign.offer": { title: "Offre du jour", body: "Une offre vous est réservée sur IBXpress.", image: true },
  "recommendation.digest": { title: "Sélection du jour", body: "Des produits choisis pour vous sont disponibles.", image: true },
  "commercial.approval":{title:"IBX Affiliation",body:"Inscription approuvée.",image:true},
  "commercial.credit":{title:"IBX Affiliation",body:"Commission créditée.",image:true},
  "commercial.withdrawal":{title:"Suivi du retrait",body:"Votre demande a évolué."},
  "system.maintenance": { title: "Maintenance planifiée", body: "Une maintenance est planifiée. Le service reste disponible." },
  "system.announcement": { title: "Annonce IBXpress", body: "Une nouvelle annonce est disponible." },
};

/* ─────────────────────────── Rendu ───────────────────────────────────────── */

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function httpsOrNull(value: unknown): string | null {
  const url = text(value);
  return /^https:\/\/[^\s]+$/i.test(url) ? url : null;
}

/** Lien profond interne autorisé (`/orders/<uuid>`, `/messages/<id>`…). */
export function safeDeepLink(value: unknown): string | null {
  const link = text(value);
  if (link.startsWith("//") || link.length === 0 || link.length > 300) return null;
  return /^\/[a-zA-Z0-9\-/_?=&.%[\]]*$/.test(link) ? link : null;
}

/** Longueur maximale de l'aperçu d'un message dans une notification. */
export const PREVIEW_MAX_CHARS = 140;

/**
 * Aperçu SÛR d'un message : une seule ligne, espaces compactés, longueur bornée.
 * On n'envoie JAMAIS le message entier (poids FCM + lisibilité + confidentialité
 * à l'écran verrouillé) et jamais de HTML.
 */
export function safePreview(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  const flat = raw.replace(/\s+/g, " ").trim();
  if (flat.length === 0) return "";
  return flat.length > PREVIEW_MAX_CHARS ? `${flat.slice(0, PREVIEW_MAX_CHARS - 1)}…` : flat;
}

/** Remplacement simple des jetons `{{…}}` (aucune évaluation, aucun HTML). */
function interpolate(template: string, params: Record<string, unknown>): string {
  const productName = text(params.productName).slice(0, 80);
  const sellerName = text(params.sellerName).slice(0, 60);
  const shopName = text(params.shopName).slice(0, 60);
  const preview = safePreview(params.preview);

  return template
    .replace(/\{\{productName\}\}/g, productName || "Ce produit")
    .replace(/\{\{sellerNameOrDefault\}\}/g, sellerName ? `Message de ${sellerName}` : "Nouveau message")
    .replace(/\{\{previewOrDefault\}\}/g, preview || "Vous avez reçu un nouveau message.")
    .replace(
      /\{\{productOrSeller\}\}/g,
      productName
        ? `${productName} vient d'être publié${sellerName ? ` par ${sellerName}` : ""}.`
        : "Un de vos vendeurs suivis a publié un nouveau produit.",
    )
    .replace(
      /\{\{shopApprovedOrDefault\}\}/g,
      shopName
        ? `Votre boutique « ${shopName} » est approuvée : vous pouvez vendre dès maintenant. Bienvenue sur IBXpress !`
        : "Votre vérification est acceptée : vous pouvez commencer dès maintenant. Bienvenue sur IBXpress !",
    )
    .slice(0, 300);
}

/**
 * Construit le contenu d'une notification.
 * @param params données métier (`productName`, `sellerName`, `imageUrl`, `deepLink`…)
 */
export function renderNotification(
  eventKey: string,
  params: Record<string, unknown> = {},
): NotificationContent {
  const spec = findNotificationEvent(eventKey);
  const template = NOTIFICATION_TEMPLATES[eventKey];
  const deepLink = safeDeepLink(params.deepLink);

  /* Une image n'est possible que si le catalogue l'autorise ET le modèle aussi. */
  const imageAllowed = spec?.noImage !== true && template?.image === true;
  const imageUrl = imageAllowed ? httpsOrNull(params.imageUrl) : null;

  if (!template) {
    return {
      title: "Notification IBXpress",
      body: "Vous avez une nouvelle notification.",
      deepLink,
      imageUrl: null,
      generic: true,
    };
  }

  return {
    title: interpolate(template.title, params).slice(0, 120),
    body: interpolate(template.body, params),
    deepLink,
    imageUrl,
    generic: false,
  };
}

/** Image réellement utilisée (avec repli si l'URL produit est invalide). */
export function imageWithFallback(imageUrl: string | null): string | null {
  if (!imageUrl) return null;
  return /^https:\/\/[^\s]+$/i.test(imageUrl) ? imageUrl : FALLBACK_IMAGE_URL;
}

/**
 * IBXpress – Livraison : configuration centralisée.
 *
 * REGLE (§9) : "Ne pas coder les montants directement dans plusieurs fichiers".
 * Tous les seuils/montants qui ne sont pas propres à un vendeur vivent ici ou
 * en base (tables driver_levels, delivery_rates). Ce fichier ne contient AUCUN
 * tarif de livraison : uniquement des règles de fonctionnement.
 *
 * Les pays réellement desservis sont en base (public.delivery_countries) :
 * ce fichier ne fournit qu'une valeur de repli, jamais une autorisation.
 */

export const DELIVERY_CONFIG = {
  /** Pays par défaut d'IBXpress (Togo en premier). */
  defaultCountryCode: "TG",
  defaultCurrency: "XOF",

  /** Devises sans décimales : les montants sont arrondis à l'entier. */
  zeroDecimalCurrencies: ["XOF", "XAF", "GNF"],

  /** Pays prévus dans l'architecture. L'activation réelle se fait en base. */
  plannedCountries: ["TG", "BJ", "GH", "CI", "SN"],

  /**
   * Remplacé par la colonne delivery_countries.is_active.
   * Sert uniquement si la base n'est pas encore migrée (mode dégradé).
   */
  fallbackActiveCountries: ["TG"],

  /** Part IBXpress prélevée sur les frais de livraison (en %). */
  platformDeliveryFeePercent: 10,

  pricing: {
    /** Modèle "distance" : si la distance n'est pas connue, on passe en devis. */
    distanceFallbackToQuote: true,
    /** Arrondi des montants (entier pour XOF). */
    roundToInteger: true,
  },

  /** Codes de collecte / livraison (§13 et §18). */
  codes: {
    length: 6,
    maxAttempts: 5,
    /** Alphabet numérique : plus simple à transmettre oralement. */
    alphabet: "0123456789",
    /**
     * Durée de validité par usage. Le code de collecte est bref (30 minutes) :
     * il est demandé et dicté sur place quand le livreur arrive chez le vendeur.
     * Le code de livraison, remis de la main à la main au dépôt, garde 120 minutes.
     */
    ttlMinutesByPurpose: {
      pickup: 30,
      delivery: 120,
    },
  },

  /**
   * Preuves demandées (§14 et §19).
   * Politique : aucune photo n'est obligatoire par défaut. Une photo peut être
   * exigée au-dessus d'une valeur déclarée, jamais en dessous.
   */
  proof: {
    pickup: {
      /** Photo requise au-delà de cette valeur déclarée (null = jamais). */
      photoRequiredAboveValue: 100_000 as number | null,
      allowWeight: true,
      allowPackageNumber: true,
      allowSignature: true,
      maxFileSizeBytes: 5 * 1024 * 1024,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      storageBucket: "delivery-proofs",
      signedUrlTtlSeconds: 300,
    },
    /** §19 : preuve de livraison (photo, signature, confirmation). */
    delivery: {
      /** Aucune photo obligatoire par défaut (§19 : « permettre éventuellement »). */
      photoRequired: false,
      allowSignature: true,
      allowPackageNumber: true,
      /**
       * Après le passage en « livré », le livreur peut encore joindre sa preuve
       * pendant cette durée (le transfert du code ferme la mission).
       */
      afterDeliveryWindowMinutes: 120,
    },
  },

  /** Suivi GPS pendant mission uniquement (§15, §16, §34). */
  location: {
    requiredDuringMission: true,
    /** Au-delà de ce délai, la position est considérée comme périmée. */
    stalenessSeconds: 120,
    /** Fréquence minimale d'enregistrement (anti-spam). */
    minIntervalSeconds: 8,
    /** Plafond de points conservés par mission (limitation de la collecte). */
    maxPointsPerMission: 5000,
    /** Conservation des positions (jours) avant purge — politique de confidentialité. */
    retentionDays: 90,
    /**
     * §16 : au-delà de ce délai sans aucune position pendant une mission active,
     * le suivi est considéré comme perdu (avertissement + recherches côté
     * application livreur). Le blocage des nouvelles missions n'est appliqué
     * qu'après déclaration explicite par l'application du livreur ou par
     * l'administration.
     */
    unavailableAfterSeconds: 600,
    /** Tentatives de récupération côté client avant de déclarer l'indisponibilité. */
    clientRetryAttempts: 3,
    clientRetryDelaySeconds: 20,
    /** Fréquence d'envoi côté application livreur. */
    clientIntervalSeconds: 60,
    /**
     * §5/§34 : la position partagée avec l'acheteur et le vendeur est ARRONDIE
     * (~550 m pour 0.005 degré). Seule l'administration voit la position exacte.
     */
    sharedPrecisionDegrees: 0.005,
    /** Précision GPS au-delà de laquelle le point est refusé (mètres). */
    maxAccuracyMeters: 5000,
    /** Vitesse absurdement élevée (m/s) → point refusé (anti-spoof basique). */
    maxSpeedMps: 90,
  },

  /** Cartographie et distance (§4, §7). Aucune clé ici : voir `maps/index.ts`. */
  maps: {
    /**
     * Sans fournisseur configuré (clé serveur absente), une estimation à vol
     * d'oiseau peut être proposée. Elle est TOUJOURS étiquetée comme telle et
     * n'est jamais présentée comme un itinéraire réel (§7).
     */
    allowStraightLineEstimate: true,
    /** Vitesse moyenne retenue pour convertir une distance en durée estimée. */
    averageSpeedKmh: 25,
    /** Marge appliquée à la distance à vol d'oiseau (rues, contraintes). */
    straightLineDetourFactor: 1.4,
    /** Un itinéraire réel (fournisseur) est-il exigé pour un tarif « distance » ? */
    requireRealRouteForDistanceRate: false,
  },

  /** Rémunération du livreur (§21). */
  payout: {
    /** La rémunération n'est éligible qu'après livraison effective. */
    eligibleOnStatus: "delivered" as const,
    releaseBeforeDeliveryAllowed: false,
    /**
     * DÉCISION PRODUIT : le gain du livreur est déposé **immédiatement** dans son
     * portefeuille à la livraison (0 h d'attente). C'était 24 h auparavant, ce qui
     * laissait le livreur sans argent alors que la course était terminée.
     * Le délai reste configurable : une valeur > 0 rétablit l'ancien comportement,
     * et le cron de maintenance continue de libérer les gains restés en attente.
     */
    holdHours: 0,
  },

  /** Livraison sur devis (§3, modèle 5). */
  quote: {
    /** Un tarif non calculable bloque l'expédition tant qu'il n'est pas validé. */
    blocksShipment: true,
    requiresManualValidation: true,
  },

  /** Retours (§25). */
  returns: {
    /** Un retour peut être facturé selon la politique vendeur/IBXpress. */
    chargeable: true,
  },

  /**
   * Politique d'inscription des livreurs (§8).
   * Les documents exigés, les formats acceptés, le bucket privé et la durée de
   * vie des URLs signées sont définis ICI et nulle part ailleurs.
   * ⚠️ Politique à faire valider par un professionnel du droit selon les pays
   *    concernés (§24) avant mise en production.
   */
  driverOnboarding: {
    requiredDocuments: ["id_card", "driver_license", "vehicle_registration", "vehicle_photo"],
    optionalDocuments: ["insurance", "criminal_record", "address_proof", "other"],
    maxDocumentSizeBytes: 5 * 1024 * 1024,
    allowedDocumentMimeTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
    /** Bucket Supabase PRIVÉ (aucune URL publique, accès par URL signée). */
    storageBucket: "driver-documents",
    /** Durée de vie des URLs signées de consultation (§33). */
    signedUrlTtlSeconds: 60,
    /** Version des conditions de service acceptées par le livreur. */
    termsVersion: "2026-01",
    /** Toute modification de document d'un livreur approuvé relance la vérification. */
    reverifyOnDocumentChange: true,
    /** Aucun dépôt de document pendant une suspension (traitement par le support). */
    allowUploadWhileSuspended: false,
  },
} as const;

/**
 * Pays déclarés actifs. En Phase 1, la source de vérité est la table
 * public.delivery_countries ; cette fonction ne sert qu'au mode dégradé
 * (avant application des migrations) et à l'affichage.
 */
export function getConfiguredActiveCountries(): string[] {
  const fromEnv =
    typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_DELIVERY_ACTIVE_COUNTRIES : undefined;
  if (typeof fromEnv === "string" && fromEnv.trim().length > 0) {
    return fromEnv
      .split(",")
      .map((code) => code.trim().toUpperCase())
      .filter((code) => code.length > 0);
  }
  return [...DELIVERY_CONFIG.fallbackActiveCountries];
}

/** Une devise impose-t-elle des montants entiers ? */
export function isZeroDecimalCurrency(currency: string): boolean {
  return (DELIVERY_CONFIG.zeroDecimalCurrencies as readonly string[]).includes(
    currency.toUpperCase(),
  );
}

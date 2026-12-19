/**
 * IBXpress – Livraison : types du domaine.
 *
 * Ces types decrivent les donnees manipulees par la couche serveur et le
 * domaine. Ils refletent strictement les colonnes des tables definies dans
 * prisma/sql/11 a 15 (Phase 1).
 */

import type {
  CoverageLevel,
  DeliveryMode,
  DeliveryRateModel,
  DeliveryStatus,
  DriverStatus,
} from "./constants";

/* ─────────────────────────── Livreurs & niveaux (§9) ─────────────────────── */

export interface DriverLevelDefinition {
  /** Numero du niveau (1 = Nouveau, 4 = Premium). */
  level: number;
  code: string;
  name: string;
  /** Valeur declaree maximale du colis, dans la devise de `currency`. */
  maxParcelValue: number;
  /** Nombre de missions simultanees autorisees. */
  maxActiveDeliveries: number;
  /** Poids maximal accepte en kg (null = pas de limite). */
  maxWeightKg: number | null;
  /** Zones autorisees (null = toutes). */
  allowedZones: string[] | null;
  /** Niveau de verification minimale du livreur. */
  requiredVerificationLevel: number;
  canHandleFragile: boolean;
  currency?: string;
}

export interface DriverSnapshot {
  id: string;
  userId: string;
  status: DriverStatus;
  level: number;
  verificationLevel: number;
  isAvailable: boolean;
  activeDeliveries: number;
  countryCode: string;
  /** Zones autorisees du livreur (null = celles de son niveau). */
  zones: string[] | null;
}

/* ───────────────────────────── Zones & tarifs (§3) ───────────────────────── */

export interface DeliveryZone {
  id: string;
  sellerId: string;
  coverageLevel: CoverageLevel;
  countryCode: string;
  cityId: string | null;
  name: string;
  zoneCode: string | null;
  minDays: number | null;
  maxDays: number | null;
  isActive: boolean;
}

export interface DeliveryRate {
  id?: string;
  sellerId?: string;
  zoneId: string | null;
  mode: DeliveryMode;
  rateModel: DeliveryRateModel;
  flatAmount: number | null;
  baseAmount: number | null;
  pricePerKm: number | null;
  pricePerKg: number | null;
  minAmount: number | null;
  maxAmount: number | null;
  maxWeightKg: number | null;
  maxParcelValue: number | null;
  currency: string;
  isActive: boolean;
}

/* ──────────────────── Configuration de livraison vendeur (§2) ────────────── */

export interface SellerDeliverySettings {
  sellerId: string;
  enabledModes: DeliveryMode[];
  defaultMode: DeliveryMode;
  supportsLocal: boolean;
  supportsNational: boolean;
  supportsInternational: boolean;
  countryCode: string;
  currency: string;
  minDays: number;
  maxDays: number;
  freeDeliveryAbove: number | null;
  acceptsCod: boolean;
  /**
   * ÉTAPE 1 de la refonte « Param. livraison » : la zone OÙ SE TROUVE le
   * vendeur (ville du catalogue + son code de zone). C'est elle qui origine le
   * nom de toutes les zones desservies : « <zone du vendeur> - <zone choisie> ».
   */
  baseCityId: string | null;
  baseZoneCode: string | null;
}

export interface SellerPickupPoint {
  id?: string;
  sellerId?: string;
  label: string;
  contactName: string | null;
  contactPhone: string | null;
  addressLine: string;
  city: string | null;
  countryCode: string;
  lat: number | null;
  lng: number | null;
  instructions: string | null;
  isDefault: boolean;
  isActive: boolean;
}

/* ───────────────────────────── Tarification (§3) ─────────────────────────── */

export interface PricingInput {
  rate: DeliveryRate;
  /** Distance vendeur → acheteur, fournie par le MapsProvider (Phase 8). */
  distanceKm?: number | null;
  weightKg?: number | null;
  /** Valeur declaree du colis (controle de capacite). */
  parcelValue?: number | null;
  /** Devis partenaire, obtenu uniquement via un adapter serveur (Phase 11). */
  providerQuote?: { amount: number; currency: string; quoteRef?: string } | null;
}

export type PricingFailureReason =
  | "rate_inactive"
  | "missing_flat_amount"
  | "missing_distance"
  | "missing_base_amount"
  | "provider_quote_unavailable"
  | "weight_exceeds_limit"
  | "value_exceeds_limit"
  | "model_requires_quote";

export interface PricingResult {
  /** Montant de livraison, ou null si un devis manuel est necessaire. */
  fee: number | null;
  currency: string;
  model: DeliveryRateModel;
  /** Détail explicatif du calcul (auditable, journalisé côté serveur). */
  breakdown: { label: string; amount: number }[];
  /** true = la livraison n'est PAS expédiable tant que le tarif n'est pas validé. */
  requiresQuote: boolean;
  reason?: PricingFailureReason;
}

/** Répartition serveur des montants d'une commande (§20). */
export interface DeliveryAmountSplit {
  productAmount: number;
  deliveryFee: number;
  platformFee: number;
  sellerAmount: number;
  driverAmount: number;
  currency: string;
}

/* ───────────────────────────── Éligibilité (§11) ─────────────────────────── */

export interface MissionSnapshot {
  id: string;
  countryCode: string;
  /** Zone du vendeur (ex : TG-MARITIME). */
  zoneCode?: string | null;
  coverageLevel?: CoverageLevel | null;
  parcelValue: number;
  weightKg?: number | null;
  requiresFragileHandling?: boolean;
  isInternational?: boolean;
}

/* ────────────────────────────── Validation ──────────────────────────────── */

export interface ValidationResult<T> {
  ok: boolean;
  errors: string[];
  value?: T;
}

/* ─────────────────────────── Profil livreur (§8) ────────────────────────── */

export interface DriverProfile {
  id: string;
  userId: string;
  status: DriverStatus;
  level: number;
  fullName: string;
  phone: string;
  countryCode: string;
  city: string | null;
  verificationLevel: number;
  isAvailable: boolean;
  activeDeliveries: number;
  /** Note moyenne des acheteurs (migration 110) ; `null` = aucune note encore. */
  ratingAvg: number | null;
  ratingCount: number;
  termsAcceptedAt: string | null;
  approvedAt: string | null;
  suspendedAt: string | null;
  /** §16 : positionné tant que la localisation est indisponible en mission. */
  locationUnavailableAt: string | null;
  locationBlockReason: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DriverVehicle {
  id?: string;
  driverId?: string;
  vehicleType: string;
  brand?: string | null;
  model?: string | null;
  plateNumber: string | null;
  capacityWeightKg: number | null;
  capacityVolumeM3?: number | null;
  isActive: boolean;
}

export interface DriverDocument {
  id: string;
  driverId: string;
  docType: string;
  status: string;
  expiresAt: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  /** Chemin dans le bucket privé. Jamais renvoyé au client sans contrôle. */
  storagePath?: string;
}

/** Score de performance (§10) — lecture seule pour le livreur. */
export interface DriverScoreSummary {
  deliveriesCompleted: number;
  deliveriesCancelled: number;
  deliveriesFailed: number;
  deliveriesDelayed: number;
  incidentsCount: number;
  suspensionsCount: number;
  rating: number;
  acceptanceRate: number;
  successRate: number;
  score: number;
  memberSince: string;
}

/* ─────────────────────── Mission / expédition (§6, §7) ──────────────────── */

export interface DeliveryPlace {
  address: string;
  city: string | null;
  countryCode?: string;
  lat: number | null;
  lng: number | null;
  contactName?: string | null;
  contactPhone?: string | null;
  instructions?: string | null;
  /**
   * Adresse reconnue par le géocodage de l'acheteur (« Rue 12, Bè, Lomé, Togo »).
   * Utile au livreur pour confirmer le lieu ; jamais un substitut à `address`.
   */
  formattedAddress?: string | null;
  /** Précision de la mesure GPS de l'acheteur, en mètres (±X m). */
  accuracyM?: number | null;
}

export interface DeliveryParcel {
  volumeLitres?:number|null;
  description: string | null;
  /** Valeur déclarée : sert au contrôle de capacité du livreur (§9, §12). */
  value: number;
  weightKg: number | null;
  isFragile: boolean;
}

/**
 * Ce que le LIVREUR peut savoir du colis (jamais le contenu commercial exact,
 * jamais un nom, un téléphone ou une adresse exacte avant acceptation).
 *
 * Construit par `parcelSummary.buildDriverParcelSummary` : la description du
 * vendeur sert seulement à déduire `categoryLabel`.
 */
export interface DriverParcelSummary {
  categoryCode: string;
  categoryLabel: string;
  sizeCode: "small" | "medium" | "large" | "bulky" | "unknown";
  sizeLabel: string;
  weightKg: number | null;
  isFragile: boolean;
  /** Nombre d'articles du vendeur concerné (null = non déterminé). */
  itemCount: number | null;
  /** Nombre de produits distincts (null = non déterminé). */
  productCount: number | null;
  /** Valeur déclarée du colis (0 = non renseignée). */
  value: number;
  /** Mentions de manipulation : « Fragile », « Lourd », « Volumineux »… */
  handling: string[];
  /** Résumé d'une ligne : « Colis électronique — moyen — fragile ». */
  headline: string;
}

export interface DeliveryOrderPricing {
  rateModel: DeliveryRateModel;
  currency: string;
  distanceKm: number | null;
  durationMinutes: number | null;
  productAmount: number;
  deliveryFee: number | null;
  platformFee: number | null;
  sellerAmount: number | null;
  driverAmount: number | null;
  /** true = livraison sur devis : non expédiable tant que le tarif n'est pas validé. */
  requiresQuote: boolean;
  quoteAmount: number | null;
  quoteValidatedAt: string | null;
}

export interface DeliveryOrder {
  id: string;
  orderId: string;
  sellerId: string;
  buyerId: string;
  mode: DeliveryMode;
  status: DeliveryStatus;
  countryCode: string;
  coverageLevel: CoverageLevel;
  zoneId: string | null;
  rateId: string | null;
  pickupPointId: string | null;
  pickup: DeliveryPlace;
  dropoff: DeliveryPlace;
  parcel: DeliveryParcel;
  pricing: DeliveryOrderPricing;
  /** Attribué en Phase 4. */
  driverId: string | null;
  /** §22 : livreur de l'équipe du vendeur (mode `seller_driver` uniquement). */
  sellerDriverId: string | null;
  /**
   * E5 : le VENDEUR exécute lui-même la livraison.
   * Toujours `false` quand `sellerDriverId` est renseigné (contrainte en base) :
   * un seul exécutant, jamais deux — et aucun faux membre d'équipe.
   */
  sellerSelfDelivery: boolean;
  assignedAt: string | null;
  /** Horodatages de collecte et de livraison (§13, §18). */
  pickedUpAt: string | null;
  deliveredAt: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Événement du journal immuable (§27). */
export interface DeliveryEvent {
  id: string;
  deliveryId: string;
  orderId: string | null;
  eventType: string;
  actorType: string;
  actorId: string | null;
  statusFrom: DeliveryStatus | null;
  statusTo: DeliveryStatus | null;
  source: string;
  metadata: Record<string, unknown>;
  lat: number | null;
  lng: number | null;
  createdAt: string;
}

/** Statuts autorisés, utilisé par la machine d'état. */
export type DeliveryStatusValue = DeliveryStatus;

/* ─────────────── Commandes à expédier, vues par le vendeur (§6) ─────────── */

/** Ligne d'une commande, telle qu'affichée au vendeur qui prépare le colis. */
export interface ShippableOrderItem {
  /** Variante achetée (instantané figé) : « Taille M · Noir ». */
  variantLabel?: string | null;
  variantSku?: string | null;
  /** Image choisie par l'acheteur (`order_items.selected_image`, migration 133). */
  selectedImage?: string | null;
  /** Image R2 déjà enregistrée (null si le produit n'en a plus). */
  imageUrl?: string | null;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
}

/**
 * Commande du vendeur encore expédiable, avec l'adresse de livraison à
 * recopier dans l'expédition (§6). Vue SERVEUR : l'adresse du client n'est
 * lisible qu'ici (RLS `addresses_own` côté navigateur), pour le seul vendeur
 * dont les articles figurent dans la commande.
 */
export interface ShippableOrder {
  orderId: string;
  status: string;
  createdAt: string;
  totalAmount: number;
  currency: string;
  /** Montant des articles du vendeur (base du calcul de répartition §20). */
  sellerAmount: number;
  /** Description proposée pour le colis (libellés des articles du vendeur). */
  parcelDescription: string | null;
  dropoff: {
    address: string;
    city: string | null;
    countryCode: string;
    contactName: string | null;
    contactPhone: string | null;
    lat: number | null;
    lng: number | null;
  };
  items: ShippableOrderItem[];
  /** Expédition déjà créée pour cette commande (null si aucune). */
  missionId: string | null;
  missionStatus: DeliveryStatus | null;
  /**
   * Mode de livraison choisi par le client au panier (migration 56).
   * `null` s'il n'a rien choisi : le vendeur reste libre.
   */
  deliveryMode: string | null;
  /** `selected`, `quote_requested`, `quote_proposed`, `quote_confirmed`… */
  deliveryStatus: string | null;
  /** Montant de livraison retenu (null = sur devis, non confirmé). */
  deliveryAmount: number | null;
  deliveryCurrency: string | null;
}

/* ─────────────────── Prix de livraison vus par le VENDEUR ─────────────────── */

/**
 * Prix d'un MODE de livraison pour une commande, calculé par le serveur à partir
 * de la GRILLE DU VENDEUR (`delivery_rates`) — jamais d'un barème IBXpress.
 *
 * `priceKind` :
 *   * `fixed`     → montant certain : affichable et confirmable tel quel ;
 *   * `estimated` → estimation (distance) : ne vaut pas engagement ;
 *   * `quote`     → aucun tarif ne couvre ce mode : à définir dans le chat.
 */
export interface SellerModePrice {
  mode: string;
  label: string;
  amount: number | null;
  currency: string;
  priceKind: "fixed" | "estimated" | "quote";
  available: boolean;
  details: string;
}

/** Ce que le CLIENT a déjà réglé pour la livraison (table `order_deliveries`). */
export interface SellerPaidDelivery {
  mode: string | null;
  amount: number | null;
  currency: string | null;
  status: string | null;
}

/** Réponse de `GET /api/delivery/seller/orders/{orderId}/options`. */
export interface SellerOrderPricing {
  orderId: string;
  currency: string;
  productAmount: number;
  /** Mode choisi par le client au panier (référence E4), s'il existe. */
  clientMode: string | null;
  paid: SellerPaidDelivery | null;
  /** Un prix par mode, dans l'ordre proposé par la grille du vendeur. */
  prices: SellerModePrice[];
  /** Le client a payé : le prix de livraison est verrouillé. */
  locked: boolean;
}

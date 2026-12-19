import type {NetworkProfile} from "./networkView";
/**
 * IBXpress – Livraison : types des réponses de l'API interne.
 * Les Route Handlers renvoient une enveloppe { ok, data } ou { ok, error }.
 */

import type {
  DeliveryEvent,
  DeliveryOrder,
  DeliveryRate,
  DeliveryZone,
  DriverDocument,
  DriverLevelDefinition,
  DriverParcelSummary,
  DriverProfile,
  DriverScoreSummary,
  DriverVehicle,
  SellerDeliverySettings,
  SellerPickupPoint,
  ShippableOrder,
} from "./types";

export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
  details?: unknown;
}

export interface DeliverySettingsResponse {
  settings: SellerDeliverySettings;
  isConfigured: boolean;
  zones: DeliveryZone[];
  rates: DeliveryRate[];
  pickupPoints: SellerPickupPoint[];
}

export interface CatalogCountry {
  countryCode: string;
  name: string;
  currency: string;
  isActive: boolean;
  supportsNational: boolean;
  supportsInternational: boolean;
}

export interface CatalogCity {
  id: string;
  countryCode: string;
  name: string;
  region: string | null;
  zoneCode: string | null;
}

export interface DeliveryCatalogResponse {
  countries: CatalogCountry[];
  cities: CatalogCity[];
  activeCountries: string[];
}

export interface ZoneMutationResponse {
  zone: DeliveryZone;
}

export interface RateMutationResponse {
  rate: DeliveryRate;
}

export interface PickupPointMutationResponse {
  pickupPoint: SellerPickupPoint;
}

export type DeliveryApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; details?: unknown };

/* ─────────────────────────── Espace livreur (§8) ────────────────────────── */

export interface DriverMeResponse extends NetworkProfile {
  driver: DriverProfile;
  levelDefinition: DriverLevelDefinition | null;
  vehicles: DriverVehicle[];
  documents: DriverDocument[];
  score: DriverScoreSummary;
  /** Documents exigés non encore validés. */
  missingDocuments: string[];
  /** Documents exigés déjà déposés (hors refusés). */
  submittedDocuments: string[];
  application: { complete: boolean; missing: string[] };
  /** Champs modifiables avec le statut courant. */
  editableFields: string[];
  canUploadDocuments: boolean;
  canSubmitApplication: boolean;
  /** Aucune donnée de mission en Phase 2 : le livreur n'est pas encore actif. */
  activeForMissions: boolean;
}

export interface DriverDocumentMutationResponse {
  document: DriverDocument;
  /** Nouveau statut du livreur après le dépôt (peut repasser en vérification). */
  driverStatus: string;
  /** Taille maximale acceptée (rappel de la politique serveur). */
  maxSizeBytes?: number;
  /** Message destiné au livreur. */
  message?: string;
}

export interface DriverDocumentUrlResponse {
  url: string;
  expiresInSeconds: number;
}

export interface AdminDriverListItem {
  driver: DriverProfile;
  documentsCount: number;
  pendingDocumentsCount: number;
  missingDocuments: string[];
}

export interface AdminDriversResponse {
  drivers: AdminDriverListItem[];
  counts: Record<string, number>;
}

export interface AdminDriverDetailResponse {
  driver: DriverProfile;
  levelDefinition: DriverLevelDefinition | null;
  vehicles: DriverVehicle[];
  documents: DriverDocument[];
  score: DriverScoreSummary;
  missingDocuments: string[];
}

/* ──────────────────────── Missions / expéditions (§6) ───────────────────── */

export interface MissionWithEvents {
  mission: DeliveryOrder;
  events: DeliveryEvent[];
}

export interface MissionsListResponse {
  missions: MissionWithEvents[];
}

/**
 * Commandes que le vendeur peut encore expédier (§6) : source des choix
 * proposés dans l'interface d'expédition (aucun identifiant à recopier).
 */
export interface SellerShippableOrdersResponse {
  orders: ShippableOrder[];
}

export interface MissionDetailResponse {
  mission: DeliveryOrder;
  events: DeliveryEvent[];
  /** Rôle réellement reconnu par le serveur pour l'appelant. */
  viewerRole: string;
}

export interface MissionActionResponse {
  mission: DeliveryOrder;
  events: DeliveryEvent[];
  actedAs?: string;
}

/* ──────────────────── Missions côté livreur (§11, §12) ──────────────────── */

export interface DriverMissionView {
 shopName?:string|null;offerExpiresAt?:string|null;direct?:boolean;urgent?:boolean;
  mission: DeliveryOrder;
  events: DeliveryEvent[];
  risk: { level: string; reasons: string[] };
  payoutAmount: number | null;
  proximityRank: number | null;
  /**
   * Ce que le livreur peut savoir du colis : catégorie générale, taille, poids,
   * nombre d'articles, fragile, valeur. Jamais le contenu commercial exact.
   */
  parcelSummary: DriverParcelSummary;
  /**
   * §6/§20.5 – date limite à partir de laquelle ce livreur peut reprendre la
   * mission (il l'a refusée ou libérée il y a moins de 24 h). `null` = reprise
   * libre. La mission reste visible : seul le clic d'acceptation est refusé.
   */
  retakeBlockedUntil?: string | null;
}

export interface DriverMissionsResponse {
  driverStatus: string;
  activeForMissions: boolean;
  isAvailable: boolean;
  level: number;
  activeDeliveries: number;
  /** Missions terminées du livreur : elles ne disparaissent pas. */
  history?: DriverMissionView[];
  /** §16 : localisation indisponible → aucune nouvelle mission proposée. */
  locationBlocked: boolean;
  locationBlockReason: string | null;
  /** §9 : niveau de vérification du livreur et minimum exigé par son niveau. */
  verificationLevel: number;
  requiredVerificationLevel: number;
  active: DriverMissionView[];
  available: DriverMissionView[];
  rejectedCount: number;
  /** Motifs distincts ayant écarté des missions ouvertes (§11) : diagnostic. */
  rejectedReasons: string[];
}

export interface DriverMissionRespondResponse {
  mission: DeliveryOrder;
  active: DriverMissionView[];
  available: DriverMissionView[];
  actedAs?: string;
  /** Avertissement éventuel si le code de collecte n'a pas pu être généré. */
  codeWarning?: string | null;
}

export interface DriverMissionReleaseResponse {
  /** Mission remise à `waiting_for_driver` si la re-diffusion a réussi. */
  mission: DeliveryOrder;
  /** `false` : la mission n'est **pas** revenue dans le pool des livreurs. */
  requeued: boolean;
  /**
   * Non nul quand la re-diffusion immédiate a échoué : la mission reste alors en
   * `reassignment_required`, donc invisible de **tous** les livreurs. L'interface
   * doit l'afficher — c'était auparavant une panne totalement silencieuse.
   */
  requeueWarning?: string | null;
  active: DriverMissionView[];
  available: DriverMissionView[];
}

/* ─────────────────── Code de collecte & preuves (§13, §14) ──────────────── */

export interface PickupCodeViewPayload {
 serverTime:string;
  purpose: string;
  /** Code en clair : uniquement pour le vendeur / IBXpress. */
  code: string | null;
  expiresAt: string;
  attempts: number;
  maxAttempts: number;
  attemptsRemaining: number;
  consumedAt: string | null;
  issueCount: number;
}

export interface PickupCodeResponse {
  code: PickupCodeViewPayload;
}

export interface ProofViewPayload {
  id: string;
  kind: string;
  hasFile: boolean;
  valueText: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  capturedAt: string;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
}

export interface MissionProofsResponse {
  proofs: ProofViewPayload[];
}

export interface ProofUrlResponse {
  url: string;
  expiresInSeconds: number;
  proofId: string;
  kind: string;
}

export interface PickupVerifyResponse {
  mission: DeliveryOrder;
  events: DeliveryEvent[];
  proofs: ProofViewPayload[];
  active: DriverMissionView[];
  available: DriverMissionView[];
}

/* ─────────────── Suivi de position du livreur (§15, §16) ────────────────── */

export interface SharedLocationPayload {
  lat: number;
  lng: number;
  accuracyM: number | null;
  recordedAt: string | null;
  /** true = coordonnées arrondies avant partage (jamais exactes, §34). */
  coarsened: boolean;
}

export interface MissionTrackingPayload {
  deliveryId: string;
  status: string;
  lastAt: string | null;
  secondsSinceLast: number | null;
  lost: boolean;
  required: boolean;
  shared: SharedLocationPayload | null;
  /** Présent uniquement pour l'administration IBXpress (§16). */
  exact?: { lat: number; lng: number; accuracyM: number | null; recordedAt: string } | null;
  label: string;
}

export interface MissionTrackingResponse {
  tracking: MissionTrackingPayload;
  viewerRole: string;
}

export interface RecordLocationResponse {
  recorded: boolean;
  reason: string | null;
  resumed: boolean;
  tracking: MissionTrackingPayload | null;
}

export interface DriverLocationStatePayload {
  blocked: boolean;
  since: string | null;
  reason: string | null;
}

export interface LocationDeclarationResponse {
  declaration: "available" | "unavailable";
  incidentId: string | null;
  blocked: boolean;
  tracking: MissionTrackingPayload | null;
}

/* ─────────── Code de livraison & preuve de livraison (§18, §19) ─────────── */

export interface DeliveryCodePayload {
  purpose: string;
  /** Code en clair : uniquement pour l'acheteur / IBXpress. */
  code: string | null;
  expiresAt: string;
  attempts: number;
  maxAttempts: number;
  attemptsRemaining: number;
  consumedAt: string | null;
  issueCount: number;
}

export interface DeliveryCodeResponse {
  code: DeliveryCodePayload;
  consumed: boolean;
}

export interface VerifyDeliveryResponse {
  mission: DeliveryOrder;
  active: DriverMissionView[];
  available: DriverMissionView[];
  actedAs?: string;
}

/* ─────────── Distance (§7) et rémunération (§21) ─────────── */

export interface DistanceEstimatePayload {
  distanceKm: number;
  durationMinutes: number;
  kind: string;
  provider: string;
  label: string;
  persisted: boolean;
}

export interface MapsStatusPayload {
  provider: string;
  configured: boolean;
  usesStraightLineFallback: boolean;
  message: string;
}

export interface MissionDistanceResponse {
  distance: DistanceEstimatePayload;
  maps: MapsStatusPayload;
}

/* ─────────── Itinéraire cartographique d'une mission (§4, §9, §16) ─────────── */

export interface MissionMapPlacePayload {
  label: string;
  city: string | null;
  lat: number;
  lng: number;
}

export interface MissionMapDriverPayload {
  lat: number;
  lng: number;
  accuracyM: number | null;
  recordedAt: string | null;
  /** true = position arrondie (jamais exacte pour un client, §34). */
  coarsened: boolean;
}

export interface MissionMapLegPayload {
  from: "driver" | "pickup";
  to: "pickup" | "dropoff";
  distanceKm: number;
  durationMinutes: number;
  /** Polyligne encodée Google. Vide = aucun tracé fourni (pas d'itinéraire). */
  encodedPolyline: string;
  provider: string;
}

export interface MissionMapPayload {
  status: string;
  viewerRole: string;
  pickup: MissionMapPlacePayload | null;
  dropoff: MissionMapPlacePayload | null;
  driver: MissionMapDriverPayload | null;
  legs: MissionMapLegPayload[];
  tracking: { shared: boolean; lost: boolean; required: boolean; label: string };
  maps: MapsStatusPayload;
}

export interface MissionRouteResponse {
  map: MissionMapPayload;
}

export interface PayoutPayload {
  id: string;
  deliveryId: string;
  driverId: string;
  status: string;
  amount: number;
  currency: string;
  eligibleAt: string | null;
  availableAt: string | null;
  paidAt: string | null;
  withheldReason: string | null;
  paymentProvider: string | null;
  paymentReference: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  explanation?: string;
}

export interface EarningsSummaryPayload {
  pending: number;
  available: number;
  paid: number;
  withheld: number;
  currency: string;
}

export interface DriverEarningsResponse {
 wallet?:{available:number;pending:number;currency:string}|null;
  payouts: PayoutPayload[];
  summary: EarningsSummaryPayload;
  holdHours: number;
  /** Aucun prestataire de paiement n'est intégré à ce stade. */
  payoutProviderConfigured: boolean;
}

export interface AdminPayoutsResponse {
  payouts: PayoutPayload[];
  payoutProviderConfigured: boolean;
}

export interface AdminCasesResponse {
  mediationEnabled: boolean;
  trackingAlerts: Array<Omit<AdminCasesResponse["incidents"][number], "reporter">>;
  incidents: Array<{
    id: string;
    deliveryId: string;
    incidentType: string;
    incidentTypeLabel: string;
    severity: string;
    status: string;
    responsibleParty: string;
    description: string | null;
    reporter: { role: string; name: string | null; phone: string | null };
    evidence: Record<string, unknown>;
    resolution: string | null;
    resolvedAt: string | null;
    createdAt: string;
  }>;
  disputes: Array<{
    id: string;
    deliveryId: string;
    openerRole: string;
    category: string;
    subject: string;
    status: string;
    responsibleParty: string;
    financialImpact: number | null;
    resolution: string | null;
    resolvedAt: string | null;
    createdAt: string;
    /** Échanges du litige (§26) : affichés à l'administration. */
    notes: Array<{
      id: string;
      authorRole: string;
      body: string;
      createdAt: string;
    }>;
  }>;
  returns: Array<{
    id: string;
    deliveryId: string;
    reason: string;
    reasonLabel: string;
    status: string;
    statusLabel: string;
    managed: boolean;
    feeAmount: number | null;
    currency: string;
    notes: string | null;
    createdAt: string;
  }>;
}

/* ─────────── Équipe d'administration (§30) ─────────── */

export interface AdminRecordPayload {
  id: string;
  userId: string;
  email: string;
  fullName: string | null;
  level: string;
  permissions: string[];
  effectivePermissions: string[];
  isActive: boolean;
  grantedAt: string;
  revokedAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface AdminAuditEntryPayload {
  id: string;
  actorEmail: string | null;
  action: string;
  targetEmail: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AdminTeamResponse {
  admins: AdminRecordPayload[];
  activeOwners: number;
  audit: AdminAuditEntryPayload[];
  me: {
    userId: string;
    email: string | null;
    level: string;
    permissions: string[];
  };
  levels: Array<{ value: string; permissions: readonly string[] }>;
}

/* ─────────── Itinéraire d'une mission (§4, §16, §16.bis) ─────────── */

/**
 * Lieu d'une mission tel qu'il est transmis pour la carte.
 * Les coordonnées proviennent de l'expédition elle-même (déjà exposées au
 * participant) : aucune coordonnée nouvelle n'est divulguée ici.
 */
export interface MissionRoutePlace {
  address: string;
  city: string | null;
  countryCode: string;
  lat: number | null;
  lng: number | null;
}

/**
 * Position du livreur telle qu'elle est partagée.
 * `coarsened: true` = coordonnée volontairement arrondie (§5) ; seule
 * l'administration reçoit la position exacte.
 */
export interface MissionRouteDriverPosition {
  lat: number;
  lng: number;
  accuracyM: number | null;
  recordedAt: string | null;
  coarsened: boolean;
}

/** Un point du tracé routier (coordonnées brutes renvoyées par le serveur). */
export interface MissionRoutePoint {
  lat: number;
  lng: number;
}

/** Tracé routier calculé par le SERVEUR (Routes API) puis transmis. */
export interface MissionRouteLeg {
  kind?: "live" | "reference";
 eta?:string|null;
  leg: "pickup" | "dropoff";
  encodedPolyline: string;
  /**
   * Tracé DÉJÀ DÉCODÉ par le serveur (voir `maps/polyline.ts`).
   *
   * Le Web et le mobile dessinent donc la route sans embarquer de décodeur ni
   * activer une bibliothèque Google supplémentaire. Liste éventuellement vide
   * (`encodedPolyline` reste renvoyé pour compatibilité).
   */
  points: MissionRoutePoint[];
  distanceKm: number;
  durationMinutes: number;
  provider: string;
}

/** Marqueur affichable sur la carte (vendeur, client ou livreur). */
export interface MissionRouteMarker {
  role: "pickup" | "dropoff" | "driver";
  label: string;
  address: string | null;
  city: string | null;
  lat: number;
  lng: number;
  recordedAt: string | null;
  /** true = coordonnée volontairement arrondie (§34). */
  approximate: boolean;
}

/** Trajet réellement calculable entre deux points de la mission. */
export interface MissionRouteLegPlan {
  from: "pickup" | "dropoff" | "driver";
  to: "pickup" | "dropoff" | "driver";
  fromLabel: string;
  toLabel: string;
  fromPoint: MissionRoutePoint;
  toPoint: MissionRoutePoint;
}

/**
 * Repli HONNÊTE (§14) : droit entre les deux points, explicitement étiqueté
 * « estimation à vol d'oiseau ». Jamais présenté comme un itinéraire routier.
 */
export interface MissionRouteFallback {
  points: MissionRoutePoint[];
  distanceKm: number;
  durationMinutes: number;
  kind: "straight_line";
  provider: string;
  label: string;
}

export interface MissionRouteView {
  missionId: string;
  status: string;
  viewerRole: string;
  pickup: MissionRoutePlace;
  dropoff: MissionRoutePlace;
  driver: MissionRouteDriverPosition | null;
  /** Tracé demandé (null si indisponible : voir `maps.message`). */
  route: MissionRouteLeg | null;
  nextPoints?: {lat:number;lng:number}[];
  courier?:{name:string;photo:string|null;vehicle:string|null;verified:boolean};
  /** Marqueurs réels de la mission (coordonnées déjà partagées, §34). */
  markers?: MissionRouteMarker[];
  /** Trajets calculables (ex. livreur → vendeur, vendeur → client). */
  legs?: MissionRouteLegPlan[];
  primaryLeg?: "to_pickup" | "to_dropoff" | null;
  /** Motifs techniques lisibles (« coordonnées manquantes »…). */
  warnings?: string[];
  /** Repli géométrique étiqueté, si aucun itinéraire routier n'est disponible. */
  fallback?: MissionRouteFallback | null;
  /** État du suivi de position du livreur pour cette mission (§16). */
  tracking?: {
    shared: boolean;
    lost: boolean;
    live?: boolean;
    required: boolean;
    label: string;
  };
  maps: {
    provider: string;
    configured: boolean;
    message: string;
    /**
     * Moteur cartographique actif (`MAP_PROVIDER`) : c'est LUI qui décide si
     * l'interface dessine avec MapLibre (osm) ou Google Maps (google).
     * Absent sur les anciennes réponses → traité comme « google » côté UI.
     */
    engine?: "osm" | "google" | "none";
    /** URL du style vectoriel (OpenFreeMap) — publique, sans clé. */
    styleUrl?: string;
    /** Attribution à afficher (OpenStreetMap / OpenFreeMap). */
    attribution?: string;
  };
}

export interface MissionRouteResponse {
  route: MissionRouteView;
}

/* ─────────── Notifications (§35) ─────────── */

export interface NotificationPayload {
  id: string;
  deliveryId: string | null;
  audience: string;
  notificationType: string;
  channel: string;
  status: string;
  title: string;
  body: string;
  attempts: number;
  failureReason: string | null;
  providerReference: string | null;
  sentAt: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface ChannelPreferencePayload {
  channel: string;
  enabled: boolean;
  configured: boolean;
  note: string;
}

export interface NotificationsResponse {
  notifications: NotificationPayload[];
  unread: number;
  channels: ChannelPreferencePayload[];
}

/* ─────────── Incidents & litiges (§23 à §26) ─────────── */

export interface MissionCasesPayload {
  incidents: Array<{
    id: string;
    incidentType: string;
    incidentTypeLabel: string;
    status: string;
    severity: string;
    responsibleParty: string;
    description: string | null;
  }>;
  disputes: Array<{
    id: string;
    subject: string;
    category: string;
    status: string;
    responsibleParty: string;
  }>;
  returns: Array<{
    id: string;
    reasonLabel: string;
    status: string;
    statusLabel?: string;
    managed?: boolean;
    allowedActions?: Array<"confirm_custody" | "start_return" | "confirm_received">;
  }>;
  viewerRole?: string;
}

/* ─────────── Points relais (§32) ─────────── */

export interface PickupPointRecord {
  code: string;
  name: string;
  address: string;
  city: string | null;
  countryCode: string;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  openingHours: Record<string, unknown>;
  capacity: number | null;
  status: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PickupPointsResponse {
  points: PickupPointRecord[];
}

/* ─────────── Transporteurs / partenaires (§31) ─────────── */

export interface ProviderCatalogEntryPayload {
  code: string;
  name: string;
  kind: string;
  countryCode: string | null;
  supportsApi: boolean;
  isActive: boolean;
  notes: string | null;
  implemented: boolean;
}

export interface ProvidersResponse {
  providers: ProviderCatalogEntryPayload[];
  apiPartnersImplemented: boolean;
}

export interface ProviderShipmentPayload {
  id: string;
  deliveryId: string;
  providerCode: string;
  externalRef: string | null;
  status: string;
  quotedAmount: number | null;
  currency: string;
  trackingUrl: string | null;
  lastSyncAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderShipmentsResponse {
  shipments: ProviderShipmentPayload[];
}

/* ─────────── Livreurs de l'équipe du vendeur (§22) ─────────── */

export interface SellerDriverRecord {
  id: string;
  sellerId: string;
  fullName: string;
  phone: string;
  internalRef: string | null;
  status: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SellerDriversResponse {
  drivers: SellerDriverRecord[];
}



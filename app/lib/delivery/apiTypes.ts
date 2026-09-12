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
  DriverProfile,
  DriverScoreSummary,
  DriverVehicle,
  SellerDeliverySettings,
  SellerPickupPoint,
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

export interface DriverMeResponse {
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
  mission: DeliveryOrder;
  events: DeliveryEvent[];
  risk: { level: string; reasons: string[] };
  payoutAmount: number | null;
  proximityRank: number | null;
}

export interface DriverMissionsResponse {
  driverStatus: string;
  activeForMissions: boolean;
  isAvailable: boolean;
  level: number;
  activeDeliveries: number;
  /** §16 : localisation indisponible → aucune nouvelle mission proposée. */
  locationBlocked: boolean;
  locationBlockReason: string | null;
  active: DriverMissionView[];
  available: DriverMissionView[];
  rejectedCount: number;
}

export interface DriverMissionRespondResponse {
  mission: DeliveryOrder;
  active: DriverMissionView[];
  available: DriverMissionView[];
  actedAs?: string;
  /** Avertissement éventuel si le code de collecte n'a pas pu être généré. */
  codeWarning?: string | null;
}

/* ─────────────────── Code de collecte & preuves (§13, §14) ──────────────── */

export interface PickupCodeViewPayload {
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
  incidents: Array<{
    id: string;
    deliveryId: string;
    incidentType: string;
    incidentTypeLabel: string;
    severity: string;
    status: string;
    responsibleParty: string;
    description: string | null;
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
    createdAt: string;
  }>;
  returns: Array<{
    id: string;
    deliveryId: string;
    reason: string;
    reasonLabel: string;
    status: string;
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



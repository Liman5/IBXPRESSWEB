/**
 * IBXpress – Livraison : contrat des transporteurs / partenaires (§31).
 *
 * AUCUNE API de partenaire n'est intégrée à ce stade. Cette interface existe
 * pour que l'ajout d'un partenaire réel se fasse via un adapter, sans toucher
 * au reste de l'application.
 *
 * Règle : un adapter qui n'est pas configuré (clé absente, service inactif)
 * doit répondre `configured = false` et `null` — il ne doit JAMAIS inventer un
 * tarif, un statut ou un numéro de suivi.
 */

export interface PartnerAddress {
  address: string;
  city: string | null;
  countryCode: string;
  lat: number | null;
  lng: number | null;
  contactName?: string | null;
  contactPhone?: string | null;
}

export interface PartnerQuoteRequest {
  deliveryId: string;
  pickup: PartnerAddress;
  dropoff: PartnerAddress;
  weightKg: number | null;
  parcelValue: number | null;
  currency: string;
}

export interface PartnerQuote {
  amount: number;
  currency: string;
  /** Délai annoncé par le partenaire (jours ouvrés), s'il le fournit. */
  etaDays: number | null;
  provider: string;
}

export interface PartnerShipmentRequest extends PartnerQuoteRequest {
  quoteAmount: number | null;
}

export interface PartnerShipment {
  externalRef: string;
  status: PartnerShipmentStatus;
  trackingUrl: string | null;
  provider: string;
}

export const PARTNER_SHIPMENT_STATUS = {
  CREATED: "created",
  QUOTED: "quoted",
  SUBMITTED: "submitted",
  IN_TRANSIT: "in_transit",
  DELIVERED: "delivered",
  FAILED: "failed",
  CANCELLED: "cancelled",
} as const;

export type PartnerShipmentStatus =
  (typeof PARTNER_SHIPMENT_STATUS)[keyof typeof PARTNER_SHIPMENT_STATUS];

export const PARTNER_STATUS_LABELS: Record<PartnerShipmentStatus, string> = {
  created: "Enregistrée",
  quoted: "Devis reçu",
  submitted: "Confiée au transporteur",
  in_transit: "En transit",
  delivered: "Livrée",
  failed: "Échec",
  cancelled: "Annulée",
};

export interface DeliveryProviderAdapter {
  readonly code: string;
  readonly name: string;
  /** true = adapter réellement opérationnel (API + clé configurées). */
  readonly configured: boolean;
  /** true = le partenaire gère la livraison sans API (saisie manuelle). */
  readonly manual: boolean;
  getQuote(request: PartnerQuoteRequest): Promise<PartnerQuote | null>;
  createShipment(request: PartnerShipmentRequest): Promise<PartnerShipment | null>;
  cancelShipment(externalRef: string): Promise<boolean>;
  trackShipment(externalRef: string): Promise<PartnerShipment | null>;
  getShipmentStatus(externalRef: string): Promise<PartnerShipmentStatus | null>;
}

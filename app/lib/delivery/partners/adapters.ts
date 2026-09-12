/**
 * IBXpress – Livraison : adapters de transporteurs (§31).
 *
 * - `ManualProvider` : partenaire sans API — devis et statuts saisis par le
 *   vendeur/l'administration. C'est le SEUL mode disponible aujourd'hui.
 * - `UnavailableProvider` : adapter déclaré mais non configuré (clé absente).
 *   Il ne fabrique jamais de données : `null` + message explicite.
 *
 * Aucun partenaire réel (Gozem, coursier local, transporteur régional) n'est
 * intégré ici : ajouter un adapter consiste à implémenter cette interface.
 */

import {
  PARTNER_SHIPMENT_STATUS,
  type DeliveryProviderAdapter,
  type PartnerQuote,
  type PartnerQuoteRequest,
  type PartnerShipment,
  type PartnerShipmentRequest,
  type PartnerShipmentStatus,
} from "./types";

export class ManualProvider implements DeliveryProviderAdapter {
  readonly code = "manual";
  readonly name = "Transporteur externe (gestion manuelle)";
  readonly configured = true;
  readonly manual = true;

  async getQuote(request: PartnerQuoteRequest): Promise<PartnerQuote | null> {
    // Sans API, aucun tarif ne peut être obtenu automatiquement : la réponse
    // est explicitement nulle, le vendeur saisit son propre tarif.
    void request;
    return null;
  }

  async createShipment(request: PartnerShipmentRequest): Promise<PartnerShipment | null> {
    void request;
    return null;
  }

  async cancelShipment(externalRef: string): Promise<boolean> {
    void externalRef;
    return false;
  }

  async trackShipment(externalRef: string): Promise<PartnerShipment | null> {
    void externalRef;
    return null;
  }

  async getShipmentStatus(externalRef: string): Promise<PartnerShipmentStatus | null> {
    void externalRef;
    return null;
  }
}

export class UnavailableProvider implements DeliveryProviderAdapter {
  readonly code: string;
  readonly name: string;
  readonly configured = false;
  readonly manual = false;

  constructor(code: string) {
    this.code = code;
    this.name = `Partenaire « ${code} » (non configuré)`;
  }

  async getQuote(request: PartnerQuoteRequest): Promise<null> {
    void request;
    return null;
  }

  async createShipment(request: PartnerShipmentRequest): Promise<null> {
    void request;
    return null;
  }

  async cancelShipment(externalRef: string): Promise<boolean> {
    void externalRef;
    return false;
  }

  async trackShipment(externalRef: string): Promise<null> {
    void externalRef;
    return null;
  }

  async getShipmentStatus(externalRef: string): Promise<null> {
    void externalRef;
    return null;
  }
}

/** Statuts pouvant être saisis manuellement, dans l'ordre du cycle. */
export const MANUAL_STATUS_SEQUENCE: readonly PartnerShipmentStatus[] = [
  PARTNER_SHIPMENT_STATUS.CREATED,
  PARTNER_SHIPMENT_STATUS.QUOTED,
  PARTNER_SHIPMENT_STATUS.SUBMITTED,
  PARTNER_SHIPMENT_STATUS.IN_TRANSIT,
  PARTNER_SHIPMENT_STATUS.DELIVERED,
  PARTNER_SHIPMENT_STATUS.FAILED,
  PARTNER_SHIPMENT_STATUS.CANCELLED,
];

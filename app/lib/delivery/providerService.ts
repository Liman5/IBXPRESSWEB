/**
 * IBXpress – Livraison : expéditions confiées à un partenaire (SERVEUR, §31).
 *
 * Aucune API de partenaire n'étant branchée, ce service travaille en mode
 * MANUEL : le vendeur (ou l'administration) saisit le devis, la référence du
 * transporteur et le statut réel. Rien n'est inventé et rien n'est automatisé.
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import { DELIVERY_EVENT_TYPES } from "./constants";
import type { ServiceClient } from "./missionService";
import type { DbRow } from "./mappers";
import { getPartnerProvider, isPartnerImplemented } from "./partners";
import { PARTNER_SHIPMENT_STATUS, type PartnerShipmentStatus } from "./partners/types";
import type { DeliveryOrder } from "./types";

export interface ProviderCatalogEntry {
  code: string;
  name: string;
  kind: string;
  countryCode: string | null;
  supportsApi: boolean;
  isActive: boolean;
  notes: string | null;
  /** Un adapter est-il réellement déployé pour ce partenaire ? */
  implemented: boolean;
}

export interface ProviderShipmentRecord {
  id: string;
  deliveryId: string;
  providerCode: string;
  externalRef: string | null;
  status: PartnerShipmentStatus;
  quotedAmount: number | null;
  currency: string;
  trackingUrl: string | null;
  lastSyncAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function asPartnerStatus(value: unknown): PartnerShipmentStatus {
  const text = typeof value === "string" ? value : "";
  const allowed = Object.values(PARTNER_SHIPMENT_STATUS) as readonly string[];
  return allowed.includes(text)
    ? (text as PartnerShipmentStatus)
    : PARTNER_SHIPMENT_STATUS.CREATED;
}

export function mapProviderShipmentRow(row: DbRow): ProviderShipmentRecord {
  return {
    id: String(row.id),
    deliveryId: String(row.delivery_id),
    providerCode: String(row.provider_code),
    externalRef: asText(row.external_ref),
    status: asPartnerStatus(row.status),
    quotedAmount:
      row.quoted_amount === null || row.quoted_amount === undefined
        ? null
        : Number(row.quoted_amount),
    currency: asText(row.currency) ?? "XOF",
    trackingUrl: asText(row.tracking_url),
    lastSyncAt: asText(row.last_sync_at),
    createdAt: asText(row.created_at) ?? "",
    updatedAt: asText(row.updated_at) ?? "",
  };
}

export async function listProviderCatalog(
  supabase: ServiceClient,
): Promise<ProviderCatalogEntry[]> {
  const { data, error } = await supabase
    .from("delivery_providers")
    .select("*")
    .order("code", { ascending: true });

  assertDbOk(error, "delivery_providers");

  return ((data ?? []) as DbRow[]).map((row) => ({
    code: String(row.code),
    name: String(row.name ?? ""),
    kind: String(row.kind ?? "manual"),
    countryCode: asText(row.country_code),
    supportsApi: row.supports_api === true,
    isActive: row.is_active !== false,
    notes: asText(row.notes),
    implemented: isPartnerImplemented(String(row.code)),
  }));
}

/**
 * Activation / désactivation d'un transporteur du catalogue (administration).
 * Un transporteur inactif ne peut plus recevoir d'expédition : la vérification
 * est faite côté service avant tout enregistrement.
 */
export async function setProviderActive(
  supabase: ServiceClient,
  params: { code: string; isActive: boolean; notes?: string | null },
): Promise<ProviderCatalogEntry> {
  const code = params.code.trim().toLowerCase();
  if (code.length === 0) throw new HttpError(400, "Code de transporteur manquant.");

  const patch: Record<string, unknown> = { is_active: params.isActive };
  if (typeof params.notes === "string") patch.notes = params.notes.slice(0, 500);

  const { data, error } = await supabase
    .from("delivery_providers")
    .update(patch)
    .eq("code", code)
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_providers");
  if (!data) throw new HttpError(404, "Transporteur introuvable.");

  const row = data as DbRow;
  return {
    code: String(row.code),
    name: String(row.name ?? ""),
    kind: String(row.kind ?? "manual"),
    countryCode: asText(row.country_code),
    supportsApi: row.supports_api === true,
    isActive: row.is_active !== false,
    notes: asText(row.notes),
    implemented: isPartnerImplemented(String(row.code)),
  };
}

export async function listMissionProviderShipments(
  supabase: ServiceClient,
  deliveryId: string,
): Promise<ProviderShipmentRecord[]> {
  const { data, error } = await supabase
    .from("delivery_provider_shipments")
    .select("*")
    .eq("delivery_id", deliveryId)
    .order("created_at", { ascending: true });

  assertDbOk(error, "delivery_provider_shipments");
  return ((data ?? []) as DbRow[]).map(mapProviderShipmentRow);
}

/**
 * Crée (ou met à jour) l'enregistrement d'une expédition confiée à un
 * transporteur, en mode MANUEL : la référence et le devis sont ceux fournis
 * par le vendeur, jamais une valeur fabriquée par IBXpress.
 */
export async function upsertProviderShipment(
  supabase: ServiceClient,
  params: {
    mission: DeliveryOrder;
    providerCode: string;
    externalRef: string | null;
    quotedAmount: number | null;
    trackingUrl: string | null;
    status: PartnerShipmentStatus | null;
    actorId: string;
    actorType: string;
  },
): Promise<ProviderShipmentRecord> {
  const provider = getPartnerProvider(params.providerCode);
  if (!provider.configured) {
    throw new HttpError(
      503,
      `Le partenaire « ${provider.code} » n'est pas configuré : aucune intégration réelle n'est disponible.`,
      { provider: provider.code },
    );
  }

  const { data: catalog, error: catalogError } = await supabase
    .from("delivery_providers")
    .select("code, is_active")
    .eq("code", params.providerCode)
    .maybeSingle();
  assertDbOk(catalogError, "delivery_providers");

  if (!catalog || catalog.is_active === false) {
    throw new HttpError(400, "Ce transporteur n'est pas actif.");
  }

  const { data, error } = await supabase
    .from("delivery_provider_shipments")
    .upsert(
      {
        delivery_id: params.mission.id,
        provider_code: params.providerCode,
        external_ref: params.externalRef,
        quoted_amount: params.quotedAmount,
        currency: params.mission.pricing.currency,
        tracking_url: params.trackingUrl,
        status: params.status ?? PARTNER_SHIPMENT_STATUS.CREATED,
        last_sync_at: new Date().toISOString(),
        payload: { source: "manual_entry" },
        created_by: params.actorId,
      },
      { onConflict: "delivery_id,provider_code" },
    )
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_provider_shipments");
  if (!data) throw new HttpError(500, "L'expédition externe n'a pas pu être enregistrée.");

  const { error: eventError } = await supabase.from("delivery_events").insert({
    delivery_id: params.mission.id,
    order_id: params.mission.orderId,
    event_type: DELIVERY_EVENT_TYPES.STATUS_CHANGED,
    actor_type: params.actorType,
    actor_id: params.actorId,
    status_from: params.mission.status,
    status_to: params.mission.status,
    source: "api",
    metadata: {
      kind: "provider_shipment",
      provider: params.providerCode,
      externalRef: params.externalRef,
      quotedAmount: params.quotedAmount,
      status: params.status ?? PARTNER_SHIPMENT_STATUS.CREATED,
      manual: provider.manual,
    },
  });

  if (eventError) {
    console.error("[delivery-api] provider shipment event:", eventError.message);
  }

  return mapProviderShipmentRow(data as DbRow);
}


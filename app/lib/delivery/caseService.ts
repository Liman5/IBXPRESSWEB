/**
 * IBXpress – Livraison : incidents, retours et litiges (SERVEUR, §23 à §26).
 *
 * Aucune responsabilité n'est décidée par le système : l'administration fixe
 * `responsible_party` avec une décision écrite, et le dossier reste consultable
 * par les parties concernées.
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import { DELIVERY_EVENT_TYPES } from "./constants";
import { notifyIncidentDecision, notifyReturnStatus } from "./caseNotifications";
import {
  INCIDENT_SEVERITIES,
  INCIDENT_TYPES,
  RETURN_REASONS,
  RETURN_STATUS,
  RETURN_STATUS_LABELS,
  canAdvanceReturn,
  canAssignResponsibility,
  canTransitionDispute,
  isIncidentType,
  resolveResponsibility,
  returnIsChargeable,
  validateDisputeInput,
  validateResolution,
  validateReturnInput,
  type ReturnStatus,
} from "./casePolicy";
import type { ServiceClient } from "./missionService";
import type { DbRow } from "./mappers";
import type { DeliveryOrder } from "./types";

function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export interface IncidentRecord {
  id: string;
  deliveryId: string;
  driverId: string | null;
  incidentType: string;
  incidentTypeLabel: string;
  severity: string;
  status: string;
  responsibleParty: string;
  description: string | null;
  evidence: Record<string, unknown>;
  detectedBy: string;
  resolution: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export function mapIncidentRow(row: DbRow): IncidentRecord {
  const incidentType = String(row.incident_type ?? "other");
  return {
    id: String(row.id),
    deliveryId: String(row.delivery_id),
    driverId: asText(row.driver_id),
    incidentType,
    incidentTypeLabel: INCIDENT_TYPES[incidentType] ?? incidentType,
    severity: String(row.severity ?? "medium"),
    status: String(row.status ?? "open"),
    responsibleParty: String(row.responsible_party ?? "unknown"),
    description: asText(row.description),
    evidence:
      row.evidence && typeof row.evidence === "object"
        ? (row.evidence as Record<string, unknown>)
        : {},
    detectedBy: String(row.detected_by ?? "system"),
    resolution: asText(row.resolution),
    resolvedAt: asText(row.resolved_at),
    createdAt: asText(row.created_at) ?? "",
  };
}

export interface ReturnRecord {
  id: string;
  deliveryId: string;
  reason: string;
  reasonLabel: string;
  status: ReturnStatus;
  statusLabel: string;
  managed: boolean;
  driverId: string | null;
  feeAmount: number | null;
  currency: string;
  notes: string | null;
  createdAt: string;
  closedAt: string | null;
}

export function mapReturnRow(row: DbRow): ReturnRecord {
  const reason = String(row.reason ?? "other");
  const status = String(row.status ?? RETURN_STATUS.REQUIRED) as ReturnStatus;
  return {
    id: String(row.id),
    deliveryId: String(row.delivery_id),
    reason,
    reasonLabel: RETURN_REASONS[reason] ?? reason,
    status,
    statusLabel: RETURN_STATUS_LABELS[status] ?? "Retour",
    managed: row.managed_return === true,
    driverId: asText(row.driver_id),
    feeAmount:
      row.fee_amount === null || row.fee_amount === undefined ? null : Number(row.fee_amount),
    currency: asText(row.currency) ?? "XOF",
    notes: asText(row.notes),
    createdAt: asText(row.created_at) ?? "",
    closedAt: asText(row.closed_at),
  };
}

export interface DisputeNoteRecord {
  id: string;
  authorRole: string;
  body: string;
  createdAt: string;
}

export interface DisputeRecord {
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
  /**
   * Échanges du litige (§26). Sans eux, l'administration lit un dossier vide :
   * elle voyait la plainte mais pas les messages qui l'accompagnent.
   */
  notes: DisputeNoteRecord[];
}

export function mapDisputeRow(row: DbRow, notes: DisputeNoteRecord[] = []): DisputeRecord {
  return {
    id: String(row.id),
    deliveryId: String(row.delivery_id),
    openerRole: String(row.opener_role ?? "buyer"),
    category: String(row.category ?? "other"),
    subject: String(row.subject ?? ""),
    status: String(row.status ?? "open"),
    responsibleParty: String(row.responsible_party ?? "unknown"),
    financialImpact:
      row.financial_impact === null || row.financial_impact === undefined
        ? null
        : Number(row.financial_impact),
    resolution: asText(row.resolution),
    resolvedAt: asText(row.resolved_at),
    createdAt: asText(row.created_at) ?? "",
    notes,
  };
}

function mapDisputeNoteRow(row: DbRow): DisputeNoteRecord {
  return {
    id: String(row.id),
    authorRole: String(row.author_role ?? "unknown"),
    body: String(row.body ?? ""),
    createdAt: asText(row.created_at) ?? "",
  };
}

export interface MissionCases {
  incidents: IncidentRecord[];
  disputes: DisputeRecord[];
  returns: ReturnRecord[];
}

const ADMIN_CASES_LIMIT = 200;

type ReporterDetails = { role: string; name: string | null; phone: string | null };
type AdminIncident = IncidentRecord & { reporter: ReporterDetails };

async function loadCases(
  supabase: ServiceClient,
  filter: { deliveryId?: string; limit: number; excludeAutomaticTracking?: boolean },
): Promise<MissionCases> {
  const incidents = supabase.from("delivery_incidents").select("*").order("created_at", { ascending: false });
  if (filter.deliveryId) incidents.eq("delivery_id", filter.deliveryId);
  else incidents.limit(filter.limit);
  if (filter.excludeAutomaticTracking) {
    incidents.or("incident_type.neq.location_unavailable,detected_by.neq.system,detected_by.is.null");
  }

  const [incidentsRes, disputesRes, returnsRes] = await Promise.all([
    incidents,
    filter.deliveryId
      ? supabase.from("delivery_disputes").select("*").eq("delivery_id", filter.deliveryId).order("created_at", { ascending: false })
      : supabase.from("delivery_disputes").select("*").order("created_at", { ascending: false }).limit(filter.limit),
    filter.deliveryId
      ? supabase.from("delivery_returns").select("*").eq("delivery_id", filter.deliveryId).order("created_at", { ascending: false })
      : supabase.from("delivery_returns").select("*").order("created_at", { ascending: false }).limit(filter.limit),
  ]);

  assertDbOk(incidentsRes.error, "delivery_incidents");
  assertDbOk(disputesRes.error, "delivery_disputes");
  assertDbOk(returnsRes.error, "delivery_returns");

  const disputes = ((disputesRes.data ?? []) as DbRow[]).map((row) => mapDisputeRow(row));

  // Échanges des litiges (§26) : une seule requête, regroupée par dossier. Sans
  // eux, l'administration ne voyait ni les messages ni la demande du client.
  if (disputes.length > 0) {
    const notesRes = await supabase
      .from("delivery_dispute_notes")
      .select("*")
      .in(
        "dispute_id",
        disputes.map((dispute) => dispute.id),
      )
      .order("created_at", { ascending: true });
    assertDbOk(notesRes.error, "delivery_dispute_notes");

    const notesByDispute = new Map<string, DisputeNoteRecord[]>();
    for (const row of (notesRes.data ?? []) as DbRow[]) {
      const disputeId = String(row.dispute_id);
      const list = notesByDispute.get(disputeId) ?? [];
      list.push(mapDisputeNoteRow(row));
      notesByDispute.set(disputeId, list);
    }
    for (const dispute of disputes) {
      dispute.notes = notesByDispute.get(dispute.id) ?? [];
    }
  }

  return {
    incidents: ((incidentsRes.data ?? []) as DbRow[]).map((row) =>
      filter.excludeAutomaticTracking
        ? { ...mapIncidentRow(row), reporterId: asText(row.reported_by) }
        : mapIncidentRow(row),
    ),
    disputes,
    returns: ((returnsRes.data ?? []) as DbRow[]).map(mapReturnRow),
  };
}

export async function listMissionCases(
  supabase: ServiceClient,
  deliveryId: string,
): Promise<MissionCases> {
  return loadCases(supabase, { deliveryId, limit: 200 });
}

export async function listAdminCases(supabase: ServiceClient): Promise<
  Omit<MissionCases, "incidents"> & { incidents: AdminIncident[]; trackingAlerts: IncidentRecord[] }
> {
  const [cases, tracking] = await Promise.all([
    loadCases(supabase, { limit: ADMIN_CASES_LIMIT, excludeAutomaticTracking: true }),
    supabase.from("delivery_incidents").select("*")
      .eq("incident_type", "location_unavailable").eq("detected_by", "system")
      .order("created_at", { ascending: false }).limit(ADMIN_CASES_LIMIT),
  ]);
  assertDbOk(tracking.error, "delivery_incidents");
  const incidents = cases.incidents as (IncidentRecord & { reporterId?: string | null })[];
  const ids = Array.from(new Set(incidents.flatMap(({ reporterId }) => reporterId ? [reporterId] : [])));
  const profiles = ids.length
    ? await supabase.from("profiles").select("id,full_name,phone").in("id", ids)
    : { data: [], error: null };
  assertDbOk(profiles.error, "profiles");
  const byId = new Map((profiles.data ?? []).map((row) => [String(row.id), row]));
  return {
    ...cases,
    incidents: incidents.map(({ reporterId, ...incident }) => {
      const profile = reporterId ? byId.get(reporterId) : null;
      return { ...incident, reporter: { role: incident.detectedBy, name: asText(profile?.full_name), phone: asText(profile?.phone) } };
    }),
    trackingAlerts: ((tracking.data ?? []) as DbRow[]).map(mapIncidentRow),
  };
}

/* ─────────────────────────── Création de dossiers ───────────────────────── */

export async function createIncident(
  supabase: ServiceClient,
  params: {
    mission: DeliveryOrder;
    actorId: string;
    actorRole: string;
    incidentType: unknown;
    description: unknown;
    severity?: unknown;
  },
): Promise<IncidentRecord> {
  if (!isIncidentType(params.incidentType)) {
    throw new HttpError(400, "Type d'incident inconnu.", {
      allowed: Object.keys(INCIDENT_TYPES),
    });
  }

  const description =
    typeof params.description === "string" && params.description.trim().length > 0
      ? params.description.trim().slice(0, 2000)
      : null;

  if (!description) {
    throw new HttpError(400, "Décrivez l'incident (le support doit pouvoir le comprendre).");
  }

  const severity =
    typeof params.severity === "string" &&
    (INCIDENT_SEVERITIES as readonly string[]).includes(params.severity)
      ? params.severity
      : "medium";

  const { data, error } = await supabase
    .from("delivery_incidents")
    .insert({
      delivery_id: params.mission.id,
      driver_id: params.mission.driverId,
      seller_id: params.mission.sellerId,
      buyer_id: params.mission.buyerId,
      incident_type: params.incidentType,
      severity,
      status: "open",
      // §23/§24 : aucune culpabilité automatique.
      responsible_party: "unknown",
      description,
      evidence: {},
      detected_by: params.actorRole,
      reported_by: params.actorId,
    })
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_incidents");
  if (!data) throw new HttpError(500, "L'incident n'a pas pu être enregistré.");

  await logCaseEvent(supabase, {
    missionId: params.mission.id,
    orderId: params.mission.orderId,
    eventType: DELIVERY_EVENT_TYPES.INCIDENT_CREATED,
    actorType: params.actorRole,
    actorId: params.actorId,
    metadata: { incidentType: params.incidentType, severity },
  });

  return mapIncidentRow(data as DbRow);
}

export async function openDispute(
  supabase: ServiceClient,
  params: {
    mission: DeliveryOrder;
    actorId: string;
    actorRole: string;
    subject: unknown;
    category: unknown;
    body: unknown;
  },
): Promise<DisputeRecord> {
  const validation = validateDisputeInput({
    subject: params.subject,
    category: params.category,
    body: params.body,
  });

  if (!validation.ok) {
    throw new HttpError(400, validation.errors[0] ?? "Litige invalide.", {
      errors: validation.errors,
    });
  }

  const { data, error } = await supabase
    .from("delivery_disputes")
    .insert({
      delivery_id: params.mission.id,
      opened_by: params.actorId,
      opener_role: params.actorRole,
      category: validation.category,
      subject: validation.subject,
      status: "open",
      responsible_party: "unknown",
    })
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_disputes");
  if (!data) throw new HttpError(500, "Le litige n'a pas pu être ouvert.");

  if (validation.body && validation.body.length > 0) {
    await addDisputeNote(supabase, {
      disputeId: String((data as DbRow).id),
      actorId: params.actorId,
      actorRole: params.actorRole,
      body: validation.body,
    });
  }

  await logCaseEvent(supabase, {
    missionId: params.mission.id,
    orderId: params.mission.orderId,
    eventType: DELIVERY_EVENT_TYPES.DISPUTE_OPENED,
    actorType: params.actorRole,
    actorId: params.actorId,
    metadata: { category: validation.category, subject: validation.subject },
  });

  return mapDisputeRow(data as DbRow);
}

export async function addDisputeNote(
  supabase: ServiceClient,
  params: { disputeId: string; actorId: string; actorRole: string; body: string },
): Promise<void> {
  const body = params.body.trim().slice(0, 2000);
  if (body.length === 0) throw new HttpError(400, "Message vide.");

  const { error } = await supabase.from("delivery_dispute_notes").insert({
    dispute_id: params.disputeId,
    author_id: params.actorId,
    author_role: params.actorRole,
    body,
  });

  assertDbOk(error, "delivery_dispute_notes");
}

/* ─────────────────────────── Retours (§25) ──────────────────────────────── */

export async function createReturn(
  supabase: ServiceClient,
  params: { mission: DeliveryOrder; actorId: string; reason: unknown; notes: unknown },
): Promise<ReturnRecord> {
  const validation = validateReturnInput({ reason: params.reason, notes: params.notes });
  if (!validation.ok) {
    throw new HttpError(400, validation.errors[0] ?? "Retour invalide.", {
      errors: validation.errors,
    });
  }

  const { data, error } = await supabase
    .from("delivery_returns")
    .insert({
      delivery_id: params.mission.id,
      reason: validation.reason,
      status: RETURN_STATUS.REQUIRED,
      currency: params.mission.pricing.currency,
      notes: validation.notes ?? null,
      created_by: params.actorId,
    })
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_returns");
  if (!data) throw new HttpError(500, "Le retour n'a pas pu être enregistré.");

  await logCaseEvent(supabase, {
    missionId: params.mission.id,
    orderId: params.mission.orderId,
    eventType: DELIVERY_EVENT_TYPES.RETURN_REQUIRED,
    actorType: "admin",
    actorId: params.actorId,
    metadata: { reason: validation.reason, chargeable: returnIsChargeable() },
  });

  await notifyReturnStatus(supabase, "delivery.return_created", params.mission.id, params.mission);
  return mapReturnRow(data as DbRow);
}

export async function advanceReturn(
  supabase: ServiceClient,
  params: { returnId: string; actorId: string; to: unknown },
): Promise<ReturnRecord> {
  const { data: current, error: readError } = await supabase
    .from("delivery_returns")
    .select("*")
    .eq("id", params.returnId)
    .maybeSingle();

  assertDbOk(readError, "delivery_returns");
  if (!current) throw new HttpError(404, "Retour introuvable.");

  const row = current as DbRow;
  if (row.managed_return === true) throw new HttpError(409, "Le livreur et le vendeur confirment ce retour depuis leur suivi.");
  const from = String(row.status) as ReturnStatus;
  const to = String(params.to) as ReturnStatus;

  if (!(Object.values(RETURN_STATUS) as readonly string[]).includes(String(params.to))) {
    throw new HttpError(400, "Statut de retour inconnu.");
  }

  if (!canAdvanceReturn(from, to)) {
    throw new HttpError(409, `Étape impossible : ${from} → ${to} (workflow §25).`, { from, to });
  }

  const closedAt =
    to === RETURN_STATUS.RETURNED || to === RETURN_STATUS.CANCELLED
      ? new Date().toISOString()
      : null;

  const { data, error } = await supabase
    .from("delivery_returns")
    .update({ status: to, closed_at: closedAt })
    .eq("id", params.returnId)
    .eq("managed_return", false)
    .eq("status", from)
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_returns");
  if (!data) throw new HttpError(409, "Le retour a changé. Actualisez le dossier.");

  const deliveryId = String(row.delivery_id);

  const { data: missionRow } = await supabase
    .from("delivery_orders")
    .select("order_id")
    .eq("id", deliveryId)
    .maybeSingle();

  await logCaseEvent(supabase, {
    missionId: deliveryId,
    orderId: missionRow?.order_id ? String(missionRow.order_id) : null,
    eventType:
      to === RETURN_STATUS.RETURNED
        ? DELIVERY_EVENT_TYPES.RETURNED_TO_SELLER
        : DELIVERY_EVENT_TYPES.RETURN_REQUIRED,
    actorType: "admin",
    actorId: params.actorId,
    metadata: { from, to },
  });

  if (to === RETURN_STATUS.RETURNED) await notifyReturnStatus(supabase, "delivery.return_completed", deliveryId);
  return mapReturnRow(data as DbRow);
}

export const MANAGED_RETURN_ACTIONS = ["confirm_custody", "start_return", "confirm_received"] as const;
export type ManagedReturnAction = (typeof MANAGED_RETURN_ACTIONS)[number];

export function returnActions(record: ReturnRecord, viewer: { seller: boolean; driverId: string | null }): ManagedReturnAction[] {
  if (!record.managed || !record.driverId) return [];
  if (viewer.seller && record.status === RETURN_STATUS.IN_TRANSIT) return ["confirm_received"];
  if (viewer.driverId !== record.driverId) return [];
  if (record.status === RETURN_STATUS.ASSIGNED) return ["confirm_custody"];
  if (record.status === RETURN_STATUS.PICKUP) return ["start_return"];
  return [];
}

export async function manageReturn(
  supabase: ServiceClient,
  input: { missionId: string; returnId?: string; actorId: string; action: ManagedReturnAction | "create" | "adopt"; reason?: unknown; notes?: unknown },
): Promise<ReturnRecord> {
  const validation = input.action === "create" ? validateReturnInput({ reason: input.reason, notes: input.notes }) : null;
  if (validation && !validation.ok) throw new HttpError(400, validation.errors[0]);
  const { data, error } = await supabase.rpc("delivery_managed_return", {
    p_mission: input.missionId, p_return: input.returnId ?? null, p_actor: input.actorId,
    p_action: input.action, p_reason: validation?.reason ?? null, p_notes: validation?.notes ?? null,
  });
  if (error?.message === "RETURN_FORBIDDEN") throw new HttpError(403,"Vous ne pouvez pas confirmer cette étape.");
  if (error?.message === "RETURN_NOT_ELIGIBLE") throw new HttpError(409,"Ce retour nécessite un colis déjà collecté, un livreur IBXpress et un vendeur distinct, ou doit être repris par l’assistance.");
  if (error?.message === "RETURN_ALREADY_EXISTS") throw new HttpError(409,"Un dossier de retour existe déjà pour cette mission.");
  if (error?.message === "RETURN_STATE_CHANGED") throw new HttpError(409,"L’étape a changé. Actualisez le suivi du retour.");
  assertDbOk(error, "delivery_managed_return");
  if (!data) throw new HttpError(500,"Le retour n’a pas pu être enregistré.");
  if (input.action === "create" || input.action === "adopt")
    await notifyReturnStatus(supabase, "delivery.return_created", input.missionId);
  if (input.action === "start_return")
    await notifyReturnStatus(supabase, "delivery.return_on_way", input.missionId);
  if (input.action === "confirm_received")
    await notifyReturnStatus(supabase, "delivery.return_completed", input.missionId);
  return mapReturnRow(data as DbRow);
}

/* ─────────────────────── Décisions du support (§23, §24, §26) ───────────── */

export async function resolveIncident(
  supabase: ServiceClient,
  params: {
    incidentId: string;
    actorId: string;
    resolution: unknown;
    responsibleParty: unknown;
  },
): Promise<IncidentRecord> {
  const resolution =
    typeof params.resolution === "string" ? params.resolution.trim().slice(0, 2000) : "";

  if (!resolution) throw new HttpError(400, "Choisissez un modèle ou saisissez une décision écrite.");
  const current = await supabase.from("delivery_incidents").select("status,evidence,detected_by").eq("id", params.incidentId).maybeSingle();
  assertDbOk(current.error, "delivery_incidents");
  if (!current.data) throw new HttpError(404, "Incident introuvable.");
  if (current.data.status === "resolved" || current.data.status === "closed")
    throw new HttpError(409, "Ce signalement a déjà été traité.");
  const party = resolveResponsibility(params.responsibleParty);
  const evidence = current.data.evidence;
  const decision = canAssignResponsibility({
    hasEvidence: current.data.detected_by !== "system" && evidence !== null &&
      typeof evidence === "object" && !Array.isArray(evidence) &&
      Object.keys(evidence).some((key) => key !== "missionStatus"),
    hasResolutionNote: resolution.length > 0,
    party,
  });

  if (!decision.allowed) {
    throw new HttpError(400, decision.reason ?? "Décision invalide.", { reason: "responsibility" });
  }

  const { data, error } = await supabase
    .from("delivery_incidents")
    .update({
      status: "resolved",
      resolution: resolution.length > 0 ? resolution : null,
      responsible_party: party,
      resolved_at: new Date().toISOString(),
    })
    .eq("id", params.incidentId)
    .eq("status", current.data.status)
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_incidents");
  if (!data) throw new HttpError(409, "Le signalement a changé. Actualisez le dossier.");

  const row = data as DbRow;

  await logCaseEvent(supabase, {
    missionId: String(row.delivery_id),
    orderId: null,
    eventType: DELIVERY_EVENT_TYPES.INCIDENT_RESOLVED,
    actorType: "admin",
    actorId: params.actorId,
    metadata: { responsibleParty: party, resolution },
  });

  await notifyIncidentDecision(supabase, String(row.delivery_id), { userId: row.reported_by, role: row.detected_by });
  return mapIncidentRow(row);
}

export async function resolveDispute(
  supabase: ServiceClient,
  params: {
    disputeId: string;
    actorId: string;
    status: unknown;
    resolution: unknown;
    responsibleParty: unknown;
    financialImpact: number | null;
  },
): Promise<DisputeRecord> {
  const { data: current, error: readError } = await supabase
    .from("delivery_disputes")
    .select("*")
    .eq("id", params.disputeId)
    .maybeSingle();

  assertDbOk(readError, "delivery_disputes");
  if (!current) throw new HttpError(404, "Litige introuvable.");

  const row = current as DbRow;
  const currentStatus = String(row.status);

  const validation = validateResolution({
    status: params.status,
    resolution: params.resolution,
  });

  if (!validation.ok || !validation.status) {
    throw new HttpError(400, validation.errors[0] ?? "Décision invalide.");
  }

  const finalStatus = validation.status;

  if (!canTransitionDispute(currentStatus as never, finalStatus)) {
    throw new HttpError(
      409,
      `Transition de litige impossible : ${currentStatus} → ${finalStatus}.`,
    );
  }

  const party = resolveResponsibility(params.responsibleParty);

  if (finalStatus === "resolved") {
    const decision = canAssignResponsibility({
      hasEvidence: true,
      hasResolutionNote: (validation.resolution ?? "").length > 0,
      party,
    });
    if (!decision.allowed) {
      throw new HttpError(400, decision.reason ?? "Responsabilité non déterminable.");
    }
  }

  const { data, error } = await supabase
    .from("delivery_disputes")
    .update({
      status: finalStatus,
      resolution: validation.resolution ?? null,
      responsible_party: party,
      financial_impact: params.financialImpact,
      resolved_by: params.actorId,
      resolved_at: new Date().toISOString(),
    })
    .eq("id", params.disputeId)
    .eq("status", currentStatus)
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_disputes");
  if (!data) throw new HttpError(409, "Le dossier a changé. Actualisez-le avant de statuer.");

  await logCaseEvent(supabase, {
    missionId: String(row.delivery_id),
    orderId: null,
    eventType: DELIVERY_EVENT_TYPES.DISPUTE_RESOLVED,
    actorType: "admin",
    actorId: params.actorId,
    metadata: {
      from: currentStatus,
      to: finalStatus,
      responsibleParty: party,
      financialImpact: params.financialImpact,
    },
  });

  return mapDisputeRow(data as DbRow);
}

/* ───────────────────────── Journalisation (§27) ─────────────────────────── */

async function logCaseEvent(
  supabase: ServiceClient,
  params: {
    missionId: string;
    orderId: string | null;
    eventType: string;
    actorType: string;
    actorId: string | null;
    metadata: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await supabase.from("delivery_events").insert({
    delivery_id: params.missionId,
    order_id: params.orderId,
    event_type: params.eventType,
    actor_type: params.actorType,
    actor_id: params.actorId,
    source: "api",
    metadata: params.metadata,
  });

  if (error) {
    console.error("[delivery-api] case event:", error.message);
  }
}



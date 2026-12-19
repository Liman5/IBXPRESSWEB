/**
 * IBXpress – Livraison : incidents, retours et litiges (ADMINISTRATION, §23 à §26).
 *
 * GET  : tous les dossiers (incidents, litiges, retours).
 * POST : décisions du support —
 *   { action: "resolve_incident", incidentId, resolution, responsibleParty }
 *   { action: "resolve_dispute", disputeId, status, resolution, responsibleParty, financialImpact? }
 *   { action: "create_return", deliveryId, reason, notes? }
 *   { action: "advance_return", returnId, to }
 *   { action: "add_note", disputeId, body }
 *
 * RÈGLE : aucune responsabilité automatique. Toute attribution exige une
 * décision ÉCRITE ; toute étape de retour respecte le workflow §25.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireActivePermission } from "../../../../lib/supabaseServer";
import { loadMission } from "../../../../lib/delivery/missionService";
import {
  addDisputeNote,
  advanceReturn,
  createReturn,
  listAdminCases,
  resolveDispute,
  resolveIncident,
} from "../../../../lib/delivery/caseService";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asOptionalAmount(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export async function GET(request: Request): Promise<Response> {
  try {
    await requireActivePermission(request,"cases.manage");
    const supabase = createServiceClient();
    const cases = await listAdminCases(supabase);
    return jsonOk(cases);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const admin = await requireActivePermission(request,"cases.manage");
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const action = asText(payload.action);

    if (action === "resolve_incident") {
      const incidentId = asText(payload.incidentId);
      if (!incidentId || !UUID_RE.test(incidentId)) {
        return jsonError(400, "Identifiant d'incident invalide.");
      }

      const incident = await resolveIncident(supabase, {
        incidentId,
        actorId: admin.id,
        resolution: payload.resolution,
        responsibleParty: payload.responsibleParty,
        hasEvidence: Boolean(payload.evidence && typeof payload.evidence === "object"),
      });

      return jsonOk({ incident });
    }

    if (action === "resolve_dispute") {
      const disputeId = asText(payload.disputeId);
      if (!disputeId || !UUID_RE.test(disputeId)) {
        return jsonError(400, "Identifiant de litige invalide.");
      }

      const dispute = await resolveDispute(supabase, {
        disputeId,
        actorId: admin.id,
        status: payload.status,
        resolution: payload.resolution,
        responsibleParty: payload.responsibleParty,
        financialImpact: asOptionalAmount(payload.financialImpact),
      });

      return jsonOk({ dispute });
    }

    if (action === "add_note") {
      const disputeId = asText(payload.disputeId);
      const body = asText(payload.body);
      if (!disputeId || !UUID_RE.test(disputeId) || !body) {
        return jsonError(400, "Message de litige invalide.");
      }

      await addDisputeNote(supabase, {
        disputeId,
        actorId: admin.id,
        actorRole: "admin",
        body,
      });

      return jsonOk({ added: true });
    }

    if (action === "create_return") {
      const deliveryId = asText(payload.deliveryId);
      if (!deliveryId || !UUID_RE.test(deliveryId)) {
        return jsonError(400, "Identifiant de livraison invalide.");
      }

      const mission = await loadMission(supabase, deliveryId);
      if (!mission) return jsonError(404, "Livraison introuvable.");

      const created = await createReturn(supabase, {
        mission,
        actorId: admin.id,
        reason: payload.reason,
        notes: payload.notes,
      });

      return jsonOk({ return: created }, 201);
    }

    if (action === "advance_return") {
      const returnId = asText(payload.returnId);
      if (!returnId || !UUID_RE.test(returnId)) {
        return jsonError(400, "Identifiant de retour invalide.");
      }

      const updated = await advanceReturn(supabase, {
        returnId,
        actorId: admin.id,
        to: payload.to,
      });

      return jsonOk({ return: updated });
    }

    return jsonError(
      400,
      "Action inconnue : « resolve_incident », « resolve_dispute », « add_note », « create_return », « advance_return ».",
    );
  } catch (error) {
    return handleApiError(error);
  }
}

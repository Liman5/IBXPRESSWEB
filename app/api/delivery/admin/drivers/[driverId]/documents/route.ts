/**
 * IBXpress – Livraison : vérification des documents d'un livreur (§8 étape 4, §30).
 *
 * GET   : liste des documents (`storage_path` jamais renvoyé) ou, avec `?docId=`,
 *         une URL signée TEMPORAIRE pour consultation par l'administration.
 * PATCH : décision sur UN document (validé / refusé / expiré) + motif.
 *
 * Aucune décision automatique : la validation des documents ne change jamais le
 * statut du livreur. L'approbation du dossier reste une décision humaine.
 */

import {
  getQueryParam,
  handleApiError,
  jsonError,
  jsonOk,
  readJsonBody,
} from "../../../../../../lib/http";
import { assertDbOk, createServiceClient, requireDriverReviewer } from "../../../../../../lib/supabaseServer";
import { mapDriverDocumentRow } from "../../../../../../lib/delivery/driverMappers";
import {
  createDocumentSignedUrl,
  loadDriverDocument,
} from "../../../../../../lib/delivery/driverQueries";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ driverId: string }>;
}

const REVIEW_STATUSES = ["approved", "rejected", "expired"] as const;

const DOCUMENT_SELECT =
  "id, driver_id, doc_type, status, expires_at, review_note, reviewed_at, created_at";

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    await requireDriverReviewer(request);
    const { driverId } = await context.params;
    const docId = getQueryParam(request, "docId");

    const supabase = createServiceClient();

    if (docId) {
      const document = await loadDriverDocument(supabase, driverId, docId);
      if (!document) return jsonError(404, "Document introuvable.");
      const signed = await createDocumentSignedUrl(supabase, document.storagePath);
      return jsonOk({
        ...signed,
        docType: document.docType,
        status: document.status,
      });
    }

    const { data, error } = await supabase
      .from("driver_documents")
      .select(DOCUMENT_SELECT)
      .eq("driver_id", driverId)
      .order("doc_type", { ascending: true });
    assertDbOk(error, "driver_documents");

    return jsonOk({ documents: (data ?? []).map((row) => mapDriverDocumentRow(row)) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  try {
    const admin = await requireDriverReviewer(request);
    const { driverId } = await context.params;
    const payload = await readJsonBody(request);

    const docId = typeof payload.docId === "string" ? payload.docId : null;
    const status = typeof payload.status === "string" ? payload.status : null;

    if (!docId) return jsonError(400, "Identifiant de document requis.");
    if (!status || !(REVIEW_STATUSES as readonly string[]).includes(status)) {
      return jsonError(400, "Statut de document invalide (approved, rejected ou expired).");
    }

    const reviewNote =
      typeof payload.reviewNote === "string" && payload.reviewNote.trim().length > 0
        ? payload.reviewNote.trim().slice(0, 1000)
        : null;

    if (status === "rejected" && reviewNote === null) {
      return jsonError(400, "Un motif est obligatoire pour refuser un document.");
    }

    const supabase = createServiceClient();
    const document = await loadDriverDocument(supabase, driverId, docId);
    if (!document) return jsonError(404, "Document introuvable.");

    const { data, error } = await supabase
      .from("driver_documents")
      .update({
        status,
        review_note: reviewNote,
        reviewed_by: admin.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", docId)
      .eq("driver_id", driverId)
      .eq("storage_path", document.storagePath)
      .eq("status", document.status)
      .or(status === "approved" ? "expires_at.is.null,expires_at.gt." + new Date().toISOString() : "id.not.is.null")
      .select(DOCUMENT_SELECT)
      .maybeSingle();

    assertDbOk(error, "driver_documents");
    if (!data) return jsonError(409, "Le document a changé ou sa validité a expiré.");

    return jsonOk({ document: mapDriverDocumentRow(data), reviewedBy: admin.email });
  } catch (error) {
    return handleApiError(error);
  }
}
